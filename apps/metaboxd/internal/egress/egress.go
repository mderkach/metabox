// Package egress routes daemon-originated internet HTTP requests directly with the
// dataplane bypass socket mark or through a configured outbound via `tools connect`.
package egress

import (
	"context"
	"errors"
	"fmt"
	"net"
	"net/http"
	"os"
	"path/filepath"
	"strings"
	"sync"
	"syscall"
	"time"
	"unicode"

	"metabox/internal/clashapi"
	"metabox/internal/config"
	"metabox/internal/dataplane"
)

const (
	maxOutboundTagLen   = 256
	dialTimeout         = 15 * time.Second
	tlsHandshakeTimeout = 15 * time.Second
	idleConnTimeout     = 30 * time.Second
)

// Mode selects how daemon internet requests leave the router.
type Mode string

const (
	// ModeDirect sends requests directly, marking sockets with self_mark on Linux.
	ModeDirect Mode = "direct"
	// ModeOutbound tunnels requests through a configured outbound of the applied config.
	ModeOutbound Mode = "outbound"
)

// Route identifies the selected internet-request route.
type Route struct {
	Mode     Mode   `json:"mode"`
	Outbound string `json:"outbound,omitempty"`
}

// DefaultRoute returns the default direct route.
func DefaultRoute() Route {
	return Route{Mode: ModeDirect}
}

// ErrInvalidRoute means a route mode or outbound tag failed syntax validation.
var ErrInvalidRoute = errors.New("invalid request route")

// ValidateRoute normalizes and validates a route selection.
func ValidateRoute(r Route) (Route, error) {
	tag := strings.TrimSpace(r.Outbound)

	switch r.Mode {
	case ModeDirect:
		if tag != "" {
			return Route{}, fmt.Errorf("%w: direct mode takes no outbound tag", ErrInvalidRoute)
		}

		return Route{Mode: ModeDirect}, nil
	case ModeOutbound:
		if tag == "" {
			return Route{}, fmt.Errorf("%w: outbound tag is empty", ErrInvalidRoute)
		}
		if len(tag) > maxOutboundTagLen {
			return Route{}, fmt.Errorf("%w: outbound tag exceeds %d bytes", ErrInvalidRoute, maxOutboundTagLen)
		}
		for _, ch := range tag {
			if unicode.IsControl(ch) {
				return Route{}, fmt.Errorf("%w: outbound tag contains control characters", ErrInvalidRoute)
			}
		}

		return Route{Mode: ModeOutbound, Outbound: tag}, nil
	default:
		return Route{}, fmt.Errorf("%w: unknown mode %q", ErrInvalidRoute, r.Mode)
	}
}

// ErrorReason classifies why opening or using a route failed.
type ErrorReason string

const (
	// ReasonConfigMissing means outbound routing was requested without an applied config.
	ReasonConfigMissing ErrorReason = "config_missing"
	// ReasonOutboundMissing means the chosen outbound tag is absent from the applied config.
	ReasonOutboundMissing ErrorReason = "outbound_missing"
	// ReasonMarkFailed means direct bypass socket marking failed under active interception.
	ReasonMarkFailed ErrorReason = "mark_failed"
	// ReasonConnectFailed means staging or dialing through the chosen route failed.
	ReasonConnectFailed ErrorReason = "connect_failed"
)

// RouteError reports an explicit failure of the configured request route without fallback.
type RouteError struct {
	Mode     Mode
	Outbound string
	Reason   ErrorReason
	Err      error
}

func (e *RouteError) Error() string {
	switch {
	case e.Mode == ModeOutbound && e.Err != nil:
		return fmt.Sprintf("outbound %q (%s): %v", e.Outbound, e.Reason, e.Err)
	case e.Mode == ModeOutbound:
		return fmt.Sprintf("outbound %q (%s)", e.Outbound, e.Reason)
	case e.Err != nil:
		return fmt.Sprintf("direct route (%s): %v", e.Reason, e.Err)
	default:
		return fmt.Sprintf("direct route (%s)", e.Reason)
	}
}

func (e *RouteError) Unwrap() error {
	return e.Err
}

// Plane reads the dataplane interception model.
type Plane interface {
	Model(ctx context.Context) (dataplane.Model, error)
}

// ConfigReader reads the applied core configuration bytes.
type ConfigReader interface {
	Read(ctx context.Context) ([]byte, error)
}

// CacheCopier creates a lock-free snapshot of the live core cache database.
type CacheCopier interface {
	Copy(ctx context.Context, src, dst string) error
}

