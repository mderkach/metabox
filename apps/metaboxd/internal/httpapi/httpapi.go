// Package httpapi is the HTTP layer of the daemon: routes, the middleware chain and the single
// response format. Domain dependencies come through the constructor, the package does not
// assemble them itself.
package httpapi

import (
	"context"
	"crypto/rand"
	"crypto/sha256"
	"encoding/hex"
	"encoding/json"
	"errors"
	"io"
	"log/slog"
	"math"
	"mime"
	"net/http"
	"strconv"
	"strings"
	"time"

	"metabox/internal/apply"
	"metabox/internal/cert"
	"metabox/internal/clashapi"
	"metabox/internal/config"
	"metabox/internal/contract"
	"metabox/internal/dataplane"
	"metabox/internal/devices"
	"metabox/internal/events"
	"metabox/internal/history"
	"metabox/internal/locale"
	"metabox/internal/redaction"
	"metabox/internal/route"
	"metabox/internal/ruleset"
	"metabox/internal/singbox"
)

// maxConfigBytes is the ceiling on a request body. The config comes as bytes, and without
// a limit one request takes as much memory as it sent. Four
// megabytes cover a 500-rule config with a margin.
const maxConfigBytes = 4 << 20

// maxApplyBytes is the ceiling of the apply envelope: besides the config it carries list
// files, and a large list is megabytes of domains.
const maxApplyBytes = 16 << 20

// applyJSONType is the apply envelope body type. Its own, not application/json:
// the config itself is JSON too, and by the common type the envelope cannot be told from the bare
// config bytes.
const applyJSONType = "application/vnd.metabox.apply+json"

// maxDeviceNameBytes is the ceiling of the name edit body: it holds one line of up to
// sixty-four characters.
const maxDeviceNameBytes = 4 << 10

// Applier is the apply cycle. The interface is declared here, at the consumer, and
// contains only the methods the handlers use.
type Applier interface {
	Start(ctx context.Context, cfg []byte, lists apply.Lists, base, listsBase string) (apply.Transaction, error)
	Confirm(ctx context.Context, id string) (apply.Transaction, error)
	Current() apply.Transaction
}

// Service is control of the sing-box service through the init script. The interface
// is declared here, at the consumer.
type Service interface {
	State(ctx context.Context) (singbox.State, error)
	Start(ctx context.Context) error
	Stop(ctx context.Context) error
	Restart(ctx context.Context) error
}

// Recovery runs a start of the sing-box service and repairs a core that crashes on its cache
// file right after it. The interface is declared here, at the consumer.
type Recovery interface {
	Watch(ctx context.Context, start func(context.Context) error) error
}

// RecoveryNotices holds the cache recovery notice shared by all panel sessions.
type RecoveryNotices interface {
	Recovery(context.Context) (*config.Recovery, error)
	DismissRecovery(context.Context) error
}

// Restarter restarts the daemon's own service. The interface is declared here, at the
// consumer.
type Restarter interface {
	// Restart launches the restart and returns before this process is stopped.
	Restart(ctx context.Context) error
}

// EventStream serves the runtime stream. Serve returns an error only before it writes
// anything: beyond its reader limit that is events.ErrTooManySubscribers.
type EventStream interface {
	Serve(w http.ResponseWriter, r *http.Request) error
}

// ConfigReader returns the applied config and its history. The interface is declared
// here, at the consumer, and contains only reading: the files are owned by
// config.Store, and the write goes by the Apply protocol.
type ConfigReader interface {
	Read(ctx context.Context) ([]byte, error)
	ReadLists(ctx context.Context) (map[string][]byte, error)
	ListStats(ctx context.Context) (map[string]config.ListStat, error)
	ListSums(ctx context.Context) (map[string]string, error)
	LastRunningSum(ctx context.Context) (string, error)
	History(ctx context.Context) ([]config.Version, []config.SkippedVersion, error)
	ReadVersion(ctx context.Context, id int) ([]byte, error)
	ReadVersionLists(ctx context.Context, id int) (map[string][]byte, error)
}

// Explainer explains the route of a connection. The interface is declared here, at the
// consumer: the layer does not know where the core data comes from.
type Explainer interface {
	Explain(ctx context.Context, id string) (route.Explanation, error)
}

