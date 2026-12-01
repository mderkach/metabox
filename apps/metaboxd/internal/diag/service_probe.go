package diag

import (
	"bytes"
	"context"
	"encoding/json"
	"errors"
	"io"
	"net"
	"net/http"
	"net/url"
	"slices"
	"strconv"
	"strings"
	"sync"
	"time"

	"metabox/internal/clashapi"
	"metabox/internal/dataplane"
	"metabox/internal/locale"
)

const defaultServiceTimeout = 5 * time.Second

// ProbeScope identifies where a probe originated and which path family it tested.
type ProbeScope string

// Supported probe scopes for contextual service route checks.
const (
	ProbeScopeRouterRouted ProbeScope = "router_routed"
	ProbeScopeRouterDirect ProbeScope = "router_direct"
)

// ProbeProtocol identifies the wire protocol tested by a scoped probe.
type ProbeProtocol string

// Supported probe protocols reported independently.
const (
	ProbeProtocolTCPHTTPS ProbeProtocol = "tcp_https"
	ProbeProtocolUDPSTUN  ProbeProtocol = "udp_stun"
	ProbeProtocolDNS      ProbeProtocol = "dns"
)

// ProbeStatus indicates whether a probe observed a concrete response or remained inconclusive.
type ProbeStatus string

// Closed status set returned per protocol probe.
const (
	ProbeStatusObserved    ProbeStatus = "observed"
	ProbeStatusUnknown     ProbeStatus = "unknown"
	ProbeStatusUnavailable ProbeStatus = "unavailable"
)

// ProbeMethod identifies how the probe reached its target without falling back silently.
type ProbeMethod string

// Closed method set recorded on every scoped probe result.
const (
	ProbeMethodDirectSocketMark ProbeMethod = "direct_socket_mark"
	ProbeMethodBoundSOCKS5      ProbeMethod = "bound_socks5"
	ProbeMethodBoundHTTPProxy   ProbeMethod = "bound_http_proxy"
	ProbeMethodRouterResolver   ProbeMethod = "router_resolver"
	ProbeMethodIndependentDoH   ProbeMethod = "independent_doh"
	ProbeMethodWANObservation   ProbeMethod = "wan_observation"
	ProbeMethodNone             ProbeMethod = "none"
)

// ProbeReason explains why a probe was unknown or unavailable.
type ProbeReason string

// Closed reason codes for non-observed probe results.
const (
	ProbeReasonMethodUnavailable  ProbeReason = "method_unavailable"
	ProbeReasonTimeout            ProbeReason = "timeout"
	ProbeReasonProxyUnavailable   ProbeReason = "proxy_unavailable"
	ProbeReasonProxyMissing       ProbeReason = "proxy_missing"
	ProbeReasonRuntimeUnavailable ProbeReason = "runtime_unavailable"
	ProbeReasonBlockedRoute       ProbeReason = "blocked_route"
	ProbeReasonPathUnproven       ProbeReason = "path_unproven"
	ProbeReasonUnsupported        ProbeReason = "unsupported"
	ProbeReasonModelUnavailable   ProbeReason = "model_unavailable"
	ProbeReasonNoDNSInbound       ProbeReason = "no_dns_inbound"
	ProbeReasonTargetUnset        ProbeReason = "target_unset"
	ProbeReasonRequestFailed      ProbeReason = "request_failed"
)

// ProbeAttribution limits what a probe outcome claims about the selected service rule.
type ProbeAttribution string

// Closed attribution levels preventing false equivalence claims.
const (
	AttributionExactService    ProbeAttribution = "exact_service"
	AttributionIPReflectorOnly ProbeAttribution = "ip_reflector_only"
	AttributionUnproven        ProbeAttribution = "unproven"
)

// DataplaneModelReader reads the UCI dataplane model for self-mark and DNS inbound lookup.
type DataplaneModelReader interface {
	Model(ctx context.Context) (dataplane.Model, error)
}

// ErrMethodUnavailable reports that no side-effect-free bound transport exists for the requested path.
var ErrMethodUnavailable = errors.New("probe method unavailable")

