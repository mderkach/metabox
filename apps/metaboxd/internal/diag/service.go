package diag

import (
	"context"
	"crypto/tls"
	"encoding/json"
	"errors"
	"net"
	"slices"
	"strconv"
	"strings"
	"time"

	"metabox/internal/clashapi"
	"metabox/internal/config"
	"metabox/internal/devices"
	"metabox/internal/locale"
)

// ServiceTarget identifies a service rule to resolve against the applied config.
type ServiceTarget struct {
	ETag    string
	Index   *int
	Service string
	Draft   bool
}

// ServiceTargetStatus describes how the requested target resolved against the
// applied configuration on the device.
type ServiceTargetStatus string

// Target resolution outcomes for an applied service rule query.
const (
	TargetResolved  ServiceTargetStatus = "resolved"
	TargetMissing   ServiceTargetStatus = "missing"
	TargetStale     ServiceTargetStatus = "stale"
	TargetAmbiguous ServiceTargetStatus = "ambiguous"
	TargetDraftOnly ServiceTargetStatus = "draft_only"
)

// ServiceTargetReason explains why a target could not be resolved.
type ServiceTargetReason string

// Target resolution reasons returned when Status is not TargetResolved.
const (
	TargetReasonDraftOnly       ServiceTargetReason = "draft_only"
	TargetReasonConfigMissing   ServiceTargetReason = "config_missing"
	TargetReasonConfigInvalid   ServiceTargetReason = "config_invalid"
	TargetReasonAmbiguousConfig ServiceTargetReason = "ambiguous_config"
	TargetReasonRevisionChanged ServiceTargetReason = "revision_changed"
	TargetReasonTargetMissing   ServiceTargetReason = "target_missing"
	TargetReasonRuleOutOfRange  ServiceTargetReason = "rule_out_of_range"
	TargetReasonNotServiceRule  ServiceTargetReason = "not_service_rule"
	TargetReasonServiceNotFound ServiceTargetReason = "service_not_found"
	TargetReasonMultipleRules   ServiceTargetReason = "multiple_rules"
	TargetReasonServiceMismatch ServiceTargetReason = "service_mismatch"
	TargetReasonRuleChanged     ServiceTargetReason = "rule_changed"
)

// ServiceObservationStatus describes what the daemon could prove from live core connections.
type ServiceObservationStatus string

// Observation outcomes scoped to the resolved applied rule.
const (
	ObservationMatched            ServiceObservationStatus = "matched"
	ObservationNone               ServiceObservationStatus = "none"
	ObservationAmbiguous          ServiceObservationStatus = "ambiguous"
	ObservationNotCounted         ServiceObservationStatus = "not_counted"
	ObservationRuntimeUnavailable ServiceObservationStatus = "runtime_unavailable"
	ObservationRevisionUnverified ServiceObservationStatus = "revision_unverified"
)

// ServiceRuleContext describes the resolved applied rule and its configured path.
type ServiceRuleContext struct {
	Index         int      `json:"index"`
	ETag          string   `json:"etag"`
	Name          string   `json:"name,omitempty"`
	Services      []string `json:"services"`
	Action        string   `json:"action"`
	Outbound      string   `json:"outbound,omitempty"`
	OutboundType  string   `json:"outbound_type,omitempty"`
	ActiveNode    string   `json:"active_node,omitempty"`
	DNSServer     string   `json:"dns_server,omitempty"`
	DNSServerType string   `json:"dns_server_type,omitempty"`
	DNSDetour     string   `json:"dns_detour,omitempty"`
}

// ServiceObservation is one live connection proved to match the resolved rule.
type ServiceObservation struct {
	ConnectionID     string   `json:"connection_id"`
	Host             string   `json:"host"`
	Network          string   `json:"network"`
	SourceIP         string   `json:"source_ip"`
	DeviceName       string   `json:"device_name,omitempty"`
	Rule             string   `json:"rule"`
	Action           string   `json:"action"`
	Chain            []string `json:"chain"`
	ObservedOutbound string   `json:"observed_outbound,omitempty"`
	StartedAt        string   `json:"started_at"`
	Upload           int64    `json:"upload"`
	Download         int64    `json:"download"`
}

