// Package update checks for metaboxd and pinned core releases, persists the shared
// daemon internet-request route and caches release check state across restarts.
package update

import (
	"context"
	"crypto/sha256"
	"encoding/json"
	"errors"
	"fmt"
	"io/fs"
	"log/slog"
	"maps"
	"net/http"
	"os"
	"path/filepath"
	"sync"
	"time"

	"metabox/internal/egress"
	"metabox/internal/locale"
)

const (
	// DefaultCheckInterval is how often an opted-in daemon checks for releases.
	DefaultCheckInterval = 24 * time.Hour
	// DefaultRetryInterval is how long a failed automatic check waits before retrying.
	DefaultRetryInterval = time.Hour
	// DefaultRequestTimeout bounds a single release metadata HTTP request.
	DefaultRequestTimeout = 30 * time.Second
	// DefaultInstallTimeout bounds a package download batch.
	DefaultInstallTimeout = 5 * time.Minute
)

// Channel is the release stream the router follows.
type Channel string

const (
	// ChannelStable includes only releases without a pre-release suffix.
	ChannelStable Channel = "stable"
	// ChannelTesting includes every published release.
	ChannelTesting Channel = "testing"
)

// Source names where the latest release metadata came from.
type Source string

const (
	// SourceFeed means the signed packages.adb index of the subscribed apk channel.
	SourceFeed Source = "feed"
	// SourceGitHub means GitHub Releases of mderkach/metabox.
	SourceGitHub Source = "github"
)

// ErrorCode classifies why the most recent release check attempt failed.
type ErrorCode string

const (
	// ErrCodeConfigMissing means outbound routing was selected without an applied core config.
	ErrCodeConfigMissing ErrorCode = "config_missing"
	// ErrCodeOutboundMissing means the selected outbound tag is absent from the applied core config.
	ErrCodeOutboundMissing ErrorCode = "outbound_missing"
	// ErrCodeRouteFailed means dialing through the selected route failed.
	ErrCodeRouteFailed ErrorCode = "route_failed"
	// ErrCodeSourcesUnavailable means neither the apk feed nor GitHub Releases succeeded.
	ErrCodeSourcesUnavailable ErrorCode = "sources_unavailable"
)

// ErrSettingsInvalid means an update settings payload failed validation.
var ErrSettingsInvalid = locale.New("update settings rejected")

// Settings are the user-controlled release check preferences.
type Settings struct {
	Enabled bool
	Route   egress.Route
}

// MetaboxRelease is the latest panel package reported by a check.
type MetaboxRelease struct {
	Latest string `json:"latest"`
	Source Source `json:"source"`
	Notes  string `json:"notes,omitempty"`
}

// CoreRelease is the core version and per-arch package hashes pinned by the metabox release.
type CoreRelease struct {
	Latest string            `json:"latest"`
	SHA256 map[string]string `json:"sha256,omitempty"`
}

// Snapshot is the complete release check state returned to HTTP handlers.
type Snapshot struct {
	Enabled                 bool
	Route                   egress.Route
	Channel                 Channel
	FeedConfigured          bool
	PackageManagerAvailable bool
	InstalledMetabox        string
	InstalledCore           string
	PinnedCore              string
	CheckedAt               *int64
	Metabox                 *MetaboxRelease
	Core                    *CoreRelease
	SelfUpdate              *PanelUpdate
	LastErrorAt             *int64
	LastErrorCode           ErrorCode
	LastError               string
}

// Store persists updates.json inside the daemon service directory.
type Store interface {
	ReadUpdates(ctx context.Context) ([]byte, error)
	WriteUpdates(ctx context.Context, data []byte) error
}

// PanelStateStore persists <state-dir>/update.json written by the daemon and /lib/metabox/self-update.
type PanelStateStore interface {
	ReadPanelUpdate(ctx context.Context) ([]byte, error)
	WritePanelUpdate(ctx context.Context, data []byte) error
	ClearPanelUpdate(ctx context.Context) error
	PanelUpdatePath() string
}