// RouteTransport opens TCP and UDP connections strictly bound to a chosen path ("direct"
// or a configured outbound tag) and must never fall back to direct when a routed path fails.
type RouteTransport interface {
	DialTCP(ctx context.Context, path string, cfg clashapi.ServiceRouteConfig, network, addr string) (net.Conn, ProbeMethod, error)
	DialUDP(ctx context.Context, path string, cfg clashapi.ServiceRouteConfig, addr string) (net.PacketConn, net.Addr, ProbeMethod, error)
}

// ServiceProbeRequest triggers explicit, user-initiated scoped network path checks.
type ServiceProbeRequest struct {
	Target ServiceTarget
	Direct bool `json:"direct,omitempty"`
}

// ServiceProbeResult is a single protocol measurement with explicit scope, target and method.
type ServiceProbeResult struct {
	Scope       ProbeScope       `json:"scope"`
	Protocol    ProbeProtocol    `json:"protocol"`
	Status      ProbeStatus      `json:"status"`
	Method      ProbeMethod      `json:"method"`
	Source      string           `json:"source"`
	Target      string           `json:"target,omitempty"`
	Path        string           `json:"path,omitempty"`
	Observed    string           `json:"observed,omitempty"`
	DelayMS     *int             `json:"delay_ms,omitempty"`
	Attribution ProbeAttribution `json:"attribution"`
	Reason      ProbeReason      `json:"reason,omitempty"`
	Detail      string           `json:"detail,omitempty"`
}

// ServiceProbeReport is the response of `POST /api/diag/service/probe`.
type ServiceProbeReport struct {
	Target       ServiceReport        `json:"target"`
	CheckedAt    string               `json:"checked_at,omitempty"`
	Probes       []ServiceProbeResult `json:"probes"`
	DirectProbes []ServiceProbeResult `json:"direct_probes,omitempty"`
}

// ProbeService runs scoped TCP/HTTPS, UDP/STUN, and DNS probes for a resolved applied rule.
// Direct comparison probes run only when req.Direct is true; routed failures never fall back to direct.
func (s *ServiceChecker) ProbeService(ctx context.Context, req ServiceProbeRequest) (ServiceProbeReport, error) {
	resolved, targetReport, err := s.resolveTarget(ctx, req.Target)
	if err != nil {
		return ServiceProbeReport{}, err
	}
	if targetReport.Status != TargetResolved || targetReport.Rule == nil {
		return ServiceProbeReport{
			Target: targetReport,
			Probes: []ServiceProbeResult{},
		}, nil
	}

	obs := s.observeRule(ctx, resolved.cfg, resolved.rule, targetReport.Rule)
	targetReport.Observations = &obs

	checkedAt := s.opts.Now().UTC().Format(time.RFC3339)
	pathUnavailableReason, pathUnavailableDetail := s.checkRoutedPathAvailability(ctx, resolved.cfg, targetReport.Rule)

	scope := ProbeScopeRouterRouted
	pathName := targetReport.Rule.Outbound
	if pathName == "direct" {
		scope = ProbeScopeRouterDirect
	}

	probeCtx, cancel := context.WithTimeout(ctx, s.opts.Timeout)
	defer cancel()

	var wg sync.WaitGroup
	probes := make([]ServiceProbeResult, 3)

	wg.Add(3)
	go func() {
		defer wg.Done()
		if pathUnavailableReason != "" {
			probes[0] = unavailableResult(scope, ProbeProtocolTCPHTTPS, s.opts.HTTPURL, pathName, pathUnavailableReason, pathUnavailableDetail)
			return
		}
		probes[0] = s.probeTCPHTTPS(probeCtx, scope, pathName, resolved.cfg)
	}()
	go func() {
		defer wg.Done()
		if pathUnavailableReason != "" {
			probes[1] = unavailableResult(scope, ProbeProtocolUDPSTUN, s.opts.STUNAddr, pathName, pathUnavailableReason, pathUnavailableDetail)
			return
		}
		probes[1] = s.probeUDPSTUN(probeCtx, scope, pathName, resolved.cfg)
	}()
	go func() {
		defer wg.Done()
		probes[2] = s.probeConfiguredDNS(probeCtx, scope, resolved, targetReport.Rule)
	}()

	var directProbes []ServiceProbeResult
	if req.Direct {
		directProbes = make([]ServiceProbeResult, 3)
		wg.Add(3)
		go func() {
			defer wg.Done()
			directProbes[0] = s.probeTCPHTTPS(probeCtx, ProbeScopeRouterDirect, "direct", resolved.cfg)
		}()
		go func() {
			defer wg.Done()
			directProbes[1] = s.probeUDPSTUN(probeCtx, ProbeScopeRouterDirect, "direct", resolved.cfg)
		}()
		go func() {
			defer wg.Done()
			directProbes[2] = s.probeDirectDNS(probeCtx, resolved.cfg)
		}()
	}

	wg.Wait()

	return ServiceProbeReport{
		Target:       targetReport,
		CheckedAt:    checkedAt,
		Probes:       probes,
		DirectProbes: directProbes,
	}, nil
}

