package contract

// DiagnosticSectionStatus reports whether a diagnostic bundle section was collected.
type DiagnosticSectionStatus string

// Diagnostic bundle section statuses.
const (
	DiagnosticSectionOK          DiagnosticSectionStatus = "ok"
	DiagnosticSectionSkipped     DiagnosticSectionStatus = "skipped"
	DiagnosticSectionUnavailable DiagnosticSectionStatus = "unavailable"
)

// DiagnosticTraceState describes the lifecycle of the bounded in-memory reproduction trace.
type DiagnosticTraceState string

// Bounded reproduction trace lifecycle states.
const (
	DiagnosticTraceIdle      DiagnosticTraceState = "idle"
	DiagnosticTraceRecording DiagnosticTraceState = "recording"
	DiagnosticTraceCaptured  DiagnosticTraceState = "captured"
)

// DiagnosticCoreStreamStatus reports whether verbose core logs were streamed during the trace.
type DiagnosticCoreStreamStatus string

// Core log stream availability states during a reproduction trace.
const (
	DiagnosticCoreStreamActive      DiagnosticCoreStreamStatus = "active"
	DiagnosticCoreStreamStopped     DiagnosticCoreStreamStatus = "stopped"
	DiagnosticCoreStreamDisabled    DiagnosticCoreStreamStatus = "core_log_disabled"
	DiagnosticCoreStreamUnavailable DiagnosticCoreStreamStatus = "runtime_unavailable"
)

// DiagnosticTraceStart is the request body of `POST /api/diag/trace`.
type DiagnosticTraceStart struct {
	// DurationSeconds bounds trace capture between 15 and 300 seconds; 0 uses the 60-second default.
	DurationSeconds int `json:"duration_seconds,omitempty"`
}

// DiagnosticTraceStatus is the response of `GET /api/diag/trace`, `POST /api/diag/trace`, and
// `POST /api/diag/trace/stop`.
type DiagnosticTraceStatus struct {
	State            DiagnosticTraceState       `json:"state"`
	DurationSeconds  int                        `json:"duration_seconds,omitempty"`
	ElapsedSeconds   int                        `json:"elapsed_seconds,omitempty"`
	RemainingSeconds int                        `json:"remaining_seconds,omitempty"`
	StartedAt        string                     `json:"started_at,omitempty"`
	StoppedAt        string                     `json:"stopped_at,omitempty"`
	EntryCount       int                        `json:"entry_count"`
	ByteSize         int                        `json:"byte_size"`
	MaxEntries       int                        `json:"max_entries"`
	MaxBytes         int                        `json:"max_bytes"`
	Truncated        bool                       `json:"truncated"`
	DroppedEntries   int                        `json:"dropped_entries"`
	CoreStream       DiagnosticCoreStreamStatus `json:"core_stream,omitempty"`
	CoreStreamDetail string                     `json:"core_stream_detail,omitempty"`
}

// DiagnosticTraceEntry is one URL-redacted line captured during a reproduction trace.
type DiagnosticTraceEntry struct {
	Time    string `json:"time"`
	Source  string `json:"source"`
	Level   string `json:"level"`
	Message string `json:"message"`
}

// DiagnosticPrivacy lists what the bundle masks or omits alongside retained identifiers.
type DiagnosticPrivacy struct {
	MaskedOrOmitted     []string `json:"masked_or_omitted"`
	RetainedIdentifiers []string `json:"retained_identifiers"`
}

// DiagnosticLoadedRevision summarizes whether the running core matches the applied config snapshot.
type DiagnosticLoadedRevision struct {
	Proven bool   `json:"proven"`
	Match  bool   `json:"match"`
	SHA256 string `json:"sha256,omitempty"`
	Reason string `json:"reason,omitempty"`
}

// DiagnosticProxyGroup is a bounded Clash API proxy group selection summary.
type DiagnosticProxyGroup struct {
	Tag   string `json:"tag"`
	Type  string `json:"type"`
	Now   string `json:"now,omitempty"`
	Count int    `json:"count"`
}