// Options are the layer settings that come into the daemon as flags.
type Options struct {
	Version string
	// Lang is the language of the texts in error answers; the zero value is English.
	Lang locale.Lang
	// SingboxVersion is the binary version on the device: the panel forms are built for
	// one fork version, and a mismatch with the binary is visible only from here. An empty
	// string means the version could not be read.
	SingboxVersion string
	// SingboxTags are the binary build tags. nil means the build composition was not
	// read, an empty list means the binary is built without tags.
	SingboxTags []string
	// LiveCoreBuild returns a refreshed core version and build tags after a core package update.
	LiveCoreBuild func() (string, []string)
	// AllowedOrigin is an allowed Origin beyond the match with Host. An empty
	// string means no relaxations: the origin check rule applies
	// in pure form.
	AllowedOrigin string
	// SPA serves the embedded interface. nil means the binary is built without
	// the frontend: the API keeps working, and the panel explains what is missing.
	SPA http.Handler
	// Service controls the sing-box service. nil means control
	// is unavailable: the panel opens, but the service card does not show.
	Service Service
	// Recovery watches a start and a restart of the service. nil means they run unwatched.
	Recovery Recovery
	Notices  RecoveryNotices
	// Restart restarts the daemon's own service. nil means there is nothing to restart it
	// with: there is no restart handler.
	Restart Restarter
	// Events is the single runtime stream to the panel. nil means the
	// stream is not assembled: the screens stay on the Clash API proxy.
	Events EventStream
	// Clash proxies the sing-box runtime under the clashapi.Prefix branch. nil
	// means the proxy is not assembled: the panel opens, but the runtime screens
	// degrade.
	Clash http.Handler
	// Explain explains the route of a connection. nil means
	// there is no runtime source: the connections screen stays without an explanation.
	Explain Explainer
	// Hits returns the rule hit count. nil means nobody
	// keeps it: the rule list stays without a hits column.
	Hits HitsReader
	// History returns the traffic history accumulated by the daemon. nil means
	// nobody accumulates it: a chart deeper than a minute is not shown.
	History HistoryReader
	// Latency returns bounded per-server measurements for the current core and its history.
	Latency func(context.Context) (bool, []history.ServerLatency)
	// Outbounds is nil when the persisted metadata could not be loaded.
	Outbounds OutboundRegistry
	// ConfiguredOutbounds and RuntimeOutbounds must both be available to mark a tag unused.
	ConfiguredOutbounds func(context.Context) (map[string]struct{}, error)
	RuntimeOutbounds    func(context.Context) (map[string]string, error)
	// RuleSets returns the catalog of ready rule sets. nil means there is no catalog:
	// the rule set connection form stays with its own address.
	RuleSets RuleSetsReader
	// CachedRuleSets reads the core's saved remote rule set metadata. nil disables the route.
	CachedRuleSets CachedRuleSetsReader
	// Runtime reports whether a sing-box process is running on the device. nil
	// means there is nothing to observe with: the service state is then read only from
	// procd, and the panel will not see a foreign process.
	Runtime RuntimeObserver
	// Devices returns the LAN devices and stores their own names. nil means the
	// list is not assembled: the panel labels connection sources with addresses.
	Devices DeviceRegistry
	// Dataplane reads the dataplane model. nil means there is nothing to read it
	// with: there is no dataplane handler.
	Dataplane DataplaneReader
	// Networks reads available interception interfaces independently of the saved model.
	// nil disables network discovery without disabling ordinary dataplane edits.
	Networks NetworkReader
	// Plane changes the dataplane model by the apply protocol. nil means the
	// model is only read: there is no write handler.
	Plane PlaneApplier
	// Logs reads the sing-box log. nil means there is nothing to read it with: there are no
	// log handlers.
	Logs LogReader
	// Diag checks the dataplane. nil means there is nothing to check with: there is no
	// diagnostics handler.
	Diag Diagnoser
	// ServiceDiag inspects a resolved applied service rule and runs scoped probes. nil disables
	// the contextual service route endpoints.
	ServiceDiag ServiceDiagnoser
	// DiagBundle assembles read-only redacted diagnostic bundles. nil disables GET /api/diag/bundle.
	DiagBundle DiagBundler
	// DiagTrace controls bounded in-memory reproduction traces. nil disables /api/diag/trace*.
	DiagTrace DiagTracer
	// Auth guards the panel with an optional password. nil means there is no guard: the
	// API is open and there are no login handlers.
	Auth Guard
	// MCP serves agents at /mcp behind its own token. nil means there is no MCP: the
	// endpoint answers as an unknown path and there are no settings handlers.
	MCP MCP
	// HTTPS reports that the listeners serve TLS: a plain request is redirected to the
	// same address over https, and the session cookie carries Secure. The health check
	// and the root certificate stay reachable over plain http.
	HTTPS bool
	// CA returns the panel root certificate in PEM, served at /metabox-ca.crt for the
	// owner to install on their devices. nil means there is no file to serve.
	CA func() []byte
	// Access reads saved metabox.main UCI settings for GET /api/access. nil marks UCI unavailable.
	Access AccessReader
	// Updates manages release checks and the shared daemon internet-request route. nil disables /api/updates*.
	Updates UpdatesManager
	// CoreUpdates runs core package Apply transactions. nil disables /api/updates/core*.
	CoreUpdates CoreApplier
	// RequestedAddrs, BoundAddrs, and FailedAddrs are the startup listener snapshots for GET /api/access.
	RequestedAddrs []string
	BoundAddrs     []string
	FailedAddrs    []string
	// HTTPSCert and HTTPSKey are the startup -https-cert and -https-key flags used only for in-memory drift checks.
	HTTPSCert string
	HTTPSKey  string
	// TLSMetadata returns a thread-safe snapshot of the active panel certificate metadata.
	TLSMetadata func() cert.Metadata
	// ConfigPath is the path of the file the daemon owns. The panel shows it
	// as a fact about the device, and it is set by the flags `-config-dir` and
	// `-config-name`: without this field the interface would show the default
	// value regardless of how the daemon is started.
	ConfigPath string
	// ConfirmWindow is how long an apply waits for confirmation before the
	// rollback, set by the `-confirm-window` flag. The panel names it before the
	// apply starts, when there is no transaction to read the deadline from.
	ConfirmWindow time.Duration
}

// HitsReader returns the rule hit count. The interface is declared here, at the
// consumer.
type HitsReader interface {
	Hits(ctx context.Context) (route.Hits, error)
}

// HistoryReader returns the accumulated traffic history. The interface is declared here,
// at the consumer.
type HistoryReader interface {
	Points() []history.Point
	Recent() []history.Point
	Connections() []int
	Device() []history.DevicePoint
	Step() int
	DeviceStep() int
}

// RuleSetsReader returns the catalog of ready rule sets. The interface is declared here, at the
// consumer.
type RuleSetsReader interface {
	Catalog() ruleset.Catalog
}

// CachedRuleSetsReader reports the saved copy of each remote set in the applied config.
type CachedRuleSetsReader interface {
	Read(ctx context.Context) ([]contract.CachedRuleSet, error)
}

// DeviceRegistry returns the LAN devices and changes their own names. The interface
// is declared here, at the consumer.
type DeviceRegistry interface {
	List(ctx context.Context) ([]devices.Device, error)
	Rename(ctx context.Context, mac, name string) error
}