func unavailableResult(
	scope ProbeScope,
	proto ProbeProtocol,
	target, path string,
	reason ProbeReason,
	detail string,
) ServiceProbeResult {
	status := ProbeStatusUnknown
	if reason == ProbeReasonBlockedRoute || reason == ProbeReasonProxyUnavailable || reason == ProbeReasonProxyMissing {
		status = ProbeStatusUnavailable
	}

	return ServiceProbeResult{
		Scope:       scope,
		Protocol:    proto,
		Status:      status,
		Method:      ProbeMethodNone,
		Source:      "router",
		Target:      target,
		Path:        path,
		Attribution: AttributionUnproven,
		Reason:      reason,
		Detail:      detail,
	}
}

func (s *ServiceChecker) checkRoutedPathAvailability(
	ctx context.Context,
	cfg clashapi.ServiceRouteConfig,
	ruleCtx *ServiceRuleContext,
) (ProbeReason, string) {
	if ruleCtx.Action != "route" || ruleCtx.Outbound == "" {
		return ProbeReasonUnsupported, ruleCtx.Action
	}
	if ruleCtx.Outbound == "block" || ruleCtx.OutboundType == "block" {
		return ProbeReasonBlockedRoute, ruleCtx.Outbound
	}
	if ruleCtx.Outbound == "direct" {
		return "", ""
	}
	if _, ok := cfg.Outbounds[ruleCtx.Outbound]; !ok {
		return ProbeReasonProxyMissing, ruleCtx.Outbound
	}

	if s.verifier != nil {
		var snapshotRaw json.RawMessage
		verified, err := s.verifier.VerifiedSnapshot(ctx, func(callCtx context.Context, src RuntimeSource, _ string) error {
			raw, snapErr := src.Snapshot(callCtx, "/proxies")
			if snapErr != nil {
				return snapErr
			}
			snapshotRaw = raw
			return nil
		})
		if err == nil && verified && len(snapshotRaw) > 0 {
			var proxies struct {
				Proxies map[string]json.RawMessage `json:"proxies"`
			}
			if json.Unmarshal(snapshotRaw, &proxies) == nil {
				if _, ok := proxies.Proxies[ruleCtx.Outbound]; !ok {
					return ProbeReasonProxyMissing, ruleCtx.Outbound
				}
			}
		}
	}

	return "", ""
}