// ServiceObservations holds live core evidence scoped to the resolved rule.
type ServiceObservations struct {
	Status      ServiceObservationStatus `json:"status"`
	ObservedAt  string                   `json:"observed_at,omitempty"`
	RuntimeRule string                   `json:"runtime_rule,omitempty"`
	Detail      string                   `json:"detail,omitempty"`
	Matches     []ServiceObservation     `json:"matches"`
}

// ServiceReport is the response of `GET /api/diag/service`.
type ServiceReport struct {
	Status       ServiceTargetStatus  `json:"status"`
	Reason       ServiceTargetReason  `json:"reason,omitempty"`
	CurrentETag  string               `json:"current_etag,omitempty"`
	Rule         *ServiceRuleContext  `json:"rule,omitempty"`
	Observations *ServiceObservations `json:"observations,omitempty"`
}

// RuntimeSource reads one-off snapshots from a verified core controller.
type RuntimeSource interface {
	Snapshot(ctx context.Context, path string) (json.RawMessage, error)
}

// RevisionVerifier pins the managed core process and its loaded config revision
// across related Clash API snapshot reads.
type RevisionVerifier interface {
	VerifiedSnapshot(ctx context.Context, fn func(context.Context, RuntimeSource, string) error) (bool, error)
}

// DeviceRegistry lists known LAN devices so observations can label source IPs.
type DeviceRegistry interface {
	List(ctx context.Context) ([]devices.Device, error)
}

// ServiceOptions configures ServiceChecker behavior.
type ServiceOptions struct {
	Lang         locale.Lang
	RuntimeAlive func(context.Context) bool
	Now          func() time.Time
	Plane        DataplaneModelReader
	Transport    RouteTransport
	HTTPURL      string
	STUNAddr     string
	DNSDomain    string
	WANResolver  string
	Timeout      time.Duration
	TLSConfig    *tls.Config
}

// ServiceChecker resolves applied service rules, attributes provable live
// connections, and runs user-initiated scoped route probes.
type ServiceChecker struct {
	config   ConfigReader
	verifier RevisionVerifier
	devices  DeviceRegistry
	opts     ServiceOptions
}

// NewServiceChecker assembles a contextual service diagnostics checker.
func NewServiceChecker(
	cfg ConfigReader,
	verifier RevisionVerifier,
	dev DeviceRegistry,
	opts ServiceOptions,
) *ServiceChecker {
	if opts.Now == nil {
		opts.Now = time.Now
	}
	if opts.Timeout <= 0 {
		opts.Timeout = defaultServiceTimeout
	}
	if opts.Transport == nil {
		opts.Transport = newDefaultRouteTransport(opts.Plane, opts.Timeout)
	}

	return &ServiceChecker{
		config:   cfg,
		verifier: verifier,
		devices:  dev,
		opts:     opts,
	}
}

// Service resolves the target service rule against the applied configuration and
// collects provable live observations without running active network probes.
func (s *ServiceChecker) Service(ctx context.Context, target ServiceTarget) (ServiceReport, error) {
	resolved, report, err := s.resolveTarget(ctx, target)
	if err != nil || report.Status != TargetResolved {
		return report, err
	}

	obs := s.observeRule(ctx, resolved.cfg, resolved.rule, report.Rule)
	report.Observations = &obs

	return report, nil
}

type resolvedServiceTarget struct {
	data []byte
	cfg  clashapi.ServiceRouteConfig
	rule clashapi.ServiceRule
}