// DiagnosticSystemData holds versions, service status, revision proof, and proxy group selections.
type DiagnosticSystemData struct {
	DaemonVersion  string                    `json:"daemon_version"`
	Core           Core                      `json:"core"`
	Runtime        Runtime                   `json:"runtime"`
	Service        *Service                  `json:"service,omitempty"`
	LoadedRevision *DiagnosticLoadedRevision `json:"loaded_revision,omitempty"`
	ProxyGroups    []DiagnosticProxyGroup    `json:"proxy_groups,omitempty"`
}

// DiagnosticSystemSection is the system and versions section of a diagnostic bundle.
type DiagnosticSystemSection struct {
	Status DiagnosticSectionStatus `json:"status"`
	Reason string                  `json:"reason,omitempty"`
	Detail string                  `json:"detail,omitempty"`
	Data   *DiagnosticSystemData   `json:"data,omitempty"`
}

// DiagnosticSettingsData summarizes non-secret daemon flags and the interception model.
type DiagnosticSettingsData struct {
	AuthEnabled            bool          `json:"auth_enabled"`
	MCPEnabled             bool          `json:"mcp_enabled"`
	HTTPSEnabled           bool          `json:"https_enabled"`
	CustomHTTPSCert        bool          `json:"custom_https_cert"`
	Lang                   string        `json:"lang"`
	LogLevel               string        `json:"log_level"`
	ConfirmWindowSeconds   int           `json:"confirm_window_seconds"`
	Dataplane              *Model        `json:"dataplane,omitempty"`
	DataplaneApplied       *bool         `json:"dataplane_applied,omitempty"`
	DataplaneAppliedReason AppliedReason `json:"dataplane_applied_reason,omitempty"`
	DataplaneError         string        `json:"dataplane_error,omitempty"`
}

// DiagnosticSettingsSection is the non-secret settings and interception section of a bundle.
type DiagnosticSettingsSection struct {
	Status DiagnosticSectionStatus `json:"status"`
	Reason string                  `json:"reason,omitempty"`
	Detail string                  `json:"detail,omitempty"`
	Data   *DiagnosticSettingsData `json:"data,omitempty"`
}

// DiagnosticCheck is one side-effect-free interception check row inside a diagnostic bundle.
type DiagnosticCheck struct {
	Name    string   `json:"name"`
	Status  string   `json:"status"`
	Reason  string   `json:"reason,omitempty"`
	Detail  string   `json:"detail,omitempty"`
	Missing []string `json:"missing,omitempty"`
	DelayMS int      `json:"delay_ms,omitempty"`
}

// DiagnosticChecksSection holds side-effect-free interception checks.
type DiagnosticChecksSection struct {
	Status DiagnosticSectionStatus `json:"status"`
	Reason string                  `json:"reason,omitempty"`
	Detail string                  `json:"detail,omitempty"`
	Checks []DiagnosticCheck       `json:"checks,omitempty"`
}

// DiagnosticRoutingSetup reports the init-script dataplane check verdict.
type DiagnosticRoutingSetup struct {
	Status string `json:"status"`
	Detail string `json:"detail,omitempty"`
}

// DiagnosticNetworkData holds network inventory, policy routing, and scoped metabox firewall state.
type DiagnosticNetworkData struct {
	Networks             []Network               `json:"networks,omitempty"`
	NetworksError        string                  `json:"networks_error,omitempty"`
	NFTChains            []string                `json:"nft_chains,omitempty"`
	NFTChainsReason      AppliedReason           `json:"nft_chains_reason,omitempty"`
	RoutingSetup         *DiagnosticRoutingSetup `json:"routing_setup,omitempty"`
	IPRules              string                  `json:"ip_rules,omitempty"`
	IPRulesTruncated     bool                    `json:"ip_rules_truncated,omitempty"`
	IPv4Routes           string                  `json:"ipv4_routes,omitempty"`
	IPv4RoutesTruncated  bool                    `json:"ipv4_routes_truncated,omitempty"`
	TableRoutes          string                  `json:"table_routes,omitempty"`
	TableRoutesTruncated bool                    `json:"table_routes_truncated,omitempty"`
	NFTMetabox           string                  `json:"nft_metabox,omitempty"`
	NFTMetaboxTruncated  bool                    `json:"nft_metabox_truncated,omitempty"`
}

