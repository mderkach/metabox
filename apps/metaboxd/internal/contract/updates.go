package contract

// UpdateRouteMode selects how daemon-originated internet requests leave the router.
type UpdateRouteMode string

const (
	// UpdateRouteDirect sends requests directly, marked with self_mark on Linux to bypass interception.
	UpdateRouteDirect UpdateRouteMode = "direct"
	// UpdateRouteOutbound tunnels requests through a configured outbound of the applied core config.
	UpdateRouteOutbound UpdateRouteMode = "outbound"
)

// UpdateRoute configures the shared path for release checks, package downloads and rule set catalog refreshes.
type UpdateRoute struct {
	Mode UpdateRouteMode `json:"mode"`
	// Outbound is the configured outbound or group tag when Mode is "outbound".
	Outbound string `json:"outbound,omitempty"`
}

// UpdateChannel is the release stream the router follows.
type UpdateChannel string

const (
	// UpdateChannelStable carries releases without a pre-release suffix.
	UpdateChannelStable UpdateChannel = "stable"
	// UpdateChannelTesting carries every published release including pre-releases.
	UpdateChannelTesting UpdateChannel = "testing"
)

// UpdateSource identifies where the latest release metadata was read from.
type UpdateSource string

const (
	// UpdateSourceFeed means the signed packages.adb index of the subscribed apk channel.
	UpdateSourceFeed UpdateSource = "feed"
	// UpdateSourceGitHub means GitHub Releases of mderkach/metabox.
	UpdateSourceGitHub UpdateSource = "github"
)

// UpdateErrorCode classifies why the most recent release check failed.
type UpdateErrorCode string

const (
	// UpdateErrConfigMissing means outbound routing was selected without an applied core config on disk.
	UpdateErrConfigMissing UpdateErrorCode = "config_missing"
	// UpdateErrOutboundMissing means the selected outbound tag is absent from the applied core config.
	UpdateErrOutboundMissing UpdateErrorCode = "outbound_missing"
	// UpdateErrRouteFailed means dialing through the selected route failed.
	UpdateErrRouteFailed UpdateErrorCode = "route_failed"
	// UpdateErrSourcesUnavailable means neither the apk feed nor GitHub Releases returned valid release metadata.
	UpdateErrSourcesUnavailable UpdateErrorCode = "sources_unavailable"
)

// MetaboxRelease is the latest panel package found in the active channel.
type MetaboxRelease struct {
	// Latest is the newest metaboxd version in SemVer notation.
	Latest string `json:"latest"`
	// Source is where Latest was read from.
	Source UpdateSource `json:"source"`
	// Notes is the Markdown release changelog when available.
	Notes string `json:"notes,omitempty"`
}

// CoreRelease is the core version pinned by the latest metabox release.
type CoreRelease struct {
	// Latest is the pinned core version.
	Latest string `json:"latest"`
	// SHA256 maps each OpenWrt apk architecture to its lowercase hex package digest.
	SHA256 map[string]string `json:"sha256,omitempty"`
}

// Updates is the response of `GET /api/updates`, `PUT /api/updates/settings` and `POST /api/updates/check`.
type Updates struct {
	// Enabled means the daemon checks for new releases once a day in the background.
	Enabled bool `json:"enabled"`
	// Route is the shared path for update checks, package downloads and rule set catalog refreshes.
	Route UpdateRoute `json:"route"`
	// Channel is the release channel discovered from metabox.list or the running version.
	Channel UpdateChannel `json:"channel"`
	// FeedConfigured means /etc/apk/repositories.d/metabox.list defines a subscribed feed URL.
	FeedConfigured bool `json:"feed_configured"`
	// PackageManagerAvailable means the apk executable is present on the host for package verification and installation.
	PackageManagerAvailable bool `json:"package_manager_available"`
	// InstalledMetabox is the running metaboxd version.
	InstalledMetabox string `json:"installed_metabox"`
	// InstalledCore is the core binary version on disk; empty when unreadable.
	InstalledCore string `json:"installed_core,omitempty"`
	// PinnedCore is the core version pinned by the running metaboxd build; empty when not embedded.
	PinnedCore string `json:"pinned_core,omitempty"`
	// CheckedAt is the Unix timestamp in seconds of the last successful release check.
	CheckedAt *int64 `json:"checked_at,omitempty"`
	// Metabox is the latest panel release from the last successful check.
	Metabox *MetaboxRelease `json:"metabox,omitempty"`
	// Core is the latest pinned core release from the last successful check.
	Core *CoreRelease `json:"core,omitempty"`
	// SelfUpdate is the active or last metaboxd self-update outcome recorded in update.json.
	SelfUpdate *PanelUpdate `json:"self_update,omitempty"`
	// CoreTransaction is the last core package update transaction in this daemon lifetime.
	CoreTransaction *Transaction `json:"core_transaction,omitempty"`
	// CoreTransactionHref is the address of CoreTransaction.
	CoreTransactionHref string `json:"core_transaction_href,omitempty"`
	// LastErrorAt is the Unix timestamp in seconds of the failed check when LastErrorCode is set.
	LastErrorAt *int64 `json:"last_error_at,omitempty"`
	// LastErrorCode classifies the failure of the most recent check attempt; cleared on the next successful check.
	LastErrorCode UpdateErrorCode `json:"last_error_code,omitempty"`
	// LastError is the fallback failure detail in the operator's language; cleared on the next successful check.
	LastError string `json:"last_error,omitempty"`
}