func (s *ServiceChecker) resolveTarget(ctx context.Context, target ServiceTarget) (resolvedServiceTarget, ServiceReport, error) {
	data, cfgErr := s.config.Read(ctx)
	if target.Draft {
		var currentETag string
		if cfgErr == nil {
			currentETag = strconv.Quote(config.Sum(data))
		}

		return resolvedServiceTarget{}, ServiceReport{
			Status:      TargetDraftOnly,
			Reason:      TargetReasonDraftOnly,
			CurrentETag: currentETag,
		}, nil
	}

	if errors.Is(cfgErr, config.ErrNoConfig) {
		return resolvedServiceTarget{}, ServiceReport{
			Status: TargetMissing,
			Reason: TargetReasonConfigMissing,
		}, nil
	}
	if cfgErr != nil {
		return resolvedServiceTarget{}, ServiceReport{}, cfgErr
	}

	currentETag := strconv.Quote(config.Sum(data))
	if target.ETag != "" && target.ETag != currentETag {
		return resolvedServiceTarget{}, ServiceReport{
			Status:      TargetStale,
			Reason:      TargetReasonRevisionChanged,
			CurrentETag: currentETag,
		}, nil
	}

	cfg, err := clashapi.ReadServiceRoute(data)
	if err != nil {
		if errors.Is(err, clashapi.ErrAmbiguousRouteConfig) {
			return resolvedServiceTarget{}, ServiceReport{
				Status:      TargetAmbiguous,
				Reason:      TargetReasonAmbiguousConfig,
				CurrentETag: currentETag,
			}, nil
		}

		return resolvedServiceTarget{}, ServiceReport{
			Status:      TargetMissing,
			Reason:      TargetReasonConfigInvalid,
			CurrentETag: currentETag,
		}, nil
	}

	rule, status, reason := matchTargetRule(cfg, target)
	if status != TargetResolved {
		return resolvedServiceTarget{}, ServiceReport{
			Status:      status,
			Reason:      reason,
			CurrentETag: currentETag,
		}, nil
	}

	ruleCtx := buildRuleContext(cfg, rule, currentETag, target.Service)

	return resolvedServiceTarget{data: data, cfg: cfg, rule: rule}, ServiceReport{
		Status:      TargetResolved,
		CurrentETag: currentETag,
		Rule:        &ruleCtx,
	}, nil
}

func matchTargetRule(cfg clashapi.ServiceRouteConfig, target ServiceTarget) (clashapi.ServiceRule, ServiceTargetStatus, ServiceTargetReason) {
	if target.Index == nil {
		if target.Service == "" {
			return clashapi.ServiceRule{}, TargetMissing, TargetReasonTargetMissing
		}

		var matched []clashapi.ServiceRule
		for _, rule := range cfg.Rules {
			if slices.Contains(rule.Services, target.Service) {
				matched = append(matched, rule)
			}
		}

		switch len(matched) {
		case 0:
			return clashapi.ServiceRule{}, TargetMissing, TargetReasonServiceNotFound
		case 1:
			return matched[0], TargetResolved, ""
		default:
			return clashapi.ServiceRule{}, TargetAmbiguous, TargetReasonMultipleRules
		}
	}

	idx := *target.Index
	if idx < 0 || idx >= len(cfg.Rules) {
		return clashapi.ServiceRule{}, TargetMissing, TargetReasonRuleOutOfRange
	}

	rule := cfg.Rules[idx]
	if len(rule.Services) == 0 {
		return clashapi.ServiceRule{}, TargetMissing, TargetReasonNotServiceRule
	}

	if target.Service != "" && !slices.Contains(rule.Services, target.Service) {
		if target.ETag == "" {
			return clashapi.ServiceRule{}, TargetStale, TargetReasonRuleChanged
		}

		return clashapi.ServiceRule{}, TargetMissing, TargetReasonServiceMismatch
	}

	return rule, TargetResolved, ""
}

func buildRuleContext(cfg clashapi.ServiceRouteConfig, rule clashapi.ServiceRule, etag, selectedService string) ServiceRuleContext {
	outboundType := cfg.Outbounds[rule.Outbound]
	if outboundType == "" && (rule.Outbound == "direct" || rule.Outbound == "block") {
		outboundType = rule.Outbound
	}

	ctx := ServiceRuleContext{
		Index:        rule.Index,
		ETag:         etag,
		Name:         rule.Name,
		Services:     slices.Clone(rule.Services),
		Action:       rule.Action,
		Outbound:     rule.Outbound,
		OutboundType: outboundType,
	}

	if srv, ok := matchingDNSServer(cfg, rule, selectedService); ok {
		ctx.DNSServer = srv.Tag
		ctx.DNSServerType = srv.Type
		ctx.DNSDetour = srv.Detour
	}

	return ctx
}