// DiagnosticNetworkSection is the routes, inventory, and firewall section of a diagnostic bundle.
type DiagnosticNetworkSection struct {
	Status DiagnosticSectionStatus `json:"status"`
	Reason string                  `json:"reason,omitempty"`
	Detail string                  `json:"detail,omitempty"`
	Data   *DiagnosticNetworkData  `json:"data,omitempty"`
}

// DiagnosticLocalRuleSet summarizes a custom local rule-set file without including its body.
type DiagnosticLocalRuleSet struct {
	Name   string `json:"name"`
	Size   int64  `json:"size"`
	SHA256 string `json:"sha256,omitempty"`
}

// DiagnosticConfigData holds the masked applied configuration and rule-set metadata.
type DiagnosticConfigData struct {
	Sum            string                   `json:"sum,omitempty"`
	LastRunningSum string                   `json:"last_running_sum,omitempty"`
	MaskedJSON     string                   `json:"masked_json"`
	RuleNames      map[string]string        `json:"rule_names,omitempty"`
	LocalRuleSets  []DiagnosticLocalRuleSet `json:"local_rule_sets,omitempty"`
	CachedRuleSets []CachedRuleSet          `json:"cached_rule_sets,omitempty"`
}

// DiagnosticConfigSection is the masked configuration section of a diagnostic bundle.
type DiagnosticConfigSection struct {
	Status DiagnosticSectionStatus `json:"status"`
	Reason string                  `json:"reason,omitempty"`
	Detail string                  `json:"detail,omitempty"`
	Data   *DiagnosticConfigData   `json:"data,omitempty"`
}

// DiagnosticLogsData holds a bounded, URL-redacted core log tail.
type DiagnosticLogsData struct {
	Source  Source  `json:"source"`
	Since   string  `json:"since,omitempty"`
	Entries []Entry `json:"entries"`
}

// DiagnosticLogsSection is the bounded log tail section of a diagnostic bundle.
type DiagnosticLogsSection struct {
	Status DiagnosticSectionStatus `json:"status"`
	Reason string                  `json:"reason,omitempty"`
	Detail string                  `json:"detail,omitempty"`
	Data   *DiagnosticLogsData     `json:"data,omitempty"`
}

// DiagnosticTraceSection is the optional bounded reproduction trace section of a bundle.
type DiagnosticTraceSection struct {
	Status  DiagnosticSectionStatus `json:"status"`
	Reason  string                  `json:"reason,omitempty"`
	Detail  string                  `json:"detail,omitempty"`
	Meta    *DiagnosticTraceStatus  `json:"meta,omitempty"`
	Entries []DiagnosticTraceEntry  `json:"entries,omitempty"`
}

// DiagnosticBundle is the response of `GET /api/diag/bundle` and the exact JSON payload saved locally.
type DiagnosticBundle struct {
	Kind                string                    `json:"kind"`
	BundleVersion       int                       `json:"bundle_version"`
	Restorable          bool                      `json:"restorable"`
	GeneratedAt         string                    `json:"generated_at"`
	DaemonUptimeSeconds int64                     `json:"daemon_uptime_seconds"`
	Privacy             DiagnosticPrivacy         `json:"privacy"`
	System              DiagnosticSystemSection   `json:"system"`
	Settings            DiagnosticSettingsSection `json:"settings"`
	Diagnostics         DiagnosticChecksSection   `json:"diagnostics"`
	Network             DiagnosticNetworkSection  `json:"network"`
	Config              DiagnosticConfigSection   `json:"config"`
	Logs                DiagnosticLogsSection     `json:"logs"`
	Trace               *DiagnosticTraceSection   `json:"trace,omitempty"`
}