// TransportOpener opens a keep-alive HTTP transport for one release check batch
// and returns its teardown callback.
type TransportOpener func(ctx context.Context) (http.RoundTripper, func() error, error)

// Options configures Checker.
type Options struct {
	Version            string
	InstalledCore      string
	LiveInstalledCore  func() string
	SchemaVersion      string
	EmbeddedPin        string
	UserAgent          string
	Lang               locale.Lang
	APK                string
	APKKeysDir         string
	APKArchFile        string
	FeedFile           string
	GitHubAPI          string
	GitHubRepo         string
	CoreReleaseBaseURL string
	SingboxBinary      string
	MetaboxBinary      string
	UBus               string
	SelfUpdateScript   string
	DaemonInitScript   string
	HealthURL          string
	HelperTimeoutSec   int
	TempDir            string
	Space              SpaceProbe
	PanelStore         PanelStateStore
	Interval           time.Duration
	Retry              time.Duration
	RequestTimeout     time.Duration
	InstallTimeout     time.Duration
	Open               TransportOpener
	Command            CommandRunner
	Now                func() time.Time
}

type persistedFile struct {
	Enabled       bool            `json:"enabled"`
	Route         egress.Route    `json:"route"`
	CheckedAt     *int64          `json:"checked_at,omitempty"`
	Metabox       *MetaboxRelease `json:"metabox,omitempty"`
	Core          *CoreRelease    `json:"core,omitempty"`
	LastErrorAt   *int64          `json:"last_error_at,omitempty"`
	LastErrorCode ErrorCode       `json:"last_error_code,omitempty"`
	LastError     string          `json:"last_error,omitempty"`
}

// Checker manages release checks, the shared route setting and persistent check state.
type Checker struct {
	store          Store
	panelStore     PanelStateStore
	log            *slog.Logger
	opts           Options
	embeddedPin    *Pin
	run            CommandRunner
	now            func() time.Time
	interval       time.Duration
	retry          time.Duration
	reqTimeout     time.Duration
	installTimeout time.Duration

	checkSlot chan struct{}
	panelSlot chan struct{}

	mu                sync.Mutex
	state             persistedFile
	pinnedPanelTarget string
	saved             [sha256.Size]byte
	wake              chan struct{}
	stop              context.CancelFunc
	done              chan struct{}
}

// New loads persisted update settings and cached release metadata without touching the network.
func New(ctx context.Context, store Store, log *slog.Logger, opts Options) (*Checker, error) {
	if opts.APK != "" && !filepath.IsAbs(opts.APK) {
		return nil, fmt.Errorf("apk path %q is not absolute", opts.APK)
	}

	interval := opts.Interval
	if interval == 0 {
		interval = DefaultCheckInterval
	}
	retry := opts.Retry
	if retry == 0 {
		retry = DefaultRetryInterval
	}
	if interval > 0 && interval < retry {
		return nil, fmt.Errorf("release check interval %s is shorter than retry %s", interval, retry)
	}

	reqTimeout := opts.RequestTimeout
	if reqTimeout <= 0 {
		reqTimeout = DefaultRequestTimeout
	}

	installTimeout := opts.InstallTimeout
	if installTimeout <= 0 {
		installTimeout = DefaultInstallTimeout
	}

	panelStore := opts.PanelStore
	if panelStore == nil {
		if ps, ok := store.(PanelStateStore); ok {
			panelStore = ps
		}
	}

	runner := opts.Command
	if runner == nil {
		runner = defaultCommandRunner
	}

	clock := opts.Now
	if clock == nil {
		clock = time.Now
	}

	var embedded *Pin
	if opts.EmbeddedPin != "" {
		parsed, err := ParsePin(opts.EmbeddedPin)
		if err != nil {
			return nil, fmt.Errorf("embedded core pin: %w", err)
		}
		embedded = &parsed
	}

	c := &Checker{
		store:          store,
		panelStore:     panelStore,
		log:            log,
		opts:           opts,
		embeddedPin:    embedded,
		run:            runner,
		now:            clock,
		interval:       interval,
		retry:          retry,
		reqTimeout:     reqTimeout,
		installTimeout: installTimeout,
		checkSlot:      make(chan struct{}, 1),
		panelSlot:      make(chan struct{}, 1),
		state: persistedFile{
			Enabled: false,
			Route:   egress.DefaultRoute(),
		},
		wake: make(chan struct{}, 1),
	}

	raw, err := store.ReadUpdates(ctx)
	switch {
	case errors.Is(err, fs.ErrNotExist):
	case err != nil:
		log.Warn("updates state not read, using defaults", "err", err)
	default:
		var loaded persistedFile
		if err := json.Unmarshal(raw, &loaded); err != nil {
			log.Warn("updates state corrupt, using defaults", "err", err)

			break
		}
		if loaded.Route.Mode == "" {
			loaded.Route = egress.DefaultRoute()
		} else if validated, err := egress.ValidateRoute(loaded.Route); err == nil {
			loaded.Route = validated
		} else {
			log.Warn("saved updates route invalid, resetting to direct", "err", err)
			loaded.Route = egress.DefaultRoute()
		}
		c.state = loaded
		c.saved = sha256.Sum256(raw)
	}

	return c, nil
}

