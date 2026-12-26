package diag

import (
	"context"
	"encoding/json"
	"errors"
	"fmt"
	"io"
	"net/http"
	"os"
	"slices"
	"strconv"
	"strings"
	"time"

	"metabox/internal/clashapi"
	"metabox/internal/config"
	"metabox/internal/contract"
	"metabox/internal/dataplane"
	"metabox/internal/locale"
	"metabox/internal/logs"
	"metabox/internal/redaction"
	"metabox/internal/singbox"
)

const (
	bundleVersion          = 1
	bundleCollectorTimeout = 5 * time.Second
	bundleRouteOutputLimit = 32 * 1024
	bundleNFTOutputLimit   = 64 * 1024
	bundleDefaultLogLines  = 200
	bundleMaxLogLines      = 1000
)

// BundleRequest selects optional parameters for assembling a diagnostic bundle.
type BundleRequest struct {
	Lines        int
	Level        logs.Level
	Proxy        string
	IncludeTrace bool
}

// BundleService provides read-only routing service state, dataplane check, and revision proof.
type BundleService interface {
	State(ctx context.Context) (singbox.State, error)
	ReadDataplaneCheck(ctx context.Context) (singbox.DataplaneCheck, error)
	LoadedRevision(ctx context.Context) (singbox.RevisionIdentity, error)
}

// BundleConfig provides read-only access to the applied configuration and local rule-set metadata.
type BundleConfig interface {
	Read(ctx context.Context) ([]byte, error)
	LastRunningSum(ctx context.Context) (string, error)
	ListStats(ctx context.Context) (map[string]config.ListStat, error)
	ListSums(ctx context.Context) (map[string]string, error)
}

// BundlePlane provides read-only dataplane model, chains, and network inventory.
type BundlePlane interface {
	Model(ctx context.Context) (dataplane.Model, error)
	Applied(ctx context.Context) (bool, dataplane.AppliedReason, error)
	Chains(ctx context.Context) ([]string, dataplane.AppliedReason, error)
	Networks(ctx context.Context) ([]dataplane.Network, error)
}

// BundleObserver runs side-effect-free interception checks without triggering active latency probes.
type BundleObserver interface {
	Observe(ctx context.Context, proxy string) (Report, error)
}

// BundleLogReader returns a bounded tail of the core log.
type BundleLogReader interface {
	Tail(ctx context.Context, lines int, level logs.Level) (logs.Snapshot, error)
}

// BundleSettings carries non-secret daemon configuration flags for the bundle settings summary.
type BundleSettings struct {
	AuthEnabled          func() bool
	MCPEnabled           func() bool
	HTTPSEnabled         bool
	CustomHTTPSCert      bool
	Lang                 locale.Lang
	LogLevel             string
	ConfirmWindowSeconds int
}

// BundlerOptions wires read-only dependencies into Bundler.
type BundlerOptions struct {
	DaemonVersion  string
	Core           contract.Core
	LiveCoreBuild  func() (string, []string)
	Runtime        contract.Runtime
	StartedAt      time.Time
	Now            func() time.Time
	Timeout        time.Duration
	Settings       BundleSettings
	Service        BundleService
	Alive          func(context.Context) bool
	Config         BundleConfig
	CachedRuleSets func(context.Context) ([]contract.CachedRuleSet, error)
	IsSecretKey    func(string) bool
	Plane          BundlePlane
	Observer       BundleObserver
	Logs           BundleLogReader
	Tracer         *Tracer
	Exec           func(ctx context.Context, name string, args ...string) ([]byte, error)
	IPBinary       string
	NFTBinary      string
	HTTPClient     *http.Client
}

// Bundler assembles a read-only, secret-redacted diagnostic bundle without modifying device state.
type Bundler struct {
	opts BundlerOptions
}