func matchingDNSServer(cfg clashapi.ServiceRouteConfig, rule clashapi.ServiceRule, selectedService string) (clashapi.ServiceDNSServer, bool) {
	services := rule.Services
	if selectedService != "" && slices.Contains(services, selectedService) {
		services = []string{selectedService}
	}
	if len(services) == 0 {
		return clashapi.ServiceDNSServer{}, false
	}

	var resolvedTag string
	for _, svc := range services {
		var tag string
		for _, dnsRule := range cfg.DNSRules {
			if !slices.Contains(dnsRule.Services, svc) {
				continue
			}
			if dnsRule.Action == "route" && dnsRule.Server != "" {
				tag = dnsRule.Server
			}
			break
		}
		if tag == "" {
			return clashapi.ServiceDNSServer{}, false
		}
		if resolvedTag == "" {
			resolvedTag = tag
		} else if resolvedTag != tag {
			return clashapi.ServiceDNSServer{}, false
		}
	}

	srv, ok := cfg.DNSServers[resolvedTag]

	return srv, ok
}

type clashRulesBody struct {
	Rules []struct {
		Type    string `json:"type"`
		Payload string `json:"payload"`
		Proxy   string `json:"proxy"`
	} `json:"rules"`
}

type clashConnectionsBody struct {
	Connections []struct {
		ID       string   `json:"id"`
		Rule     string   `json:"rule"`
		Chains   []string `json:"chains"`
		Upload   int64    `json:"upload"`
		Download int64    `json:"download"`
		Start    string   `json:"start"`
		Metadata struct {
			Network         string `json:"network"`
			SourceIP        string `json:"sourceIP"`
			DestinationIP   string `json:"destinationIP"`
			DestinationPort string `json:"destinationPort"`
			Host            string `json:"host"`
		} `json:"metadata"`
	} `json:"connections"`
}

type clashProxiesBody struct {
	Proxies map[string]struct {
		Type string `json:"type"`
		Now  string `json:"now"`
	} `json:"proxies"`
}