// Route returns the active internet-request route for daemon HTTP clients.
func (c *Checker) Route() egress.Route {
	c.mu.Lock()
	defer c.mu.Unlock()

	return c.state.Route
}

// Status returns a thread-safe snapshot of current settings, installed/pinned versions and cached check state.
func (c *Checker) Status() Snapshot {
	c.mu.Lock()
	state := cloneState(c.state)
	c.mu.Unlock()

	return c.buildSnapshot(state)
}

// UpdateSettings validates and persists the check switch and shared request route,
// immediately affecting subsequent release and rule set catalog requests.
func (c *Checker) UpdateSettings(ctx context.Context, next Settings) (Snapshot, error) {
	route, err := egress.ValidateRoute(next.Route)
	if err != nil {
		return Snapshot{}, fmt.Errorf("%w: %w", ErrSettingsInvalid, err)
	}

	c.mu.Lock()
	prev := c.state
	prevSaved := c.saved
	c.state.Enabled = next.Enabled
	c.state.Route = route
	if prev.Route != route && c.state.LastErrorCode != "" {
		c.state.LastErrorAt = nil
		c.state.LastErrorCode = ""
		c.state.LastError = ""
	}
	candidate := cloneState(c.state)
	data, marshalErr := json.Marshal(candidate)
	if marshalErr != nil {
		c.state = prev
		c.mu.Unlock()

		return Snapshot{}, marshalErr
	}
	sum := sha256.Sum256(data)
	needWrite := sum != prevSaved
	c.mu.Unlock()

	if needWrite {
		if err := c.store.WriteUpdates(ctx, data); err != nil {
			c.mu.Lock()
			c.state = prev
			c.saved = prevSaved
			c.mu.Unlock()

			return Snapshot{}, err
		}
		c.mu.Lock()
		c.saved = sum
		c.mu.Unlock()
	}

	c.notifyLoop()

	return c.Status(), nil
}

// Check executes an immediate release check (regardless of whether automatic daily
// checks are enabled), persists the updated state and returns a snapshot.
func (c *Checker) Check(ctx context.Context) (Snapshot, error) {
	select {
	case c.checkSlot <- struct{}{}:
		defer func() { <-c.checkSlot }()
	case <-ctx.Done():
		return Snapshot{}, ctx.Err()
	}

	snap, err := c.runCheck(ctx)
	if err == nil {
		c.mu.Lock()
		c.pinnedPanelTarget = ""
		c.mu.Unlock()
	}

	return snap, err
}

// Start launches the background daily check loop. While Enabled is false the loop
// sleeps without a timer and sends zero network requests.
func (c *Checker) Start() {
	c.mu.Lock()
	defer c.mu.Unlock()

	if c.stop != nil || c.interval <= 0 {
		return
	}

	ctx, cancel := context.WithCancel(context.Background())
	c.stop, c.done = cancel, make(chan struct{})

	go func(done chan struct{}) {
		defer close(done)
		c.loop(ctx)
	}(c.done)
}