// Options wires the shared daemon outbound HTTP router.
type Options struct {
	// Binary is the absolute path to the core executable used for `tools connect`.
	Binary string
	// ConfigDir is passed as `-D` to `tools connect` so relative asset paths match the service.
	ConfigDir string
	// CachePath resolves a relative experimental.cache_file.path against the service workdir.
	CachePath func(ctx context.Context, path string) string
	Cache     CacheCopier
	Plane     Plane
	Config    ConfigReader
	// Route returns the active route setting at batch creation time.
	Route func() Route
	// TempDir overrides the parent directory for `/tmp` staging in tests.
	TempDir string

	// Test hooks for Linux SO_MARK behavior on non-Linux or unprivileged hosts.
	markSupported *bool
	setMark       func(fd uintptr, mark uint32) error
}

// Router opens short-lived HTTP transport batches obeying the active route setting.
type Router struct {
	opts          Options
	markSupported bool
	setMark       func(fd uintptr, mark uint32) error
}

// New validates paths and assembles the shared request router.
func New(opts Options) (*Router, error) {
	if opts.Binary != "" && !filepath.IsAbs(opts.Binary) {
		return nil, fmt.Errorf("binary path %q is not absolute", opts.Binary)
	}
	if opts.ConfigDir != "" && !filepath.IsAbs(opts.ConfigDir) {
		return nil, fmt.Errorf("config directory %q is not absolute", opts.ConfigDir)
	}

	supported := platformMarkSupported
	if opts.markSupported != nil {
		supported = *opts.markSupported
	}

	setter := setSocketMark
	if opts.setMark != nil {
		setter = opts.setMark
	}

	return &Router{
		opts:          opts,
		markSupported: supported,
		setMark:       setter,
	}, nil
}

// OpenRoundTripper adapts Open to consumers declaring a transport-opener callback.
func (r *Router) OpenRoundTripper(ctx context.Context) (http.RoundTripper, func() error, error) {
	batch, err := r.Open(ctx)
	if err != nil {
		return nil, nil, err
	}

	return batch, batch.Close, nil
}

// Open prepares one HTTP keep-alive transport batch for the currently configured route.
// Callers must close the returned Batch when finished so child connections and any
// `/tmp` staging directory are cleaned up.
func (r *Router) Open(ctx context.Context) (*Batch, error) {
	if err := ctx.Err(); err != nil {
		return nil, err
	}

	route := DefaultRoute()
	if r.opts.Route != nil {
		route = r.opts.Route()
		if route.Mode == "" {
			route = DefaultRoute()
		}
	}

	validated, err := ValidateRoute(route)
	if err != nil {
		return nil, &RouteError{
			Mode:     route.Mode,
			Outbound: route.Outbound,
			Reason:   ReasonConnectFailed,
			Err:      err,
		}
	}

	switch validated.Mode {
	case ModeDirect:
		return r.openDirect(ctx)
	case ModeOutbound:
		return r.openOutbound(ctx, validated.Outbound)
	default:
		return nil, &RouteError{Mode: validated.Mode, Reason: ReasonConnectFailed, Err: ErrInvalidRoute}
	}
}

func (r *Router) openDirect(ctx context.Context) (*Batch, error) {
	dialer := &net.Dialer{
		Timeout: dialTimeout,
	}
	if err := r.configureDirectDialer(ctx, dialer); err != nil {
		return nil, err
	}

	transport := &http.Transport{
		DialContext:         dialer.DialContext,
		TLSHandshakeTimeout: tlsHandshakeTimeout,
		IdleConnTimeout:     idleConnTimeout,
		MaxIdleConns:        8,
		MaxIdleConnsPerHost: 4,
	}

	return &Batch{
		route:     DefaultRoute(),
		transport: transport,
	}, nil
}

func (r *Router) configureDirectDialer(ctx context.Context, dialer *net.Dialer) error {
	if !r.markSupported || r.opts.Plane == nil {
		return nil
	}

	model, err := r.opts.Plane.Model(ctx)
	if err != nil {
		if errors.Is(err, context.Canceled) || errors.Is(err, context.DeadlineExceeded) {
			return err
		}
		if errors.Is(err, dataplane.ErrUnavailable) {
			return nil
		}

		return &RouteError{
			Mode:   ModeDirect,
			Reason: ReasonMarkFailed,
			Err:    fmt.Errorf("read dataplane model: %w", err),
		}
	}

	if model.Enabled {
		if model.SelfMark == 0 {
			return &RouteError{
				Mode:   ModeDirect,
				Reason: ReasonMarkFailed,
				Err:    errors.New("dataplane self_mark is zero while interception is enabled"),
			}
		}

		dialer.Control = func(_, _ string, raw syscall.RawConn) error {
			var markErr error
			if err := raw.Control(func(fd uintptr) {
				markErr = r.setMark(fd, model.SelfMark)
			}); err != nil {
				return &RouteError{Mode: ModeDirect, Reason: ReasonMarkFailed, Err: err}
			}
			if markErr != nil {
				return &RouteError{Mode: ModeDirect, Reason: ReasonMarkFailed, Err: markErr}
			}

			return nil
		}

		return nil
	}

	if model.SelfMark == 0 {
		return nil
	}

	dialer.Control = func(_, _ string, raw syscall.RawConn) error {
		var markErr error
		if err := raw.Control(func(fd uintptr) {
			markErr = r.setMark(fd, model.SelfMark)
		}); err != nil {
			return err
		}
		if errors.Is(markErr, syscall.EPERM) {
			return nil
		}

		return markErr
	}

	return nil
}