func (s *ServiceChecker) observeRule(
	ctx context.Context,
	cfg clashapi.ServiceRouteConfig,
	rule clashapi.ServiceRule,
	ruleCtx *ServiceRuleContext,
) ServiceObservations {
	if s.verifier == nil {
		return ServiceObservations{
			Status:  ObservationRevisionUnverified,
			Matches: []ServiceObservation{},
		}
	}

	var (
		rulesBody clashRulesBody
		connsBody clashConnectionsBody
		proxies   clashProxiesBody
		hasProxy  bool
	)

	verified, err := s.verifier.VerifiedSnapshot(ctx, func(ctx context.Context, source RuntimeSource, _ string) error {
		rawRules, err := source.Snapshot(ctx, "/rules")
		if err != nil {
			return err
		}
		if err := json.Unmarshal(rawRules, &rulesBody); err != nil {
			return err
		}

		rawConns, err := source.Snapshot(ctx, "/connections")
		if err != nil {
			return err
		}
		if err := json.Unmarshal(rawConns, &connsBody); err != nil {
			return err
		}

		if ruleCtx.Outbound != "" {
			if rawProxies, pErr := source.Snapshot(ctx, "/proxies"); pErr == nil {
				if json.Unmarshal(rawProxies, &proxies) == nil {
					hasProxy = true
				}
			}
		}

		return nil
	})

	if err != nil {
		return ServiceObservations{
			Status:  ObservationRuntimeUnavailable,
			Matches: []ServiceObservation{},
		}
	}

	if !verified {
		if s.opts.RuntimeAlive != nil && !s.opts.RuntimeAlive(ctx) {
			return ServiceObservations{
				Status:  ObservationRuntimeUnavailable,
				Matches: []ServiceObservation{},
			}
		}

		return ServiceObservations{
			Status:  ObservationRevisionUnverified,
			Matches: []ServiceObservation{},
		}
	}

	if hasProxy {
		if proxy, ok := proxies.Proxies[ruleCtx.Outbound]; ok && proxy.Now != "" {
			ruleCtx.ActiveNode = proxy.Now
		}
	}

	if len(rulesBody.Rules) != len(cfg.Rules) || rule.Index >= len(rulesBody.Rules) {
		return ServiceObservations{
			Status:  ObservationRevisionUnverified,
			Matches: []ServiceObservation{},
		}
	}

	target := rulesBody.Rules[rule.Index]
	runtimeRule := target.Payload + " => " + target.Proxy
	if target.Payload == "" {
		runtimeRule = target.Proxy
	}

	if !countableAction(target.Proxy) {
		return ServiceObservations{
			Status:      ObservationNotCounted,
			ObservedAt:  s.opts.Now().UTC().Format(time.RFC3339),
			RuntimeRule: runtimeRule,
			Matches:     []ServiceObservation{},
		}
	}

	for i, candidate := range rulesBody.Rules {
		if i != rule.Index && candidate.Payload == target.Payload && candidate.Proxy == target.Proxy {
			return ServiceObservations{
				Status:      ObservationAmbiguous,
				ObservedAt:  s.opts.Now().UTC().Format(time.RFC3339),
				RuntimeRule: runtimeRule,
				Matches:     []ServiceObservation{},
			}
		}
	}

	deviceNames := s.deviceNameMap(ctx)
	matches := make([]ServiceObservation, 0)
	for _, conn := range connsBody.Connections {
		if conn.Rule == "" || conn.Rule == clashapi.FinalRule {
			continue
		}
		conditions, action, hasAction := clashapi.SplitRule(conn.Rule)
		if conditions != target.Payload || (hasAction && action != target.Proxy) {
			continue
		}

		chain := conn.Chains
		if chain == nil {
			chain = []string{}
		}
		var observedOutbound string
		if len(chain) > 0 {
			observedOutbound = chain[0]
		}

		matches = append(matches, ServiceObservation{
			ConnectionID:     conn.ID,
			Host:             formatHost(conn.Metadata.Host, conn.Metadata.DestinationIP, conn.Metadata.DestinationPort),
			Network:          conn.Metadata.Network,
			SourceIP:         conn.Metadata.SourceIP,
			DeviceName:       deviceNames[conn.Metadata.SourceIP],
			Rule:             conn.Rule,
			Action:           target.Proxy,
			Chain:            chain,
			ObservedOutbound: observedOutbound,
			StartedAt:        conn.Start,
			Upload:           conn.Upload,
			Download:         conn.Download,
		})
	}

	status := ObservationNone
	if len(matches) > 0 {
		status = ObservationMatched
	}

	return ServiceObservations{
		Status:      status,
		ObservedAt:  s.opts.Now().UTC().Format(time.RFC3339),
		RuntimeRule: runtimeRule,
		Matches:     matches,
	}
}

func (s *ServiceChecker) deviceNameMap(ctx context.Context) map[string]string {
	if s.devices == nil {
		return nil
	}

	list, err := s.devices.List(ctx)
	if err != nil {
		return nil
	}

	names := make(map[string]string, len(list))
	ambiguous := make(map[string]bool)
	for _, d := range list {
		if d.IP == "" || d.Name == "" {
			continue
		}
		if _, exists := names[d.IP]; exists {
			ambiguous[d.IP] = true
			delete(names, d.IP)
			continue
		}
		if !ambiguous[d.IP] {
			names[d.IP] = d.Name
		}
	}

	return names
}

func countableAction(action string) bool {
	name, arguments, _ := strings.Cut(action, "(")

	switch name {
	case "route":
		return true
	case "bypass":
		return strings.TrimSuffix(arguments, ")") != ""
	default:
		return false
	}
}

func formatHost(host, dstIP, dstPort string) string {
	name := host
	if name == "" {
		name = dstIP
	}
	if dstPort == "" {
		return name
	}

	return net.JoinHostPort(name, dstPort)
}