// Close stops the background loop and waits for it to exit.
func (c *Checker) Close() {
	c.mu.Lock()
	stop, done := c.stop, c.done
	c.stop, c.done = nil, nil
	c.mu.Unlock()

	if stop == nil {
		return
	}

	stop()
	<-done
}

func (c *Checker) notifyLoop() {
	select {
	case c.wake <- struct{}{}:
	default:
	}
}

func (c *Checker) loop(ctx context.Context) {
	for {
		enabled, wait := c.nextSchedule(c.now())
		if !enabled {
			select {
			case <-ctx.Done():
				return
			case <-c.wake:
				continue
			}
		}

		timer := time.NewTimer(wait)
		select {
		case <-ctx.Done():
			timer.Stop()

			return
		case <-c.wake:
			timer.Stop()

			continue
		case <-timer.C:
		}

		select {
		case c.checkSlot <- struct{}{}:
			_, err := c.runCheck(ctx)
			<-c.checkSlot
			if err != nil && ctx.Err() != nil {
				return
			}
		case <-ctx.Done():
			return
		}
	}
}

func (c *Checker) nextSchedule(now time.Time) (enabled bool, wait time.Duration) {
	c.mu.Lock()
	defer c.mu.Unlock()

	if !c.state.Enabled {
		return false, 0
	}

	if c.state.LastErrorCode != "" && c.state.LastErrorAt != nil {
		failedAt := time.Unix(*c.state.LastErrorAt, 0)
		if failedAt.After(now) {
			return true, 0
		}

		return true, max(0, c.retry-now.Sub(failedAt))
	}

	if c.state.CheckedAt == nil {
		return true, 0
	}

	checkedAt := time.Unix(*c.state.CheckedAt, 0)
	if checkedAt.After(now) {
		return true, 0
	}

	return true, max(0, c.interval-now.Sub(checkedAt))
}

func (c *Checker) runCheck(ctx context.Context) (Snapshot, error) {
	if err := ctx.Err(); err != nil {
		return Snapshot{}, err
	}

	sub, feedFileErr := discoverFeed(c.opts.FeedFile, c.opts.Version)
	if feedFileErr != nil {
		c.log.Warn("apk feed list not read, falling back to GitHub Releases", "err", feedFileErr)
	}

	batch, closeBatch, err := c.openClient(ctx)
	if err != nil {
		if ctx.Err() != nil && errors.Is(err, context.Canceled) {
			return Snapshot{}, err
		}

		return c.recordFailure(ctx, err, err)
	}
	defer func() {
		if closeBatch != nil {
			_ = closeBatch()
		}
	}()

	var outcome checkOutcome
	var checkErr error
	var feedEmpty bool

	if sub.configured {
		outcome, checkErr = c.checkFeed(ctx, batch, sub)
		switch {
		case checkErr == nil:
			return c.recordSuccess(ctx, outcome)
		case ctx.Err() != nil && errors.Is(checkErr, context.Canceled):
			return Snapshot{}, ctx.Err()
		case errors.Is(checkErr, errNoChannelRelease):
			feedEmpty = true
		default:
			c.log.Warn("apk feed release check did not succeed, trying GitHub Releases",
				"channel", sub.channel, "err", checkErr)
		}
	}

	ghOutcome, ghErr := c.checkGitHub(ctx, batch, sub.channel)
	switch {
	case ghErr == nil:
		return c.recordSuccess(ctx, ghOutcome)
	case ctx.Err() != nil && errors.Is(ghErr, context.Canceled):
		return Snapshot{}, ctx.Err()
	case errors.Is(ghErr, errNoChannelRelease):
		if feedEmpty || !sub.configured {
			return c.recordSuccess(ctx, checkOutcome{})
		}
	}

	combined := ghErr
	if checkErr != nil && !feedEmpty {
		combined = errors.Join(checkErr, ghErr)
	}

	return c.recordFailure(ctx, ghErr, combined)
}