func (r *Router) openOutbound(ctx context.Context, tag string) (*Batch, error) {
	if r.opts.Config == nil {
		return nil, &RouteError{
			Mode:     ModeOutbound,
			Outbound: tag,
			Reason:   ReasonConfigMissing,
			Err:      config.ErrNoConfig,
		}
	}

	data, err := r.opts.Config.Read(ctx)
	if err != nil {
		if errors.Is(err, context.Canceled) || errors.Is(err, context.DeadlineExceeded) {
			return nil, err
		}
		reason := ReasonConnectFailed
		if errors.Is(err, config.ErrNoConfig) {
			reason = ReasonConfigMissing
		}

		return nil, &RouteError{
			Mode:     ModeOutbound,
			Outbound: tag,
			Reason:   reason,
			Err:      err,
		}
	}

	proj, err := clashapi.ReadEgress(data)
	if err != nil {
		return nil, &RouteError{
			Mode:     ModeOutbound,
			Outbound: tag,
			Reason:   ReasonConnectFailed,
			Err:      err,
		}
	}

	if _, ok := proj.Outbounds[tag]; !ok {
		return nil, &RouteError{
			Mode:     ModeOutbound,
			Outbound: tag,
			Reason:   ReasonOutboundMissing,
			Err:      fmt.Errorf("outbound %q is not in the applied configuration", tag),
		}
	}

	if r.opts.Binary == "" {
		return nil, &RouteError{
			Mode:     ModeOutbound,
			Outbound: tag,
			Reason:   ReasonConnectFailed,
			Err:      errors.New("core binary path is empty"),
		}
	}

	var defaultMark uint32
	if r.opts.Plane != nil {
		if model, modelErr := r.opts.Plane.Model(ctx); modelErr == nil && model.Enabled && model.SelfMark > 0 {
			defaultMark = model.SelfMark
		}
	}

	stageDir, err := os.MkdirTemp(r.opts.TempDir, "metabox-egress-*")
	if err != nil {
		return nil, &RouteError{
			Mode:     ModeOutbound,
			Outbound: tag,
			Reason:   ReasonConnectFailed,
			Err:      fmt.Errorf("create staging directory: %w", err),
		}
	}
	cleanupStage := true
	defer func() {
		if cleanupStage {
			_ = os.RemoveAll(stageDir)
		}
	}()

	var stagedCachePath string
	if proj.CacheEnabled {
		liveCache := r.resolveCachePath(ctx, proj.CachePath)
		info, statErr := os.Stat(liveCache)
		switch {
		case errors.Is(statErr, os.ErrNotExist):
		case statErr != nil:
			return nil, &RouteError{
				Mode:     ModeOutbound,
				Outbound: tag,
				Reason:   ReasonConnectFailed,
				Err:      fmt.Errorf("stat live cache: %w", statErr),
			}
		case !info.Mode().IsRegular():
			return nil, &RouteError{
				Mode:     ModeOutbound,
				Outbound: tag,
				Reason:   ReasonConnectFailed,
				Err:      errors.New("live cache path is not a regular file"),
			}
		default:
			if r.opts.Cache == nil {
				return nil, &RouteError{
					Mode:     ModeOutbound,
					Outbound: tag,
					Reason:   ReasonConnectFailed,
					Err:      errors.New("cache snapshotter is not configured"),
				}
			}
			dst := filepath.Join(stageDir, "cache.db")
			if err := r.opts.Cache.Copy(ctx, liveCache, dst); err != nil {
				if errors.Is(err, context.Canceled) || errors.Is(err, context.DeadlineExceeded) {
					return nil, err
				}

				return nil, &RouteError{
					Mode:     ModeOutbound,
					Outbound: tag,
					Reason:   ReasonConnectFailed,
					Err:      fmt.Errorf("copy cache snapshot: %w", err),
				}
			}
			stagedCachePath = dst
		}
	}

	stagedBytes, err := clashapi.StageEgress(data, stagedCachePath, defaultMark)
	if err != nil {
		return nil, &RouteError{
			Mode:     ModeOutbound,
			Outbound: tag,
			Reason:   ReasonConnectFailed,
			Err:      fmt.Errorf("stage config: %w", err),
		}
	}

	stagedConfigPath := filepath.Join(stageDir, "config.json")
	if err := os.WriteFile(stagedConfigPath, stagedBytes, 0o600); err != nil {
		return nil, &RouteError{
			Mode:     ModeOutbound,
			Outbound: tag,
			Reason:   ReasonConnectFailed,
			Err:      fmt.Errorf("write staged config: %w", err),
		}
	}

	configDir := r.opts.ConfigDir
	if configDir == "" {
		configDir = stageDir
	}

	batchCtx, batchCancel := context.WithCancel(context.Background())
	batch := &Batch{
		route:       Route{Mode: ModeOutbound, Outbound: tag},
		stageDir:    stageDir,
		batchCtx:    batchCtx,
		batchCancel: batchCancel,
	}

	transport := &http.Transport{
		DialContext: func(dialCtx context.Context, _, address string) (net.Conn, error) {
			if err := dialCtx.Err(); err != nil {
				return nil, err
			}
			conn, err := startConnect(batchCtx, r.opts.Binary, stagedConfigPath, configDir, tag, address)
			if err != nil {
				return nil, err
			}
			if !batch.track(conn) {
				_ = conn.Close()

				return nil, &RouteError{
					Mode:     ModeOutbound,
					Outbound: tag,
					Reason:   ReasonConnectFailed,
					Err:      errors.New("egress batch is closed"),
				}
			}

			return conn, nil
		},
		TLSHandshakeTimeout: tlsHandshakeTimeout,
		IdleConnTimeout:     idleConnTimeout,
		MaxIdleConns:        4,
		MaxIdleConnsPerHost: 2,
		ForceAttemptHTTP2:   false,
	}
	batch.transport = transport
	cleanupStage = false

	return batch, nil
}