// DataplaneReader reads the dataplane section and the flag that it is applied.
// The interface is declared here, at the consumer.
type DataplaneReader interface {
	Snapshot(ctx context.Context) (dataplane.Snapshot, error)
	Applied(ctx context.Context) (bool, dataplane.AppliedReason, error)
}

// RuntimeObserver reports whether a sing-box process is running on the device.
// The interface is declared here, at the consumer.
type RuntimeObserver func(ctx context.Context) bool

// Server holds the handler dependencies and the assembled middleware chain.
type Server struct {
	applier        Applier
	reader         ConfigReader
	log            *slog.Logger
	version        string
	singboxVersion string
	singboxTags    []string
	liveCoreBuild  func() (string, []string)
	allowedOrigin  string
	spa            http.Handler
	service        Service
	recovery       Recovery
	notices        RecoveryNotices
	restart        Restarter
	events         EventStream
	clash          http.Handler
	explain        Explainer
	hits           HitsReader
	history        HistoryReader
	latency        func(context.Context) (bool, []history.ServerLatency)

	outbounds           OutboundRegistry
	configuredOutbounds func(context.Context) (map[string]struct{}, error)
	runtimeOutbounds    func(context.Context) (map[string]string, error)

	ruleSets       RuleSetsReader
	cachedRuleSets CachedRuleSetsReader
	runtime        RuntimeObserver
	devices        DeviceRegistry
	dataplane      DataplaneReader
	networks       NetworkReader
	plane          PlaneApplier
	logs           LogReader
	diag           Diagnoser
	serviceDiag    ServiceDiagnoser
	diagBundle     DiagBundler
	diagTrace      DiagTracer
	auth           Guard
	mcp            MCP
	lang           locale.Lang
	https          bool
	ca             func() []byte
	access         AccessReader
	updates        UpdatesManager
	coreUpdates    CoreApplier
	requestedAddrs []string
	boundAddrs     []string
	failedAddrs    []string
	httpsCert      string
	httpsKey       string
	tlsMeta        func() cert.Metadata
	configPath     string
	confirmWindow  time.Duration
	instance       string
	handler        http.Handler
}

// NewServer assembles the layer together with the middleware chain. The logger is required:
// the package creates none of its own.
func NewServer(applier Applier, reader ConfigReader, log *slog.Logger, opts Options) *Server {
	s := &Server{
		applier:        applier,
		reader:         reader,
		log:            log,
		version:        opts.Version,
		singboxVersion: opts.SingboxVersion,
		singboxTags:    opts.SingboxTags,
		liveCoreBuild:  opts.LiveCoreBuild,
		allowedOrigin:  opts.AllowedOrigin,
		spa:            opts.SPA,
		service:        opts.Service,
		recovery:       opts.Recovery,
		notices:        opts.Notices,
		restart:        opts.Restart,
		events:         opts.Events,
		clash:          opts.Clash,
		explain:        opts.Explain,
		hits:           opts.Hits,
		history:        opts.History,
		latency:        opts.Latency,

		outbounds:           opts.Outbounds,
		configuredOutbounds: opts.ConfiguredOutbounds,
		runtimeOutbounds:    opts.RuntimeOutbounds,

		ruleSets:       opts.RuleSets,
		cachedRuleSets: opts.CachedRuleSets,
		runtime:        opts.Runtime,
		devices:        opts.Devices,
		dataplane:      opts.Dataplane,
		networks:       opts.Networks,
		plane:          opts.Plane,
		logs:           opts.Logs,
		diag:           opts.Diag,
		serviceDiag:    opts.ServiceDiag,
		diagBundle:     opts.DiagBundle,
		diagTrace:      opts.DiagTrace,
		auth:           opts.Auth,
		mcp:            opts.MCP,
		lang:           opts.Lang,
		https:          opts.HTTPS,
		ca:             opts.CA,
		access:         opts.Access,
		updates:        opts.Updates,
		coreUpdates:    opts.CoreUpdates,
		requestedAddrs: opts.RequestedAddrs,
		boundAddrs:     opts.BoundAddrs,
		failedAddrs:    opts.FailedAddrs,
		httpsCert:      opts.HTTPSCert,
		httpsKey:       opts.HTTPSKey,
		tlsMeta:        opts.TLSMetadata,
		configPath:     opts.ConfigPath,
		confirmWindow:  opts.ConfirmWindow,
		instance:       rand.Text(),
	}
	s.handler = s.routes()

	return s
}

// ServeHTTP passes the request to the chain assembled in NewServer.
func (s *Server) ServeHTTP(w http.ResponseWriter, r *http.Request) {
	s.handler.ServeHTTP(w, r)
}