// NewBundler creates a read-only diagnostic bundle assembler.
func NewBundler(opts BundlerOptions) *Bundler {
	if opts.Now == nil {
		opts.Now = time.Now
	}
	if opts.StartedAt.IsZero() {
		opts.StartedAt = opts.Now()
	}
	if opts.Timeout <= 0 {
		opts.Timeout = bundleCollectorTimeout
	}
	if opts.HTTPClient == nil {
		opts.HTTPClient = &http.Client{Timeout: opts.Timeout}
	}

	return &Bundler{opts: opts}
}

// Assemble collects all diagnostic sections with per-collector timeouts and degraded-section fallbacks.
func (b *Bundler) Assemble(ctx context.Context, req BundleRequest) contract.DiagnosticBundle {
	now := b.opts.Now().UTC()
	uptime := max(int64(now.Sub(b.opts.StartedAt.UTC()).Seconds()), 0)

	rawConfig, cfgErr := b.readConfig(ctx)
	var cfgSum string
	if cfgErr == nil {
		cfgSum = config.Sum(rawConfig)
	}

	model, modelErr := b.readModel(ctx)

	bundle := contract.DiagnosticBundle{
		Kind:                clashapi.DiagnosticBundleKind,
		BundleVersion:       bundleVersion,
		Restorable:          false,
		GeneratedAt:         now.Format(time.RFC3339),
		DaemonUptimeSeconds: uptime,
		Privacy: contract.DiagnosticPrivacy{
			MaskedOrOmitted: []string{
				"catalogued_config_secrets",
				"url_paths_queries_credentials",
				"non_rule_name_json_comments",
				"panel_passwords_and_sessions",
				"mcp_tokens",
				"tls_private_keys_and_paths",
				"custom_rule_set_bodies",
			},
			RetainedIdentifiers: []string{
				"proxy_server_hosts_and_ports",
				"tls_sni_and_public_keys",
				"subscription_and_rule_set_hosts",
				"lan_interfaces_and_subnets",
				"device_ipv4_and_mac_acls",
				"outbound_tags_and_rule_conditions",
				"routing_and_metabox_firewall_counters",
				"plain_text_hosts_and_ips_in_logs",
			},
		},
		System:      b.collectSystem(ctx, rawConfig, cfgErr, cfgSum),
		Settings:    b.collectSettings(ctx, model, modelErr),
		Diagnostics: b.collectChecks(ctx, req.Proxy),
		Network:     b.collectNetwork(ctx, model, modelErr),
		Config:      b.collectConfig(ctx, rawConfig, cfgErr, cfgSum),
		Logs:        b.collectLogs(ctx, req.Lines, req.Level),
	}

	if req.IncludeTrace {
		bundle.Trace = b.collectTrace()
	}

	return bundle
}

func (b *Bundler) withTimeout(ctx context.Context) (context.Context, context.CancelFunc) {
	return context.WithTimeout(ctx, b.opts.Timeout)
}

func (b *Bundler) readConfig(ctx context.Context) ([]byte, error) {
	if b.opts.Config == nil {
		return nil, config.ErrNoConfig
	}

	cctx, cancel := b.withTimeout(ctx)
	defer cancel()

	return b.opts.Config.Read(cctx)
}

func (b *Bundler) readModel(ctx context.Context) (dataplane.Model, error) {
	if b.opts.Plane == nil {
		return dataplane.Model{}, dataplane.ErrUnavailable
	}

	cctx, cancel := b.withTimeout(ctx)
	defer cancel()

	return b.opts.Plane.Model(cctx)
}

func (b *Bundler) currentCore() contract.Core {
	if b.opts.LiveCoreBuild == nil {
		return b.opts.Core
	}

	ver, tags := b.opts.LiveCoreBuild()
	coreType := b.opts.Core.Type
	if coreType == "" {
		coreType = singbox.CoreType
	}
	core := contract.Core{
		Type:    coreType,
		Variant: singbox.Variant(ver),
		Version: ver,
	}
	if tags != nil {
		core.Build = &contract.CoreBuild{Tags: tags}
	}

	return core
}