// UpdatesSettings is the body of `PUT /api/updates/settings`.
type UpdatesSettings struct {
	// Enabled turns on the daily background release check.
	Enabled bool `json:"enabled"`
	// Route chooses how daemon internet requests reach upstream servers.
	Route UpdateRoute `json:"route"`
}

// PanelUpdatePhase is the lifecycle stage of a detached metaboxd self-update.
type PanelUpdatePhase string

const (
	// PanelUpdateApplying means the detached procd helper is installing or verifying the new daemon.
	PanelUpdateApplying PanelUpdatePhase = "applying"
	// PanelUpdateConfirmed means the new daemon answered /healthz with the target version.
	PanelUpdateConfirmed PanelUpdatePhase = "confirmed"
	// PanelUpdateRolledBack means the new daemon failed and previous.apk was restored.
	PanelUpdateRolledBack PanelUpdatePhase = "rolled_back"
	// PanelUpdateRollbackFailed means both the new daemon and restoring previous.apk failed.
	PanelUpdateRollbackFailed PanelUpdatePhase = "rollback_failed"
)

// PanelUpdate is the persisted outcome of a metaboxd self-update and the response of `POST /api/updates/panel`.
type PanelUpdate struct {
	Phase           PanelUpdatePhase `json:"phase"`
	TargetVersion   string           `json:"target_version"`
	PreviousVersion string           `json:"previous_version,omitempty"`
	StartedAt       int64            `json:"started_at"`
	FinishedAt      *int64           `json:"finished_at,omitempty"`
	Reason          string           `json:"reason,omitempty"`
}

// PanelUpdateRequest is the optional JSON body of `POST /api/updates/panel` for online installation.
type PanelUpdateRequest struct {
	// TargetVersion pins the expected metaboxd SemVer to install; when omitted, the daemon uses the cached checked release.
	TargetVersion string `json:"target_version,omitempty"`
	// AllowWithoutRollback explicitly permits installing when previous.apk cannot be staged in /tmp.
	AllowWithoutRollback bool `json:"allow_without_rollback,omitempty"`
}

// SpaceResource names the router memory or filesystem budget that failed preflight.
type SpaceResource string

const (
	// SpaceResourceMemory is available system RAM (MemAvailable in /proc/meminfo).
	SpaceResourceMemory SpaceResource = "memory"
	// SpaceResourceTmp is free capacity on /tmp (tmpfs).
	SpaceResourceTmp SpaceResource = "tmp"
	// SpaceResourceStorage is free capacity on the target binary filesystem (/usr/bin).
	SpaceResourceStorage SpaceResource = "storage"
)

// InsufficientSpaceDetails are the typed capacity numbers of an `insufficient_space` failure.
type InsufficientSpaceDetails struct {
	Resource       SpaceResource `json:"resource"`
	NeededBytes    int64         `json:"needed_bytes"`
	AvailableBytes int64         `json:"available_bytes"`
}

// CoreDependencyDetails reports the unsatisfied core requirement of a `core_dependency_unsatisfied` failure.
type CoreDependencyDetails struct {
	RequiredVersion  string `json:"required_version"`
	InstalledVersion string `json:"installed_version,omitempty"`
}