func (s *ServiceChecker) probeTCPHTTPS(
	ctx context.Context,
	scope ProbeScope,
	pathName string,
	cfg clashapi.ServiceRouteConfig,
) ServiceProbeResult {
	targetURL := strings.TrimSpace(s.opts.HTTPURL)
	if targetURL == "" {
		return ServiceProbeResult{
			Scope:       scope,
			Protocol:    ProbeProtocolTCPHTTPS,
			Status:      ProbeStatusUnknown,
			Method:      ProbeMethodNone,
			Source:      "router",
			Path:        pathName,
			Attribution: AttributionUnproven,
			Reason:      ProbeReasonTargetUnset,
		}
	}

	parsed, err := url.Parse(targetURL)
	if err != nil || parsed.Host == "" {
		return ServiceProbeResult{
			Scope:       scope,
			Protocol:    ProbeProtocolTCPHTTPS,
			Status:      ProbeStatusUnknown,
			Method:      ProbeMethodNone,
			Source:      "router",
			Target:      targetURL,
			Path:        pathName,
			Attribution: AttributionUnproven,
			Reason:      ProbeReasonRequestFailed,
			Detail:      "invalid HTTP probe URL",
		}
	}

	usedMethod := ProbeMethodNone
	transport := &http.Transport{
		DisableKeepAlives: true,
		TLSClientConfig:   s.opts.TLSConfig,
		DialContext: func(dialCtx context.Context, network, addr string) (net.Conn, error) {
			conn, method, dialErr := s.opts.Transport.DialTCP(dialCtx, pathName, cfg, network, addr)
			if method != "" {
				usedMethod = method
			}
			return conn, dialErr
		},
	}
	client := &http.Client{
		Transport: transport,
		Timeout:   s.opts.Timeout,
	}
	defer transport.CloseIdleConnections()

	req, err := http.NewRequestWithContext(ctx, http.MethodGet, targetURL, nil)
	if err != nil {
		return ServiceProbeResult{
			Scope:       scope,
			Protocol:    ProbeProtocolTCPHTTPS,
			Status:      ProbeStatusUnknown,
			Method:      ProbeMethodNone,
			Source:      "router",
			Target:      targetURL,
			Path:        pathName,
			Attribution: AttributionUnproven,
			Reason:      ProbeReasonRequestFailed,
			Detail:      clamp(locale.Message(s.opts.Lang, err)),
		}
	}

	started := time.Now()
	resp, err := client.Do(req)
	if err != nil {
		return s.failedProbeResult(scope, ProbeProtocolTCPHTTPS, usedMethod, targetURL, pathName, err)
	}
	defer func() { _ = resp.Body.Close() }()

	if resp.StatusCode < http.StatusOK || resp.StatusCode >= http.StatusMultipleChoices {
		return ServiceProbeResult{
			Scope:       scope,
			Protocol:    ProbeProtocolTCPHTTPS,
			Status:      ProbeStatusUnknown,
			Method:      nonEmptyMethod(usedMethod),
			Source:      "router",
			Target:      targetURL,
			Path:        pathName,
			Attribution: AttributionUnproven,
			Reason:      ProbeReasonRequestFailed,
			Detail:      resp.Status,
		}
	}

	bodyBytes, err := io.ReadAll(io.LimitReader(resp.Body, 512))
	if err != nil {
		return s.failedProbeResult(scope, ProbeProtocolTCPHTTPS, usedMethod, targetURL, pathName, err)
	}

	observed := parseReflectedHTTPAddress(bodyBytes)
	if observed == "" {
		observed = resp.Status
	}
	delayMS := int(time.Since(started) / time.Millisecond)

	return ServiceProbeResult{
		Scope:       scope,
		Protocol:    ProbeProtocolTCPHTTPS,
		Status:      ProbeStatusObserved,
		Method:      nonEmptyMethod(usedMethod),
		Source:      "router",
		Target:      targetURL,
		Path:        pathName,
		Observed:    observed,
		DelayMS:     &delayMS,
		Attribution: AttributionIPReflectorOnly,
	}
}

func parseReflectedHTTPAddress(body []byte) string {
	trimmed := strings.TrimSpace(string(body))
	if trimmed == "" {
		return ""
	}
	if strings.HasPrefix(trimmed, "{") {
		var payload struct {
			IP string `json:"ip"`
		}
		if json.Unmarshal(body, &payload) == nil && payload.IP != "" {
			return payload.IP
		}
	}
	return clamp(trimmed)
}