func (b *Bundler) collectSystem(ctx context.Context, rawConfig []byte, cfgErr error, cfgSum string) contract.DiagnosticSystemSection {
	core := b.currentCore()
	data := &contract.DiagnosticSystemData{
		DaemonVersion: b.opts.DaemonVersion,
		Core:          core,
		Runtime:       b.opts.Runtime,
	}

	if b.opts.Service != nil {
		cctx, cancel := b.withTimeout(ctx)
		st, err := b.opts.Service.State(cctx)
		cancel()

		if err == nil {
			alive := b.opts.Alive != nil && b.opts.Alive(ctx)
			svc := mapServiceState(st, core.Version, alive)
			data.Service = &svc
		}

		rctx, rcancel := b.withTimeout(ctx)
		rev, revErr := b.opts.Service.LoadedRevision(rctx)
		rcancel()
		if revErr == nil {
			data.LoadedRevision = &contract.DiagnosticLoadedRevision{
				Proven: true,
				Match:  cfgErr == nil && rev.SHA256 == cfgSum,
				SHA256: rev.SHA256,
			}
		} else {
			data.LoadedRevision = &contract.DiagnosticLoadedRevision{
				Proven: false,
				Match:  false,
				Reason: "revision_unverified",
			}
		}
	}

	if cfgErr == nil {
		if groups, err := b.collectProxyGroups(ctx, rawConfig); err == nil && len(groups) > 0 {
			data.ProxyGroups = groups
		}
	}

	return contract.DiagnosticSystemSection{
		Status: contract.DiagnosticSectionOK,
		Data:   data,
	}
}

func mapServiceState(st singbox.State, coreVersion string, alive bool) contract.Service {
	status := "stopped"
	managed := true
	switch {
	case st.Running:
		status = "running"
	case st.Failed:
		status = "failed"
	case alive:
		status = "running"
		managed = false
	}

	return contract.Service{
		Status:    status,
		Uptime:    int(st.Uptime / time.Second),
		Binary:    coreVersion,
		Managed:   managed,
		LastError: redaction.URLs(st.LastError),
	}
}

func (b *Bundler) collectProxyGroups(ctx context.Context, rawConfig []byte) ([]contract.DiagnosticProxyGroup, error) {
	settings, err := clashapi.Read(rawConfig)
	if err != nil || settings.Address == "" {
		return nil, errors.New("controller unavailable")
	}

	baseURL, err := settings.BaseURL()
	if err != nil {
		return nil, err
	}

	cctx, cancel := b.withTimeout(ctx)
	defer cancel()

	req, err := http.NewRequestWithContext(cctx, http.MethodGet, baseURL+"/proxies", nil)
	if err != nil {
		return nil, err
	}
	if settings.Secret != "" {
		req.Header.Set("Authorization", "Bearer "+settings.Secret)
	}

	resp, err := b.opts.HTTPClient.Do(req)
	if err != nil {
		return nil, err
	}
	defer func() { _ = resp.Body.Close() }()

	if resp.StatusCode != http.StatusOK {
		return nil, fmt.Errorf("clash api proxies status %d", resp.StatusCode)
	}

	body, err := io.ReadAll(io.LimitReader(resp.Body, proxiesLimit))
	if err != nil {
		return nil, err
	}

	var parsed struct {
		Proxies map[string]struct {
			Type string   `json:"type"`
			Now  string   `json:"now"`
			All  []string `json:"all"`
		} `json:"proxies"`
	}
	if err := json.Unmarshal(body, &parsed); err != nil {
		return nil, err
	}

	tags := make([]string, 0, len(parsed.Proxies))
	for tag, p := range parsed.Proxies {
		if len(p.All) > 0 {
			tags = append(tags, tag)
		}
	}
	slices.Sort(tags)

	groups := make([]contract.DiagnosticProxyGroup, 0, len(tags))
	for _, tag := range tags {
		p := parsed.Proxies[tag]
		groups = append(groups, contract.DiagnosticProxyGroup{
			Tag:   tag,
			Type:  p.Type,
			Now:   p.Now,
			Count: len(p.All),
		})
	}

	return groups, nil
}