func (s *Server) routes() http.Handler {
	mux := http.NewServeMux()

	mux.HandleFunc("GET /healthz", s.handleHealth)

	if s.ca != nil {
		mux.HandleFunc("GET "+caPath, s.handleCA)
	}

	mux.HandleFunc("GET /api/status", s.handleStatus)
	mux.HandleFunc("GET /api/access", noStore(s.handleAccess))
	if s.updates != nil {
		mux.HandleFunc("GET /api/updates", noStore(s.handleUpdates))
		mux.HandleFunc("PUT /api/updates/settings", noStore(s.handleUpdatesSettings))
		mux.HandleFunc("POST /api/updates/check", noStore(s.handleUpdatesCheck))
		mux.HandleFunc("POST /api/updates/panel", noStore(s.handleUpdatesPanel))
		mux.HandleFunc("DELETE /api/updates/panel", noStore(s.handleDismissPanelUpdate))
		if s.coreUpdates != nil {
			mux.HandleFunc("POST /api/updates/core", noStore(s.handleUpdatesCoreStart))
			mux.HandleFunc("GET /api/updates/core/{id}", noStore(s.handleUpdatesCoreState))
			mux.HandleFunc("POST /api/updates/core/{id}/confirm", noStore(s.handleUpdatesCoreConfirm))
		}
	}
	if s.notices != nil {
		mux.HandleFunc("DELETE /api/status/recovery", s.handleDismissRecovery)
	}
	mux.HandleFunc("GET /api/config", s.handleConfig)
	mux.HandleFunc("GET /api/config/rule-sets", s.handleConfigLists)
	mux.HandleFunc("GET /api/config/versions", s.handleVersions)
	mux.HandleFunc("GET /api/config/versions/{id}", s.handleVersion)
	mux.HandleFunc("POST /api/config/versions/{id}/restore", s.handleVersionRestore)
	mux.HandleFunc("POST /api/apply", s.handleApply)
	mux.HandleFunc("GET /api/apply/{id}", s.handleApplyState)
	mux.HandleFunc("POST /api/apply/{id}/confirm", s.handleApplyConfirm)

	if s.explain != nil {
		mux.HandleFunc("GET /api/connections/{id}/route", s.handleExplain)
	}

	if s.hits != nil {
		mux.HandleFunc("GET /api/rules/hits", s.handleHits)
	}

	if s.history != nil {
		mux.HandleFunc("GET /api/history", s.handleHistory)
	}
	if s.latency != nil {
		mux.HandleFunc("GET /api/latency", s.handleLatency)
	}

	if s.outbounds != nil {
		mux.HandleFunc("GET /api/outbounds", s.handleOutbounds)
		mux.HandleFunc("PUT /api/outbounds/{tag}", s.handleOutboundEdit)
	}

	if s.ruleSets != nil {
		mux.HandleFunc("GET /api/rule-sets/catalog", s.handleRuleSets)
	}

	if s.cachedRuleSets != nil {
		mux.HandleFunc("GET /api/rule-sets/cached", s.handleCachedRuleSets)
	}

	if s.devices != nil {
		mux.HandleFunc("GET /api/devices", s.handleDevices)
		mux.HandleFunc("PUT /api/devices/{mac}", s.handleDeviceName)
	}

	if s.dataplane != nil {
		mux.HandleFunc("GET /api/dataplane", s.handleDataplane)
	}

	if s.networks != nil {
		mux.HandleFunc("GET /api/dataplane/networks", noStore(s.handleDataplaneNetworks))
	}

	if s.plane != nil {
		mux.HandleFunc("PUT /api/dataplane", noStore(s.handleDataplaneChange))
		mux.HandleFunc("POST /api/dataplane/preview", noStore(s.handleDataplanePreview))
		mux.HandleFunc("GET /api/dataplane/apply/{id}", s.handleDataplaneState)
		mux.HandleFunc("POST /api/dataplane/apply/{id}/confirm", s.handleDataplaneConfirm)
	}

	if s.logs != nil {
		mux.HandleFunc("GET /api/logs", s.handleLogs)
		mux.HandleFunc("GET /api/logs/stream", s.handleLogStream)
		mux.HandleFunc("POST /api/logs/clear", s.handleLogsClear)
	}

	if s.diag != nil {
		mux.HandleFunc("GET /api/diag", s.handleDiag)
	}
	if s.serviceDiag != nil {
		mux.HandleFunc("GET /api/diag/service", s.handleServiceDiag)
		mux.HandleFunc("POST /api/diag/service/probe", s.handleServiceProbe)
	}
	if s.diagBundle != nil {
		mux.HandleFunc("GET /api/diag/bundle", noStore(s.handleDiagBundle))
	}
	if s.diagTrace != nil {
		mux.HandleFunc("GET /api/diag/trace", noStore(s.handleDiagTraceStatus))
		mux.HandleFunc("POST /api/diag/trace", noStore(s.handleDiagTraceStart))
		mux.HandleFunc("POST /api/diag/trace/stop", noStore(s.handleDiagTraceStop))
		mux.HandleFunc("DELETE /api/diag/trace", noStore(s.handleDiagTraceClear))
	}

	if s.auth != nil {
		mux.HandleFunc("GET /api/auth", noStore(s.handleAuth))
		mux.HandleFunc("POST /api/auth/login", noStore(s.handleLogin))
		mux.HandleFunc("POST /api/auth/logout", noStore(s.handleLogout))
		mux.HandleFunc("PUT /api/auth/password", noStore(s.handlePassword))
		mux.HandleFunc("GET /api/auth/sessions", noStore(s.handleSessions))
		mux.HandleFunc("DELETE /api/auth/sessions/{id}", noStore(s.handleEndSession))
	}

	mux.HandleFunc(mcpPath, s.handleMCP)

	if s.mcp != nil {
		mux.HandleFunc("GET /api/mcp", noStore(s.handleMCPState))
		mux.HandleFunc("POST /api/mcp/token", noStore(s.handleMCPToken))
		mux.HandleFunc("DELETE /api/mcp/token", noStore(s.handleMCPDisable))
	}

	if s.service != nil {
		mux.HandleFunc("GET /api/service", s.handleServiceState)
		mux.HandleFunc("POST /api/service/{action}", s.handleServiceAction)
	}

	if s.restart != nil {
		mux.HandleFunc("POST /api/daemon/restart", s.handleDaemonRestart)
	}

	if s.events != nil {
		mux.HandleFunc("GET /api/events", s.handleEvents)
	}

	if s.clash != nil {
		mux.Handle(clashapi.Prefix+"/", s.noUpgrade(s.clash))
	}

	mux.HandleFunc("/api/", s.handleAPINotFound)
	// After a 401 on /mcp some clients look for OAuth metadata here; the panel page with 200
	// would be read as broken metadata instead of a wrong token.
	mux.HandleFunc("/.well-known/", s.handleAPINotFound)
	mux.Handle("/", s.spaHandler())

	return s.middleware(mux)
}