func (s *ServiceChecker) probeUDPSTUN(
	ctx context.Context,
	scope ProbeScope,
	pathName string,
	cfg clashapi.ServiceRouteConfig,
) ServiceProbeResult {
	stunAddr := strings.TrimSpace(s.opts.STUNAddr)
	if stunAddr == "" {
		return ServiceProbeResult{
			Scope:       scope,
			Protocol:    ProbeProtocolUDPSTUN,
			Status:      ProbeStatusUnknown,
			Method:      ProbeMethodNone,
			Source:      "router",
			Path:        pathName,
			Attribution: AttributionUnproven,
			Reason:      ProbeReasonTargetUnset,
		}
	}

	pc, remoteAddr, method, err := s.opts.Transport.DialUDP(ctx, pathName, cfg, stunAddr)
	if err != nil {
		return s.failedProbeResult(scope, ProbeProtocolUDPSTUN, method, stunAddr, pathName, err)
	}
	defer func() { _ = pc.Close() }()

	if deadline, ok := ctx.Deadline(); ok {
		_ = pc.SetDeadline(deadline)
	}

	pkt, tx, err := buildSTUNBindingRequest()
	if err != nil {
		return s.failedProbeResult(scope, ProbeProtocolUDPSTUN, method, stunAddr, pathName, err)
	}

	started := time.Now()
	if _, err := pc.WriteTo(pkt, remoteAddr); err != nil {
		return s.failedProbeResult(scope, ProbeProtocolUDPSTUN, method, stunAddr, pathName, err)
	}

	buf := make([]byte, 1500)
	n, _, err := pc.ReadFrom(buf)
	if err != nil {
		return s.failedProbeResult(scope, ProbeProtocolUDPSTUN, method, stunAddr, pathName, err)
	}

	observed, err := parseSTUNBindingResponse(buf[:n], tx)
	if err != nil {
		return ServiceProbeResult{
			Scope:       scope,
			Protocol:    ProbeProtocolUDPSTUN,
			Status:      ProbeStatusUnknown,
			Method:      nonEmptyMethod(method),
			Source:      "router",
			Target:      stunAddr,
			Path:        pathName,
			Attribution: AttributionUnproven,
			Reason:      ProbeReasonRequestFailed,
			Detail:      clamp(locale.Message(s.opts.Lang, err)),
		}
	}

	delayMS := int(time.Since(started) / time.Millisecond)

	return ServiceProbeResult{
		Scope:       scope,
		Protocol:    ProbeProtocolUDPSTUN,
		Status:      ProbeStatusObserved,
		Method:      nonEmptyMethod(method),
		Source:      "router",
		Target:      stunAddr,
		Path:        pathName,
		Observed:    observed,
		DelayMS:     &delayMS,
		Attribution: AttributionIPReflectorOnly,
	}
}

func (s *ServiceChecker) probeConfiguredDNS(
	ctx context.Context,
	scope ProbeScope,
	resolved resolvedServiceTarget,
	ruleCtx *ServiceRuleContext,
) ServiceProbeResult {
	domain := strings.TrimSpace(s.opts.DNSDomain)
	if domain == "" {
		return ServiceProbeResult{
			Scope:       scope,
			Protocol:    ProbeProtocolDNS,
			Status:      ProbeStatusUnknown,
			Method:      ProbeMethodNone,
			Source:      "router",
			Path:        ruleCtx.DNSServer,
			Attribution: AttributionUnproven,
			Reason:      ProbeReasonTargetUnset,
		}
	}

	// If an independent DoH server is explicitly configured with a bound detour path,
	// query it directly through that detour first so proxy DoH failures are never masked.
	if dohURL, detourPath, ok := findDoHServer(resolved.cfg, ruleCtx.DNSServer); ok {
		if detourPath == "" {
			detourPath = "direct"
		}
		res := s.queryDoH(ctx, scope, detourPath, resolved.cfg, dohURL, domain, ProbeMethodIndependentDoH)
		if res.Reason != ProbeReasonMethodUnavailable {
			return res
		}
	}

	// Fall back only to observing the router's own configured dns-in inbound if available.
	return s.queryRouterResolver(ctx, scope, resolved.data, ruleCtx, domain)
}