func (b *Bundler) collectSettings(ctx context.Context, model dataplane.Model, modelErr error) contract.DiagnosticSettingsSection {
	data := &contract.DiagnosticSettingsData{
		AuthEnabled:          b.opts.Settings.AuthEnabled != nil && b.opts.Settings.AuthEnabled(),
		MCPEnabled:           b.opts.Settings.MCPEnabled != nil && b.opts.Settings.MCPEnabled(),
		HTTPSEnabled:         b.opts.Settings.HTTPSEnabled,
		CustomHTTPSCert:      b.opts.Settings.CustomHTTPSCert,
		Lang:                 string(b.opts.Settings.Lang),
		LogLevel:             b.opts.Settings.LogLevel,
		ConfirmWindowSeconds: b.opts.Settings.ConfirmWindowSeconds,
	}

	if modelErr == nil {
		cm := mapDataplaneModel(model)
		data.Dataplane = &cm

		if b.opts.Plane != nil {
			cctx, cancel := b.withTimeout(ctx)
			applied, reason, err := b.opts.Plane.Applied(cctx)
			cancel()
			if err == nil {
				data.DataplaneApplied = &applied
				data.DataplaneAppliedReason = contract.AppliedReason(reason)
			} else {
				data.DataplaneAppliedReason = contract.AppliedReason(reason)
			}
		}
	} else {
		data.DataplaneError = "dataplane_unavailable"
	}

	return contract.DiagnosticSettingsSection{
		Status: contract.DiagnosticSectionOK,
		Data:   data,
	}
}

func (b *Bundler) collectChecks(ctx context.Context, proxy string) contract.DiagnosticChecksSection {
	if b.opts.Observer == nil {
		return contract.DiagnosticChecksSection{
			Status: contract.DiagnosticSectionUnavailable,
			Reason: "observer_unavailable",
		}
	}

	cctx, cancel := b.withTimeout(ctx)
	report, err := b.opts.Observer.Observe(cctx, proxy)
	cancel()

	if err != nil {
		return contract.DiagnosticChecksSection{
			Status: contract.DiagnosticSectionUnavailable,
			Reason: "checks_failed",
		}
	}

	checks := make([]contract.DiagnosticCheck, 0, len(report.Checks))
	for _, c := range report.Checks {
		checks = append(checks, contract.DiagnosticCheck{
			Name:    string(c.Name),
			Status:  string(c.Status),
			Reason:  string(c.Reason),
			Detail:  redaction.URLs(c.Detail),
			Missing: c.Missing,
			DelayMS: c.DelayMS,
		})
	}

	return contract.DiagnosticChecksSection{
		Status: contract.DiagnosticSectionOK,
		Checks: checks,
	}
}