func (s *Server) handleHealth(w http.ResponseWriter, _ *http.Request) {
	writeJSON(s.log, w, http.StatusOK, contract.Health{Status: "ok", Version: s.version})
}

func (s *Server) currentCoreBuild() (string, []string) {
	if s.liveCoreBuild != nil {
		return s.liveCoreBuild()
	}

	return s.singboxVersion, s.singboxTags
}

func (s *Server) core() contract.Core {
	ver, tags := s.currentCoreBuild()
	core := contract.Core{Type: singbox.CoreType, Variant: singbox.Variant(ver), Version: ver}
	if tags != nil {
		core.Build = &contract.CoreBuild{Tags: tags}
	}

	return core
}

func (s *Server) handleStatus(w http.ResponseWriter, r *http.Request) {
	w.Header().Set("Cache-Control", "no-store")
	core := s.core()
	body := contract.Status{
		Version:        s.version,
		Instance:       s.instance,
		Core:           core,
		SingboxVersion: core.Version,
		ConfigPath:     s.configPath,
		Runtime:        s.runtimeSources(),
		// Rounded up: a window shown shorter than it is rushes the owner for nothing.
		ConfirmWindowSeconds: int(math.Ceil(s.confirmWindow.Seconds())),
	}

	body.SingboxBuild = body.Core.Build

	if s.notices != nil {
		notice, err := s.notices.Recovery(r.Context())
		switch {
		case errors.Is(err, context.Canceled), errors.Is(err, context.DeadlineExceeded):
			fail(s.log, w, r, err)

			return
		case err != nil:
			s.log.Warn("subscription recovery notice unavailable", "err", err)
		default:
			body.Recovery = (*contract.Recovery)(notice)
		}
	}

	if tx := s.applier.Current(); tx.ID != "" {
		body.Transaction = transactionOut(tx)
		body.TransactionHref = "/api/apply/" + tx.ID
	}

	if s.plane != nil {
		if tx := s.plane.Current(); tx.ID != "" {
			body.DataplaneTransaction = transactionOut(tx)
			body.DataplaneTransactionHref = "/api/dataplane/apply/" + tx.ID
		}
	}

	if s.coreUpdates != nil {
		if tx := s.coreUpdates.Current(); tx.ID != "" {
			body.CoreTransaction = transactionOut(tx)
			body.CoreTransactionHref = "/api/updates/core/" + tx.ID
		}
	}

	writeJSON(s.log, w, http.StatusOK, body)
}

func (s *Server) handleDismissRecovery(w http.ResponseWriter, r *http.Request) {
	if err := s.notices.DismissRecovery(r.Context()); err != nil {
		fail(s.log, w, r, err)

		return
	}

	w.WriteHeader(http.StatusNoContent)
}

// runtimeSources assembles the source composition by what was passed to the daemon:
// the stream reads the runtime from the Clash API, the proxy returns its handlers as is. There is
// nothing yet to choose the connections source from: the gRPC branch is not implemented.
func (s *Server) runtimeSources() contract.Runtime {
	// An empty slice, not nil: nil goes to JSON as null, and the panel would parse the
	// source list as not an array.
	out := contract.Runtime{Sources: []contract.RuntimeSource{}}

	if s.events != nil || s.clash != nil {
		out.Sources = append(out.Sources, contract.SourceClashAPI)
	}

	if s.events != nil {
		out.Connections = contract.SourceClashAPI
	}

	return out
}

// handleEvents turns a refused stream into a contract error: the panel reads a refusal by
// its code.
func (s *Server) handleEvents(w http.ResponseWriter, r *http.Request) {
	err := s.events.Serve(w, r)
	if err == nil {
		return
	}

	if errors.Is(err, events.ErrTooManySubscribers) {
		w.Header().Set("Retry-After", events.RetryAfter)
	}

	fail(s.log, w, r, err)
}

// handleConfig returns the config with exactly the bytes it lies on disk with:
// the daemon neither parses nor reformats it, otherwise a round trip
// of a handwritten config would lose formatting.
func (s *Server) handleConfig(w http.ResponseWriter, r *http.Request) {
	data, err := s.reader.Read(r.Context())
	if err != nil {
		fail(s.log, w, r, err)

		return
	}

	w.Header().Set("Content-Type", "application/json; charset=utf-8")
	// The config changes outside client requests (apply, rollback, an edit over
	// SSH), so the response is not cached.
	w.Header().Set("Cache-Control", "no-store")
	// The fingerprint of the returned bytes: the panel returns it in the If-Match of the apply,
	// and an edit of the file between the read and Apply is not silently overwritten.
	digest := sha256.Sum256(data)
	w.Header().Set("ETag", `"`+hex.EncodeToString(digest[:])+`"`)
	w.WriteHeader(http.StatusOK)

	if _, err := w.Write(data); err != nil {
		// The status has already gone to the client, there is nowhere to return the error.
		s.log.Error("config not fully written to the response", "err", err)
	}
}

// handleConfigLists returns the own list files from the rule-sets subdirectory together
// with the set fingerprint: the panel returns it in lists_base of the apply, and an edit
// of a file between the read and Apply is not silently overwritten.
func (s *Server) handleConfigLists(w http.ResponseWriter, r *http.Request) {
	files, err := s.reader.ReadLists(r.Context())
	if err != nil {
		fail(s.log, w, r, err)

		return
	}

	out := contract.RuleSetFiles{Files: make(map[string]string, len(files))}
	sums := make(map[string]string, len(files))

	for name, data := range files {
		out.Files[name] = string(data)
		sums[name] = config.Sum(data)
	}

	out.Etag = config.ListsEtag(sums)

	stats, err := s.reader.ListStats(r.Context())
	if err != nil {
		fail(s.log, w, r, err)

		return
	}

	out.Stats = listStatsOut(stats)

	w.Header().Set("Cache-Control", "no-store")
	writeJSON(s.log, w, http.StatusOK, out)
}