func (s *ServiceChecker) probeDirectDNS(ctx context.Context, cfg clashapi.ServiceRouteConfig) ServiceProbeResult {
	domain := strings.TrimSpace(s.opts.DNSDomain)
	if domain == "" {
		return ServiceProbeResult{
			Scope:       ProbeScopeRouterDirect,
			Protocol:    ProbeProtocolDNS,
			Status:      ProbeStatusUnknown,
			Method:      ProbeMethodNone,
			Source:      "router",
			Path:        "direct",
			Attribution: AttributionUnproven,
			Reason:      ProbeReasonTargetUnset,
		}
	}

	wanTarget := strings.TrimSpace(s.opts.WANResolver)
	if wanTarget == "" {
		return ServiceProbeResult{
			Scope:       ProbeScopeRouterDirect,
			Protocol:    ProbeProtocolDNS,
			Status:      ProbeStatusUnknown,
			Method:      ProbeMethodNone,
			Source:      "router",
			Path:        "direct",
			Attribution: AttributionUnproven,
			Reason:      ProbeReasonTargetUnset,
		}
	}

	if strings.HasPrefix(wanTarget, "https://") {
		return s.queryDoH(ctx, ProbeScopeRouterDirect, "direct", cfg, wanTarget, domain, ProbeMethodWANObservation)
	}

	pc, remoteAddr, method, err := s.opts.Transport.DialUDP(ctx, "direct", cfg, wanTarget)
	if err != nil {
		return s.failedProbeResult(ProbeScopeRouterDirect, ProbeProtocolDNS, method, domain+" via "+wanTarget, "direct", err)
	}
	defer func() { _ = pc.Close() }()

	if deadline, ok := ctx.Deadline(); ok {
		_ = pc.SetDeadline(deadline)
	}

	wire, id, err := buildDNSQuery(domain)
	if err != nil {
		return s.failedProbeResult(ProbeScopeRouterDirect, ProbeProtocolDNS, method, domain+" via "+wanTarget, "direct", err)
	}

	started := time.Now()
	if _, err := pc.WriteTo(wire, remoteAddr); err != nil {
		return s.failedProbeResult(ProbeScopeRouterDirect, ProbeProtocolDNS, method, domain+" via "+wanTarget, "direct", err)
	}

	buf := make([]byte, 1500)
	n, _, err := pc.ReadFrom(buf)
	if err != nil {
		return s.failedProbeResult(ProbeScopeRouterDirect, ProbeProtocolDNS, method, domain+" via "+wanTarget, "direct", err)
	}

	ips, err := parseDNSResponse(buf[:n], id)
	if err != nil {
		return ServiceProbeResult{
			Scope:       ProbeScopeRouterDirect,
			Protocol:    ProbeProtocolDNS,
			Status:      ProbeStatusUnknown,
			Method:      ProbeMethodWANObservation,
			Source:      "router",
			Target:      domain + " via " + wanTarget,
			Path:        "direct",
			Attribution: AttributionUnproven,
			Reason:      ProbeReasonRequestFailed,
			Detail:      clamp(locale.Message(s.opts.Lang, err)),
		}
	}

	delayMS := int(time.Since(started) / time.Millisecond)

	return ServiceProbeResult{
		Scope:       ProbeScopeRouterDirect,
		Protocol:    ProbeProtocolDNS,
		Status:      ProbeStatusObserved,
		Method:      ProbeMethodWANObservation,
		Source:      "router",
		Target:      domain + " via " + wanTarget,
		Path:        "direct",
		Observed:    strings.Join(ips, ", "),
		DelayMS:     &delayMS,
		Attribution: AttributionIPReflectorOnly,
	}
}