func (b *Bundler) collectNetwork(ctx context.Context, model dataplane.Model, modelErr error) contract.DiagnosticNetworkSection {
	data := &contract.DiagnosticNetworkData{}
	var anyCollected bool

	if b.opts.Plane != nil {
		nctx, ncancel := b.withTimeout(ctx)
		nets, err := b.opts.Plane.Networks(nctx)
		ncancel()
		if err == nil {
			anyCollected = true
			data.Networks = make([]contract.Network, 0, len(nets))
			for _, n := range nets {
				data.Networks = append(data.Networks, contract.Network{
					Name:       n.Name,
					Device:     n.Device,
					BaseDevice: n.BaseDevice,
					Aliases:    n.Aliases,
					Active:     n.Active,
					Role:       contract.NetworkRole(n.Role),
				})
			}
		} else {
			data.NetworksError = "networks_unavailable"
		}

		cctx, ccancel := b.withTimeout(ctx)
		chains, reason, err := b.opts.Plane.Chains(cctx)
		ccancel()
		if err == nil && reason == "" {
			anyCollected = true
			data.NFTChains = chains
		} else if reason != "" {
			data.NFTChainsReason = contract.AppliedReason(reason)
		}
	}

	if b.opts.Service != nil {
		rctx, rcancel := b.withTimeout(ctx)
		check, err := b.opts.Service.ReadDataplaneCheck(rctx)
		rcancel()
		if err == nil {
			anyCollected = true
			data.RoutingSetup = &contract.DiagnosticRoutingSetup{
				Status: string(check),
			}
		}
	}

	if b.opts.Exec != nil {
		if ipBin := b.resolveIPBinary(); ipBin != "" {
			if out, trunc, ok := b.runBounded(ctx, bundleRouteOutputLimit, ipBin, "rule", "list"); ok {
				anyCollected = true
				data.IPRules = out
				data.IPRulesTruncated = trunc
			}
			if out, trunc, ok := b.runBounded(ctx, bundleRouteOutputLimit, ipBin, "-4", "route", "show"); ok {
				anyCollected = true
				data.IPv4Routes = out
				data.IPv4RoutesTruncated = trunc
			}
			table := dataplane.Defaults().RouteTable
			if modelErr == nil && model.RouteTable > 0 {
				table = model.RouteTable
			}
			if out, trunc, ok := b.runBounded(ctx, bundleRouteOutputLimit, ipBin, "route", "show", "table", strconv.FormatUint(uint64(table), 10)); ok {
				anyCollected = true
				data.TableRoutes = out
				data.TableRoutesTruncated = trunc
			}
		}

		if b.opts.NFTBinary != "" {
			if out, _, ok := b.runBounded(ctx, 4*bundleNFTOutputLimit, b.opts.NFTBinary, "list", "table", "inet", "fw4"); ok {
				filtered := filterNFTMetabox(out)
				if filtered != "" {
					anyCollected = true
					data.NFTMetabox, data.NFTMetaboxTruncated = truncateOutput(filtered, bundleNFTOutputLimit)
				}
			}
		}
	}

	if !anyCollected {
		return contract.DiagnosticNetworkSection{
			Status: contract.DiagnosticSectionUnavailable,
			Reason: "network_utilities_unavailable",
		}
	}

	return contract.DiagnosticNetworkSection{
		Status: contract.DiagnosticSectionOK,
		Data:   data,
	}
}

func (b *Bundler) collectConfig(ctx context.Context, rawConfig []byte, cfgErr error, cfgSum string) contract.DiagnosticConfigSection {
	if cfgErr != nil {
		reason := "config_unreadable"
		if errors.Is(cfgErr, config.ErrNoConfig) {
			reason = "config_missing"
		}
		return contract.DiagnosticConfigSection{
			Status: contract.DiagnosticSectionUnavailable,
			Reason: reason,
		}
	}

	masked := redaction.MaskConfig(rawConfig, b.opts.IsSecretKey)

	var ruleNames map[string]string
	if names, err := clashapi.ReadRuleNames(rawConfig); err == nil {
		for idx, name := range names {
			if name == "" {
				continue
			}
			if ruleNames == nil {
				ruleNames = make(map[string]string)
			}
			ruleNames[strconv.Itoa(idx)] = redaction.MaskRuleName(name)
		}
	}

	data := &contract.DiagnosticConfigData{
		Sum:        cfgSum,
		MaskedJSON: string(masked),
		RuleNames:  ruleNames,
	}

	if b.opts.Config != nil {
		cctx, cancel := b.withTimeout(ctx)
		if lastSum, err := b.opts.Config.LastRunningSum(cctx); err == nil {
			data.LastRunningSum = lastSum
		}
		stats, statsErr := b.opts.Config.ListStats(cctx)
		sums, _ := b.opts.Config.ListSums(cctx)
		cancel()

		if statsErr == nil && len(stats) > 0 {
			names := make([]string, 0, len(stats))
			for name := range stats {
				names = append(names, name)
			}
			slices.Sort(names)

			data.LocalRuleSets = make([]contract.DiagnosticLocalRuleSet, 0, len(names))
			for _, name := range names {
				data.LocalRuleSets = append(data.LocalRuleSets, contract.DiagnosticLocalRuleSet{
					Name:   name,
					Size:   stats[name].Size,
					SHA256: sums[name],
				})
			}
		}
	}

	if b.opts.CachedRuleSets != nil {
		cctx, cancel := b.withTimeout(ctx)
		cached, err := b.opts.CachedRuleSets(cctx)
		cancel()
		if err == nil && len(cached) > 0 {
			data.CachedRuleSets = cached
		}
	}

	return contract.DiagnosticConfigSection{
		Status: contract.DiagnosticSectionOK,
		Data:   data,
	}
}