func (s *Server) handleVersions(w http.ResponseWriter, r *http.Request) {
	versions, skipped, err := s.reader.History(r.Context())
	if err != nil {
		fail(s.log, w, r, err)

		return
	}

	for _, v := range skipped {
		s.log.Warn("version skipped in the history", "version_id", v.ID, "err", v.Err)
	}

	out := contract.Versions{Versions: each(versions, versionOut)}

	lastRunning, err := s.reader.LastRunningSum(r.Context())
	switch {
	case errors.Is(err, context.Canceled), errors.Is(err, context.DeadlineExceeded):
		fail(s.log, w, r, err)

		return
	case err != nil:
		s.log.Warn("last running config unavailable", "err", err)
	default:
		out.LastRunningSum = lastRunning
	}

	data, err := s.reader.Read(r.Context())
	switch {
	case errors.Is(err, config.ErrNoConfig):
	case err != nil:
		fail(s.log, w, r, err)

		return
	default:
		out.CurrentSum = config.Sum(data)
	}

	sums, err := s.reader.ListSums(r.Context())
	switch {
	case errors.Is(err, context.Canceled), errors.Is(err, context.DeadlineExceeded):
		fail(s.log, w, r, err)

		return
	case err != nil:
		s.log.Warn("current lists unavailable for version comparison", "err", err)
		out.CurrentListsUnavailable = true
	default:
		out.CurrentListsSum = config.ListsEtag(sums)
	}

	writeJSON(s.log, w, http.StatusOK, out)
}

// handleVersion returns a version with the same bytes it was applied with:
// the history stores the document whole, not a parse.
func (s *Server) handleVersion(w http.ResponseWriter, r *http.Request) {
	data, err := s.readVersion(r)
	if err != nil {
		fail(s.log, w, r, err)

		return
	}

	w.Header().Set("Content-Type", "application/json; charset=utf-8")
	w.Header().Set("Cache-Control", "no-store")
	w.WriteHeader(http.StatusOK)

	// gosec tracks the flow from the version number in the URL to the write into the response and counts it as
	// XSS. Only an integer comes from the request: the content is read from the
	// daemon service directory, the response type is JSON, there is no HTML here.
	if _, err := w.Write(data); err != nil { //nolint:gosec // G705: the body is from a daemon file, not from the request
		// The status has already gone to the client, there is nowhere to return the error.
		s.log.Error("version not fully written to the response", "err", err)
	}
}

// handleVersionRestore returns a version by an ordinary apply: there is no separate write
// bypassing the protocol, otherwise a rollback to a broken version would cut off access without
// the binary check, restart and confirmation window.
func (s *Server) handleVersionRestore(w http.ResponseWriter, r *http.Request) {
	data, err := s.readVersion(r)
	if err != nil {
		fail(s.log, w, r, err)

		return
	}

	lists, listsBase, err := s.versionLists(r)
	if err != nil {
		fail(s.log, w, r, err)

		return
	}

	// Restoring a version is a deliberate rollback to its bytes, not an edit
	// over the current file: the config has no base. The lists have the set the
	// deletions were computed from, otherwise a file added before Apply starts
	// survives the restore when the daemon remembers no set after a restart.
	tx, err := s.applier.Start(r.Context(), data, lists, "", listsBase)
	if err != nil {
		fail(s.log, w, r, err)

		return
	}

	writeJSON(s.log, w, http.StatusAccepted, transactionOut(tx))
}

// versionLists builds the list file changes that return them to the version
// snapshot and the fingerprint of the current set they were computed from. A version
// without a snapshot was saved by a daemon that did not take lists: its restore does
// not touch the lists and has no list base.
func (s *Server) versionLists(r *http.Request) (apply.Lists, string, error) {
	id, err := pathVersionID(r)
	if err != nil {
		return apply.Lists{}, "", err
	}

	snapshot, err := s.reader.ReadVersionLists(r.Context(), id)
	if errors.Is(err, config.ErrNoVersionLists) {
		return apply.Lists{}, "", nil
	}
	if err != nil {
		return apply.Lists{}, "", err
	}

	current, err := s.reader.ListSums(r.Context())
	if err != nil {
		return apply.Lists{}, "", err
	}

	return apply.SnapshotLists(snapshot, current), config.ListsEtag(current), nil
}

func (s *Server) readVersion(r *http.Request) ([]byte, error) {
	id, err := pathVersionID(r)
	if err != nil {
		return nil, err
	}

	return s.reader.ReadVersion(r.Context(), id)
}

func pathVersionID(r *http.Request) (int, error) {
	id, err := strconv.Atoi(r.PathValue("id"))
	if err != nil || id <= 0 {
		return 0, config.ErrNoVersion
	}

	return id, nil
}

// handleApply accepts the config and starts the apply. The body is either bare
// config bytes or an envelope with list files under its own Content-Type. The response
// comes after the binary check but before the end of the cycle: the apply is asynchronous and
// lives longer than the request.
func (s *Server) handleApply(w http.ResponseWriter, r *http.Request) {
	cfg, lists, listsBase, err := readApplyBody(w, r)
	if err != nil {
		fail(s.log, w, r, err)

		return
	}

	tx, err := s.applier.Start(r.Context(), cfg, lists, baseSum(r.Header.Get("If-Match")), listsBase)
	if err != nil {
		fail(s.log, w, r, err)

		return
	}

	writeJSON(s.log, w, http.StatusAccepted, transactionOut(tx))
}