func (c *Checker) openClient(ctx context.Context) (*http.Client, func() error, error) {
	return c.openClientWithTimeout(ctx, c.reqTimeout)
}

func (c *Checker) openInstallClient(ctx context.Context) (*http.Client, func() error, error) {
	return c.openClientWithTimeout(ctx, c.installTimeout)
}

func (c *Checker) openClientWithTimeout(ctx context.Context, timeout time.Duration) (*http.Client, func() error, error) {
	if c.opts.Open == nil {
		return &http.Client{Timeout: timeout}, nil, nil
	}

	rt, closeFn, err := c.opts.Open(ctx)
	if err != nil {
		return nil, nil, err
	}

	return &http.Client{
		Transport: rt,
		Timeout:   timeout,
	}, closeFn, nil
}

func (c *Checker) recordSuccess(ctx context.Context, outcome checkOutcome) (Snapshot, error) {
	stamp := c.now().Unix()

	c.mu.Lock()
	prev := c.state
	prevSaved := c.saved
	c.state.CheckedAt = &stamp
	c.state.Metabox = cloneMetabox(outcome.metabox)
	c.state.Core = cloneCore(outcome.core)
	c.state.LastErrorAt = nil
	c.state.LastErrorCode = ""
	c.state.LastError = ""
	candidate := cloneState(c.state)
	c.mu.Unlock()

	if err := c.persist(ctx, candidate, prev, prevSaved); err != nil {
		return Snapshot{}, err
	}

	var latestMetabox, latestCore string
	var source Source
	if outcome.metabox != nil {
		latestMetabox = outcome.metabox.Latest
		source = outcome.metabox.Source
	}
	if outcome.core != nil {
		latestCore = outcome.core.Latest
	}
	c.log.Info("release check completed", "metabox", latestMetabox, "core", latestCore, "source", source)

	return c.Status(), nil
}

func (c *Checker) recordFailure(ctx context.Context, classifyErr, logErr error) (Snapshot, error) {
	stamp := c.now().Unix()
	code, msg := classifyCheckError(c.opts.Lang, classifyErr)

	c.log.Warn("release check did not complete", "code", code, "err", logErr)

	c.mu.Lock()
	prev := c.state
	prevSaved := c.saved
	c.state.LastErrorAt = &stamp
	c.state.LastErrorCode = code
	c.state.LastError = msg
	candidate := cloneState(c.state)
	c.mu.Unlock()

	if saveErr := c.persist(ctx, candidate, prev, prevSaved); saveErr != nil {
		return Snapshot{}, saveErr
	}

	return c.Status(), nil
}

func (c *Checker) persist(ctx context.Context, candidate, prev persistedFile, prevSaved [sha256.Size]byte) error {
	data, err := json.Marshal(candidate)
	if err != nil {
		c.mu.Lock()
		c.state = prev
		c.saved = prevSaved
		c.mu.Unlock()

		return fmt.Errorf("encode updates state: %w", err)
	}

	sum := sha256.Sum256(data)
	if sum == prevSaved {
		return nil
	}

	if err := c.store.WriteUpdates(ctx, data); err != nil {
		c.mu.Lock()
		c.state = prev
		c.saved = prevSaved
		c.mu.Unlock()

		return err
	}

	c.mu.Lock()
	c.saved = sum
	c.mu.Unlock()

	return nil
}

func classifyCheckError(lang locale.Lang, err error) (ErrorCode, string) {
	if routeErr, ok := errors.AsType[*egress.RouteError](err); ok {
		switch routeErr.Reason {
		case egress.ReasonConfigMissing:
			return ErrCodeConfigMissing, locale.T(lang, "no config file")
		case egress.ReasonOutboundMissing:
			return ErrCodeOutboundMissing, locale.Sprintf(lang, "outbound %q is not in the applied configuration", routeErr.Outbound)
		case egress.ReasonMarkFailed:
			return ErrCodeRouteFailed, locale.T(lang, "direct bypass mark could not be set")
		default:
			if routeErr.Mode == egress.ModeOutbound {
				return ErrCodeRouteFailed, locale.Sprintf(lang, "request through outbound %q did not complete", routeErr.Outbound)
			}

			return ErrCodeRouteFailed, locale.T(lang, "release sources could not be reached")
		}
	}

	return ErrCodeSourcesUnavailable, locale.T(lang, "release sources could not be reached")
}