func (s *ServiceChecker) queryRouterResolver(
	ctx context.Context,
	scope ProbeScope,
	cfgBytes []byte,
	ruleCtx *ServiceRuleContext,
	domain string,
) ServiceProbeResult {
	pathLabel := "dns-in"
	if ruleCtx.DNSServer != "" {
		pathLabel = ruleCtx.DNSServer
	}

	if s.opts.Plane == nil {
		return ServiceProbeResult{
			Scope:       scope,
			Protocol:    ProbeProtocolDNS,
			Status:      ProbeStatusUnknown,
			Method:      ProbeMethodNone,
			Source:      "router",
			Target:      domain,
			Path:        pathLabel,
			Attribution: AttributionUnproven,
			Reason:      ProbeReasonModelUnavailable,
		}
	}

	model, err := s.opts.Plane.Model(ctx)
	if err != nil {
		return ServiceProbeResult{
			Scope:       scope,
			Protocol:    ProbeProtocolDNS,
			Status:      ProbeStatusUnknown,
			Method:      ProbeMethodNone,
			Source:      "router",
			Target:      domain,
			Path:        pathLabel,
			Attribution: AttributionUnproven,
			Reason:      ProbeReasonModelUnavailable,
			Detail:      clamp(locale.Message(s.opts.Lang, err)),
		}
	}

	in, found, err := clashapi.ReadDNSInbound(cfgBytes, model.DNSPort)
	if err != nil || !found {
		return ServiceProbeResult{
			Scope:       scope,
			Protocol:    ProbeProtocolDNS,
			Status:      ProbeStatusUnknown,
			Method:      ProbeMethodNone,
			Source:      "router",
			Target:      domain,
			Path:        pathLabel,
			Attribution: AttributionUnproven,
			Reason:      ProbeReasonNoDNSInbound,
		}
	}

	network := "udp"
	if in.Network != "" {
		network = in.Network
	}

	wire, id, err := buildDNSQuery(domain)
	if err != nil {
		return s.failedProbeResult(scope, ProbeProtocolDNS, ProbeMethodRouterResolver, domain+" via "+in.Address, pathLabel, err)
	}

	dialer := &net.Dialer{Timeout: s.opts.Timeout}
	conn, err := dialer.DialContext(ctx, network, in.Address)
	if err != nil {
		return s.failedProbeResult(scope, ProbeProtocolDNS, ProbeMethodRouterResolver, domain+" via "+in.Address, pathLabel, err)
	}
	defer func() { _ = conn.Close() }()

	if deadline, ok := ctx.Deadline(); ok {
		_ = conn.SetDeadline(deadline)
	}

	started := time.Now()
	if _, err := conn.Write(wire); err != nil {
		return s.failedProbeResult(scope, ProbeProtocolDNS, ProbeMethodRouterResolver, domain+" via "+in.Address, pathLabel, err)
	}

	buf := make([]byte, 1500)
	n, err := conn.Read(buf)
	if err != nil {
		return s.failedProbeResult(scope, ProbeProtocolDNS, ProbeMethodRouterResolver, domain+" via "+in.Address, pathLabel, err)
	}

	ips, err := parseDNSResponse(buf[:n], id)
	if err != nil {
		return ServiceProbeResult{
			Scope:       scope,
			Protocol:    ProbeProtocolDNS,
			Status:      ProbeStatusUnknown,
			Method:      ProbeMethodRouterResolver,
			Source:      "router",
			Target:      domain + " via " + in.Address,
			Path:        pathLabel,
			Attribution: AttributionUnproven,
			Reason:      ProbeReasonRequestFailed,
			Detail:      clamp(locale.Message(s.opts.Lang, err)),
		}
	}

	delayMS := int(time.Since(started) / time.Millisecond)

	return ServiceProbeResult{
		Scope:       scope,
		Protocol:    ProbeProtocolDNS,
		Status:      ProbeStatusObserved,
		Method:      ProbeMethodRouterResolver,
		Source:      "router",
		Target:      domain + " via " + in.Address,
		Path:        pathLabel,
		Observed:    strings.Join(ips, ", "),
		DelayMS:     &delayMS,
		Attribution: AttributionIPReflectorOnly,
	}
}

func findDoHServer(cfg clashapi.ServiceRouteConfig, tag string) (string, string, bool) {
	return findDoHServerVisited(cfg, tag, nil)
}

func findDoHServerVisited(cfg clashapi.ServiceRouteConfig, tag string, visited []string) (string, string, bool) {
	if tag == "" || slices.Contains(visited, tag) {
		return "", "", false
	}

	srv, ok := cfg.DNSServers[tag]
	if !ok {
		return "", "", false
	}
	if srv.Type == "https" && srv.Server != "" {
		if strings.HasPrefix(srv.Server, "https://") {
			return srv.Server, srv.Detour, true
		}
		path := srv.Path
		if path == "" {
			path = "/dns-query"
		}
		if !strings.HasPrefix(path, "/") {
			path = "/" + path
		}
		host := srv.Server
		if srv.ServerPort > 0 && srv.ServerPort != 443 {
			host = net.JoinHostPort(host, strconv.Itoa(srv.ServerPort))
		}
		return "https://" + host + path, srv.Detour, true
	}

	visited = append(visited, tag)
	for _, sub := range srv.Servers {
		if u, detour, found := findDoHServerVisited(cfg, sub, visited); found {
			return u, detour, true
		}
	}
	return "", "", false
}