func readApplyBody(w http.ResponseWriter, r *http.Request) ([]byte, apply.Lists, string, error) {
	mediaType, _, _ := mime.ParseMediaType(r.Header.Get("Content-Type"))

	if mediaType != applyJSONType {
		cfg, err := io.ReadAll(http.MaxBytesReader(w, r.Body, maxConfigBytes))

		return cfg, apply.Lists{}, "", err
	}

	body, err := io.ReadAll(http.MaxBytesReader(w, r.Body, maxApplyBytes))
	if err != nil {
		return nil, apply.Lists{}, "", err
	}

	var envelope contract.ApplyEnvelope
	if err := json.Unmarshal(body, &envelope); err != nil {
		return nil, apply.Lists{}, "", errors.Join(errBadApplyEnvelope, err)
	}

	lists := apply.Lists{Remove: envelope.RemoveLists}

	if len(envelope.Lists) > 0 {
		lists.Put = make(map[string][]byte, len(envelope.Lists))
		for name, content := range envelope.Lists {
			lists.Put[name] = []byte(content)
		}
	}

	return []byte(envelope.Config), lists, envelope.ListsBase, nil
}

// baseSum extracts the sha256 base from If-Match: the value comes as the same ETag that
// GET /api/config returned. An empty value and "*" mean an apply without
// a check, the same as a request without the header.
func baseSum(header string) string {
	value := strings.TrimSpace(header)
	value = strings.TrimPrefix(value, "W/")
	value = strings.Trim(value, `"`)

	if value == "*" {
		return ""
	}

	return value
}

func (s *Server) handleApplyState(w http.ResponseWriter, r *http.Request) {
	tx := s.applier.Current()
	if tx.ID != r.PathValue("id") {
		fail(s.log, w, r, apply.ErrUnknownTransaction)

		return
	}

	writeJSON(s.log, w, http.StatusOK, transactionOut(tx))
}

func (s *Server) handleApplyConfirm(w http.ResponseWriter, r *http.Request) {
	tx, err := s.applier.Confirm(r.Context(), r.PathValue("id"))
	if err != nil {
		fail(s.log, w, r, err)

		return
	}

	writeJSON(s.log, w, http.StatusOK, transactionOut(tx))
}

// handleExplain explains the route of a connection: the matched rule, its index
// in route.rules and the chain. Each statement carries an origin, and the handler never has
// answers without it.
func (s *Server) handleExplain(w http.ResponseWriter, r *http.Request) {
	explanation, err := s.explain.Explain(r.Context(), r.PathValue("id"))
	if err != nil {
		fail(s.log, w, r, err)

		return
	}

	writeJSON(s.log, w, http.StatusOK, explanation)
}

func (s *Server) handleHits(w http.ResponseWriter, r *http.Request) {
	hits, err := s.hits.Hits(r.Context())
	if err != nil {
		fail(s.log, w, r, err)

		return
	}

	writeJSON(s.log, w, http.StatusOK, hits)
}

func (s *Server) handleRuleSets(w http.ResponseWriter, _ *http.Request) {
	writeJSON(s.log, w, http.StatusOK, s.ruleSets.Catalog())
}

func (s *Server) handleCachedRuleSets(w http.ResponseWriter, r *http.Request) {
	rows, err := s.cachedRuleSets.Read(r.Context())
	if err != nil {
		fail(s.log, w, r, err)

		return
	}

	if rows == nil {
		rows = []contract.CachedRuleSet{}
	}

	writeJSON(s.log, w, http.StatusOK, rows)
}

func (s *Server) handleDevices(w http.ResponseWriter, r *http.Request) {
	list, err := s.devices.List(r.Context())
	if err != nil {
		fail(s.log, w, r, err)

		return
	}

	writeJSON(s.log, w, http.StatusOK, contract.Devices{Devices: each(list, deviceOut)})
}

// handleDeviceName sets the own name and returns the whole list: the device label
// depends on all sources at once, and the panel has nothing to compute it from.
func (s *Server) handleDeviceName(w http.ResponseWriter, r *http.Request) {
	body, err := io.ReadAll(http.MaxBytesReader(w, r.Body, maxDeviceNameBytes))
	if err != nil {
		fail(s.log, w, r, err)

		return
	}

	var req contract.DeviceName
	if err := json.Unmarshal(body, &req); err != nil {
		fail(s.log, w, r, errors.Join(errBadDeviceBody, err))

		return
	}

	if err := s.devices.Rename(r.Context(), r.PathValue("mac"), req.Name); err != nil {
		fail(s.log, w, r, err)

		return
	}

	s.handleDevices(w, r)
}

// handleDataplane returns the model and the section fingerprint in ETag: the model is parsed
// from the same snapshot, otherwise an edit between two UCI reads would give the fingerprint
// of a model other than the one that went to the client.
func (s *Server) handleDataplane(w http.ResponseWriter, r *http.Request) {
	snap, err := s.dataplane.Snapshot(r.Context())
	if err != nil {
		fail(s.log, w, r, err)

		return
	}

	model, err := snap.Model()
	if err != nil {
		fail(s.log, w, r, err)

		return
	}

	applied, reason, err := s.dataplane.Applied(r.Context())
	if err != nil {
		fail(s.log, w, r, err)

		return
	}

	w.Header().Set("ETag", `"`+snap.Sum()+`"`)
	writeJSON(s.log, w, http.StatusOK, contract.Dataplane{
		Model: modelOut(model), Applied: applied, AppliedReason: contract.AppliedReason(reason),
	})
}