func (c *Checker) buildSnapshot(state persistedFile) Snapshot {
	sub, _ := discoverFeed(c.opts.FeedFile, c.opts.Version)

	return Snapshot{
		Enabled:                 state.Enabled,
		Route:                   state.Route,
		Channel:                 sub.channel,
		FeedConfigured:          sub.configured,
		PackageManagerAvailable: fileExecutable(c.opts.APK),
		InstalledMetabox:        c.opts.Version,
		InstalledCore:           c.installedCoreVersion(),
		PinnedCore:              c.pinnedCoreVersion(),
		CheckedAt:               cloneInt64(state.CheckedAt),
		Metabox:                 cloneMetabox(state.Metabox),
		Core:                    cloneCore(state.Core),
		SelfUpdate:              c.readSelfUpdate(context.Background()),
		LastErrorAt:             cloneInt64(state.LastErrorAt),
		LastErrorCode:           state.LastErrorCode,
		LastError:               state.LastError,
	}
}

func (c *Checker) installedCoreVersion() string {
	if c.opts.LiveInstalledCore != nil {
		if v := c.opts.LiveInstalledCore(); v != "" {
			return v
		}
	}

	return c.opts.InstalledCore
}

func (c *Checker) pinnedCoreVersion() string {
	if c.embeddedPin != nil {
		return c.embeddedPin.Version
	}

	return c.opts.SchemaVersion
}

func (c *Checker) embeddedCoreRelease() *CoreRelease {
	if c.embeddedPin != nil {
		return &CoreRelease{
			Latest: c.embeddedPin.Version,
			SHA256: maps.Clone(c.embeddedPin.SHA256),
		}
	}
	if c.opts.SchemaVersion != "" {
		return &CoreRelease{Latest: c.opts.SchemaVersion}
	}

	return nil
}

func (c *Checker) newRequest(ctx context.Context, targetURL, accept string) (*http.Request, error) {
	req, err := http.NewRequestWithContext(ctx, http.MethodGet, targetURL, nil)
	if err != nil {
		return nil, err
	}

	ua := c.opts.UserAgent
	if ua == "" {
		ua = "metaboxd/" + c.opts.Version
	}
	req.Header.Set("User-Agent", ua)
	if accept != "" {
		req.Header.Set("Accept", accept)
	}

	return req, nil
}

func fileExecutable(path string) bool {
	if path == "" {
		return false
	}
	info, err := os.Stat(path)

	return err == nil && info.Mode().IsRegular() && info.Mode()&0o111 != 0
}

func cloneState(in persistedFile) persistedFile {
	return persistedFile{
		Enabled:       in.Enabled,
		Route:         in.Route,
		CheckedAt:     cloneInt64(in.CheckedAt),
		Metabox:       cloneMetabox(in.Metabox),
		Core:          cloneCore(in.Core),
		LastErrorAt:   cloneInt64(in.LastErrorAt),
		LastErrorCode: in.LastErrorCode,
		LastError:     in.LastError,
	}
}

func cloneInt64(v *int64) *int64 {
	if v == nil {
		return nil
	}
	copyVal := *v

	return &copyVal
}

func cloneMetabox(in *MetaboxRelease) *MetaboxRelease {
	if in == nil {
		return nil
	}
	copyVal := *in

	return &copyVal
}

func cloneCore(in *CoreRelease) *CoreRelease {
	if in == nil {
		return nil
	}

	return &CoreRelease{
		Latest: in.Latest,
		SHA256: maps.Clone(in.SHA256),
	}
}