func (r *Router) resolveCachePath(ctx context.Context, path string) string {
	if r.opts.CachePath != nil {
		return r.opts.CachePath(ctx, path)
	}
	if filepath.IsAbs(path) || r.opts.ConfigDir == "" {
		return path
	}

	return filepath.Join(r.opts.ConfigDir, path)
}

// Batch is one keep-alive HTTP transport session bound to a single route evaluation.
type Batch struct {
	route       Route
	transport   *http.Transport
	stageDir    string
	batchCtx    context.Context
	batchCancel context.CancelFunc

	mu        sync.Mutex
	closed    bool
	conns     []*pipeConn
	closeOnce sync.Once
	closeErr  error
}

// Route returns the route configuration active for this batch.
func (b *Batch) Route() Route {
	return b.route
}

// Client returns an *http.Client backed by this batch transport.
func (b *Batch) Client(timeout time.Duration) *http.Client {
	return &http.Client{
		Transport: b,
		Timeout:   timeout,
	}
}

// RoundTrip executes one HTTP transaction without falling back across routes.
func (b *Batch) RoundTrip(req *http.Request) (*http.Response, error) {
	resp, err := b.transport.RoundTrip(req)
	if err == nil {
		return resp, nil
	}

	if _, ok := errors.AsType[*RouteError](err); ok {
		return nil, err
	}
	if b.route.Mode == ModeOutbound {
		if req.Context().Err() != nil && errors.Is(err, context.Canceled) {
			return nil, err
		}

		return nil, &RouteError{
			Mode:     ModeOutbound,
			Outbound: b.route.Outbound,
			Reason:   ReasonConnectFailed,
			Err:      err,
		}
	}

	return nil, err
}

func (b *Batch) track(conn *pipeConn) bool {
	b.mu.Lock()
	defer b.mu.Unlock()

	if b.closed {
		return false
	}
	b.conns = append(b.conns, conn)

	return true
}

// Close shuts down idle connections, stops any `tools connect` helpers and deletes
// the private `/tmp` staging directory.
func (b *Batch) Close() error {
	b.closeOnce.Do(func() {
		b.mu.Lock()
		b.closed = true
		conns := b.conns
		b.conns = nil
		b.mu.Unlock()

		if b.transport != nil {
			b.transport.CloseIdleConnections()
		}
		if b.batchCancel != nil {
			b.batchCancel()
		}
		for _, conn := range conns {
			_ = conn.Close()
		}
		if b.stageDir != "" {
			b.closeErr = os.RemoveAll(b.stageDir)
		}
	})

	return b.closeErr
}