func (b *Bundler) collectLogs(ctx context.Context, lines int, level logs.Level) contract.DiagnosticLogsSection {
	if b.opts.Logs == nil {
		return contract.DiagnosticLogsSection{
			Status: contract.DiagnosticSectionUnavailable,
			Reason: "log_unavailable",
		}
	}

	if lines <= 0 {
		lines = bundleDefaultLogLines
	}
	if lines > bundleMaxLogLines {
		lines = bundleMaxLogLines
	}

	cctx, cancel := b.withTimeout(ctx)
	tail, err := b.opts.Logs.Tail(cctx, lines, level)
	cancel()

	if err != nil {
		return contract.DiagnosticLogsSection{
			Status: contract.DiagnosticSectionUnavailable,
			Reason: "log_unavailable",
		}
	}

	entries := make([]contract.Entry, 0, len(tail.Entries))
	for _, e := range tail.Entries {
		entries = append(entries, contract.Entry{
			Time:    e.Time,
			Level:   contract.Level(e.Level),
			Message: redaction.URLs(e.Message),
		})
	}

	var since string
	if !tail.Since.IsZero() {
		since = tail.Since.UTC().Format(time.RFC3339)
	}

	return contract.DiagnosticLogsSection{
		Status: contract.DiagnosticSectionOK,
		Data: &contract.DiagnosticLogsData{
			Source:  contract.Source(tail.Source),
			Since:   since,
			Entries: entries,
		},
	}
}

func (b *Bundler) collectTrace() *contract.DiagnosticTraceSection {
	if b.opts.Tracer == nil {
		return &contract.DiagnosticTraceSection{
			Status: contract.DiagnosticSectionUnavailable,
			Reason: "tracer_unavailable",
		}
	}

	snap, ok := b.opts.Tracer.Snapshot()
	if !ok {
		return &contract.DiagnosticTraceSection{
			Status: contract.DiagnosticSectionSkipped,
			Reason: "no_trace_captured",
		}
	}

	meta := MapTraceStatus(snap.TraceStatus)
	entries := make([]contract.DiagnosticTraceEntry, 0, len(snap.Entries))
	for _, e := range snap.Entries {
		entries = append(entries, contract.DiagnosticTraceEntry{
			Time:    e.Time,
			Source:  e.Source,
			Level:   e.Level,
			Message: e.Message,
		})
	}

	return &contract.DiagnosticTraceSection{
		Status:  contract.DiagnosticSectionOK,
		Meta:    &meta,
		Entries: entries,
	}
}

// MapTraceStatus converts a domain TraceStatus to its wire contract shape.
func MapTraceStatus(s TraceStatus) contract.DiagnosticTraceStatus {
	return contract.DiagnosticTraceStatus{
		State:            contract.DiagnosticTraceState(s.State),
		DurationSeconds:  s.DurationSeconds,
		ElapsedSeconds:   s.ElapsedSeconds,
		RemainingSeconds: s.RemainingSeconds,
		StartedAt:        s.StartedAt,
		StoppedAt:        s.StoppedAt,
		EntryCount:       s.EntryCount,
		ByteSize:         s.ByteSize,
		MaxEntries:       s.MaxEntries,
		MaxBytes:         s.MaxBytes,
		Truncated:        s.Truncated,
		DroppedEntries:   s.DroppedEntries,
		CoreStream:       contract.DiagnosticCoreStreamStatus(s.CoreStream),
		CoreStreamDetail: s.CoreStreamDetail,
	}
}