// ServiceStream gives the event stream the same service state as the handler: the panel
// must see the same thing regardless of where it came from. A poll failure does not
// interrupt publication: otherwise the stream would freeze on the last successful value,
// and the panel would show a crashed service as running.
func ServiceStream(
	service interface {
		State(ctx context.Context) (singbox.State, error)
	},
	coreBuild func() (string, []string),
	observed func(ctx context.Context) bool,
	lang locale.Lang,
) events.ServiceReader {
	return func(ctx context.Context) (json.RawMessage, error) {
		state, err := service.State(ctx)
		var binary string
		if coreBuild != nil {
			binary, _ = coreBuild()
		}

		return json.Marshal(ServiceState(state, binary, err, observed(ctx), lang))
	}
}

// ServiceState brings the service state to the response form. Exported
// because the same body goes to the event stream: the panel must get one
// format regardless of whether it came from a handler or a stream.
//
// The observed argument says whether a live sing-box process was found on the device. It matters
// when the daemon service is stopped: sing-box may have been started outside it,
// and without this flag the panel would show "stopped" while traffic flows.
func ServiceState(state singbox.State, binary string, err error, observed bool, lang locale.Lang) any {
	body := contract.Service{Status: "stopped", Binary: binary}

	if err != nil {
		body.LastError = locale.T(lang, "service state not read")
		body.LastErrorCode = contract.ServiceStateUnread

		return body
	}

	switch {
	case state.Running:
		body.Status = "running"
		body.Uptime = int(state.Uptime.Seconds())
		body.Managed = true
	case observed:
		// The process exists but was started not by the daemon service: procd does not
		// know its age, and the panel shows the age as a dash.
		body.Status = "running"
	case state.Failed:
		body.Status = "failed"
		body.LastError = redaction.URLs(state.LastError)
	}

	return body
}

// observeRuntime answers the question "is a sing-box process alive at all". Without
// an observer the answer is negative: the same as before it appeared.
func (s *Server) observeRuntime(ctx context.Context) bool {
	return s.runtime != nil && s.runtime(ctx)
}

// handleHistory returns the traffic history: points go in sequence with the response step.
func (s *Server) handleHistory(w http.ResponseWriter, _ *http.Request) {
	writeJSON(s.log, w, http.StatusOK, contract.History{
		StepSeconds:       s.history.Step(),
		Points:            each(s.history.Points(), pointOut),
		DeviceStepSeconds: s.history.DeviceStep(),
		Device:            each(s.history.Device(), devicePointOut),
		Recent:            each(s.history.Recent(), pointOut),
		Connections:       s.history.Connections(),
	})
}

// handleServiceState returns the service state. A poll error is not a panel
// failure: the screen must open with an unavailable service too.
func (s *Server) handleServiceState(w http.ResponseWriter, r *http.Request) {
	state, err := s.service.State(r.Context())
	if err != nil {
		s.log.Warn("service state not read", "err", err)
	}

	ver, _ := s.currentCoreBuild()
	writeJSON(s.log, w, http.StatusOK, ServiceState(state, ver, err, s.observeRuntime(r.Context()), s.lang))
}

// handleServiceAction performs the action and returns the new state: the panel must not
// guess by the response code.
func (s *Server) handleServiceAction(w http.ResponseWriter, r *http.Request) {
	var run func(context.Context) error

	switch r.PathValue("action") {
	case "start":
		run = s.watched(s.service.Start)
	case "stop":
		run = s.service.Stop
	case "restart":
		run = s.watched(s.service.Restart)
	default:
		fail(s.log, w, r, errNotFound)

		return
	}

	if err := run(r.Context()); err != nil {
		fail(s.log, w, r, err)

		return
	}

	s.handleServiceState(w, r)
}

// watched runs start under the recovery: a core that crashes on its cache file right after a
// start from the panel is repaired before the panel reads the state.
func (s *Server) watched(start func(context.Context) error) func(context.Context) error {
	if s.recovery == nil {
		return start
	}

	return func(ctx context.Context) error { return s.recovery.Watch(ctx, start) }
}

// handleDaemonRestart launches the restart of the daemon's own service and answers 202 before
// the service stops this process: the panel waits for a new instance in `GET /api/status`.
func (s *Server) handleDaemonRestart(w http.ResponseWriter, r *http.Request) {
	if err := s.restart.Restart(r.Context()); err != nil {
		fail(s.log, w, r, err)

		return
	}

	s.log.Info("daemon restart requested")
	w.WriteHeader(http.StatusAccepted)
}

// noUpgrade closes the upgrade to WebSocket on the proxy branch.
//
// The runtime goes to the panel as a single `GET /api/events` stream, and there must be no second
// path to the same data: the proxy stays for request-response
// handlers. The refusal is explicit, because a silently removed header would turn
// the upgrade into another response of the same address.
func (s *Server) noUpgrade(next http.Handler) http.Handler {
	return http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		if r.Header.Get("Upgrade") != "" {
			fail(s.log, w, r, errUpgradeUnsupported)

			return
		}

		next.ServeHTTP(w, r)
	})
}

// handleAPINotFound closes everything unknown under /api/ with a JSON error: returning
// index.html here would return HTML to the frontend instead of a parseable response.
func (s *Server) handleAPINotFound(w http.ResponseWriter, r *http.Request) {
	fail(s.log, w, r, errNotFound)
}

// spaHandler serves the embedded interface, and without it an explanation. The daemon
// must come up and serve the API even when the frontend did not get into the binary.
func (s *Server) spaHandler() http.Handler {
	if s.spa != nil {
		return s.spa
	}

	return http.HandlerFunc(func(w http.ResponseWriter, _ *http.Request) {
		w.Header().Set("Content-Type", "text/plain; charset=utf-8")
		w.WriteHeader(http.StatusServiceUnavailable)
		_, _ = w.Write([]byte("interface not built: build the daemon with `make daemon`\n"))
	})
}