func (s *ServiceChecker) queryDoH(
	ctx context.Context,
	scope ProbeScope,
	pathName string,
	cfg clashapi.ServiceRouteConfig,
	dohURL, domain string,
	fixedMethod ProbeMethod,
) ServiceProbeResult {
	wire, id, err := buildDNSQuery(domain)
	if err != nil {
		return s.failedProbeResult(scope, ProbeProtocolDNS, fixedMethod, domain+" via "+dohURL, pathName, err)
	}

	transport := &http.Transport{
		DisableKeepAlives: true,
		TLSClientConfig:   s.opts.TLSConfig,
		DialContext: func(dialCtx context.Context, network, addr string) (net.Conn, error) {
			conn, _, dialErr := s.opts.Transport.DialTCP(dialCtx, pathName, cfg, network, addr)
			return conn, dialErr
		},
	}
	defer transport.CloseIdleConnections()

	client := &http.Client{Transport: transport, Timeout: s.opts.Timeout}
	req, err := http.NewRequestWithContext(ctx, http.MethodPost, dohURL, bytes.NewReader(wire))
	if err != nil {
		return s.failedProbeResult(scope, ProbeProtocolDNS, fixedMethod, domain+" via "+dohURL, pathName, err)
	}
	req.Header.Set("Content-Type", "application/dns-message")
	req.Header.Set("Accept", "application/dns-message")

	started := time.Now()
	resp, err := client.Do(req)
	if err != nil {
		return s.failedProbeResult(scope, ProbeProtocolDNS, fixedMethod, domain+" via "+dohURL, pathName, err)
	}
	defer func() { _ = resp.Body.Close() }()

	if resp.StatusCode != http.StatusOK {
		return ServiceProbeResult{
			Scope:       scope,
			Protocol:    ProbeProtocolDNS,
			Status:      ProbeStatusUnknown,
			Method:      fixedMethod,
			Source:      "router",
			Target:      domain + " via " + dohURL,
			Path:        pathName,
			Attribution: AttributionUnproven,
			Reason:      ProbeReasonRequestFailed,
			Detail:      resp.Status,
		}
	}

	body, err := io.ReadAll(io.LimitReader(resp.Body, 4096))
	if err != nil {
		return s.failedProbeResult(scope, ProbeProtocolDNS, fixedMethod, domain+" via "+dohURL, pathName, err)
	}

	ips, err := parseDNSResponse(body, id)
	if err != nil {
		return ServiceProbeResult{
			Scope:       scope,
			Protocol:    ProbeProtocolDNS,
			Status:      ProbeStatusUnknown,
			Method:      fixedMethod,
			Source:      "router",
			Target:      domain + " via " + dohURL,
			Path:        pathName,
			Attribution: AttributionUnproven,
			Reason:      ProbeReasonRequestFailed,
			Detail:      clamp(locale.Message(s.opts.Lang, err)),
		}
	}

	delayMS := int(time.Since(started) / time.Millisecond)

	return ServiceProbeResult{
		Scope:       scope,
		Protocol:    ProbeProtocolDNS,
		Status:      ProbeStatusObserved,
		Method:      fixedMethod,
		Source:      "router",
		Target:      domain + " via " + dohURL,
		Path:        pathName,
		Observed:    strings.Join(ips, ", "),
		DelayMS:     &delayMS,
		Attribution: AttributionIPReflectorOnly,
	}
}

func (s *ServiceChecker) failedProbeResult(
	scope ProbeScope,
	proto ProbeProtocol,
	method ProbeMethod,
	target, pathName string,
	err error,
) ServiceProbeResult {
	reason := classifyProbeError(err)
	status := ProbeStatusUnknown
	if reason == ProbeReasonProxyUnavailable || reason == ProbeReasonProxyMissing || reason == ProbeReasonBlockedRoute {
		status = ProbeStatusUnavailable
	}
	if reason == ProbeReasonMethodUnavailable && method == "" {
		method = ProbeMethodNone
	}

	return ServiceProbeResult{
		Scope:       scope,
		Protocol:    proto,
		Status:      status,
		Method:      nonEmptyMethod(method),
		Source:      "router",
		Target:      target,
		Path:        pathName,
		Attribution: AttributionUnproven,
		Reason:      reason,
		Detail:      clamp(locale.Message(s.opts.Lang, err)),
	}
}

func classifyProbeError(err error) ProbeReason {
	if errors.Is(err, ErrMethodUnavailable) {
		return ProbeReasonMethodUnavailable
	}
	var pe probeError
	if errors.As(err, &pe) && pe.reason != "" {
		return pe.reason
	}
	if errors.Is(err, context.DeadlineExceeded) {
		return ProbeReasonTimeout
	}
	var netErr net.Error
	if errors.As(err, &netErr) && netErr.Timeout() {
		return ProbeReasonTimeout
	}
	return ProbeReasonRequestFailed
}

func nonEmptyMethod(method ProbeMethod) ProbeMethod {
	if method == "" {
		return ProbeMethodNone
	}
	return method
}