func mapDataplaneModel(m dataplane.Model) contract.Model {
	return contract.Model{
		Enabled:          m.Enabled,
		RedirectPort:     m.RedirectPort,
		TproxyPort:       m.TproxyPort,
		DNSPort:          m.DNSPort,
		DNSHijack:        m.DNSHijack,
		SelfMark:         m.SelfMark,
		TproxyMark:       m.TproxyMark,
		RouteTable:       m.RouteTable,
		AccessMode:       contract.AccessMode(m.AccessMode),
		SourceIP:         m.SourceIP,
		SourceMAC:        m.SourceMAC,
		SourceIPExclude:  m.SourceIPExclude,
		SourceMACExclude: m.SourceMACExclude,
		LANInterface:     m.LANInterface,
		WANProxyCIDR:     m.WANProxyCIDR,
		WANDirectCIDR:    m.WANDirectCIDR,
		IPv6:             m.IPv6,
	}
}

func (b *Bundler) resolveIPBinary() string {
	if b.opts.IPBinary != "" {
		return b.opts.IPBinary
	}
	for _, candidate := range []string{"/sbin/ip", "/usr/sbin/ip"} {
		if _, err := os.Stat(candidate); err == nil {
			return candidate
		}
	}
	return ""
}

func (b *Bundler) runBounded(ctx context.Context, limit int, name string, args ...string) (string, bool, bool) {
	cctx, cancel := b.withTimeout(ctx)
	defer cancel()

	out, err := b.opts.Exec(cctx, name, args...)
	if err != nil {
		return "", false, false
	}

	text, truncated := truncateOutput(strings.TrimSpace(string(out)), limit)
	return text, truncated, true
}

func truncateOutput(s string, limit int) (string, bool) {
	if limit <= 0 || len(s) <= limit {
		return s, false
	}
	return clampUTF8(s, limit), true
}

// filterNFTMetabox keeps only metabox_* sets and chains plus metabox_* jump lines inside
// dstnat, mangle_prerouting, and mangle_output of table inet fw4.
func filterNFTMetabox(raw string) string {
	lines := strings.Split(raw, "\n")
	var out []string

	var (
		inMetaboxBlock bool
		inHookChain    bool
		hookHeader     string
		hookLines      []string
		braceDepth     int
	)

	flushHook := func() {
		if len(hookLines) > 0 {
			out = append(out, hookHeader)
			out = append(out, hookLines...)
			out = append(out, "\t}")
		}
		inHookChain = false
		hookHeader = ""
		hookLines = nil
	}

	for _, line := range lines {
		trimmed := strings.TrimSpace(line)

		if inMetaboxBlock {
			out = append(out, line)
			braceDepth += strings.Count(line, "{") - strings.Count(line, "}")
			if braceDepth <= 0 {
				inMetaboxBlock = false
				braceDepth = 0
			}
			continue
		}

		if inHookChain {
			braceDepth += strings.Count(line, "{") - strings.Count(line, "}")
			if braceDepth <= 0 {
				flushHook()
				braceDepth = 0
				continue
			}
			if strings.Contains(line, "metabox_") {
				hookLines = append(hookLines, line)
			}
			continue
		}

		if (strings.HasPrefix(trimmed, "chain metabox_") || strings.HasPrefix(trimmed, "set metabox_")) && strings.Contains(trimmed, "{") {
			inMetaboxBlock = true
			braceDepth = strings.Count(line, "{") - strings.Count(line, "}")
			out = append(out, line)
			if braceDepth <= 0 {
				inMetaboxBlock = false
				braceDepth = 0
			}
			continue
		}

		if (strings.HasPrefix(trimmed, "chain dstnat ") ||
			strings.HasPrefix(trimmed, "chain mangle_prerouting ") ||
			strings.HasPrefix(trimmed, "chain mangle_output ")) && strings.Contains(trimmed, "{") {
			inHookChain = true
			hookHeader = line
			hookLines = nil
			braceDepth = strings.Count(line, "{") - strings.Count(line, "}")
			if braceDepth <= 0 {
				flushHook()
				braceDepth = 0
			}
		}
	}

	return strings.TrimSpace(strings.Join(out, "\n"))
}
