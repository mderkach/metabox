import type { ReportWire, ServiceProbeReportWire, ServiceProbeResultWire, ServiceReportWire } from '../api/Diag.schema';

export interface ServiceMockConfig {
  outbounds?: readonly { tag?: string; type?: string }[];
  route?: { rules?: readonly Record<string, unknown>[] };
  dns?: {
    servers?: readonly { tag?: string; type?: string; detour?: string }[];
    rules?: readonly Record<string, unknown>[];
  };
}

const DEFAULT_MOCK_ETAG = '"mock-stand"';

/** Interception taken: no chains, the redirect port is closed, DNS and outbounds are fine. */
export const DIAG_REPORT_FIXTURE: ReportWire = {
  checks: [
    {
      name: 'redirect_port',
      status: 'fail',
      reason: 'not_listening',
      detail: 'dial tcp 127.0.0.1:5331: connection refused',
    },
    { name: 'tproxy_port', status: 'ok' },
    { name: 'dns_port', status: 'ok' },
    { name: 'dns_probe', status: 'ok' },
    {
      name: 'nft_chains',
      status: 'fail',
      reason: 'chains_missing',
      missing: ['metabox_prerouting', 'metabox_output'],
    },
    { name: 'routing_setup', status: 'fail', reason: 'local_route_missing' },
    { name: 'proxy', status: 'ok', delay_ms: 182 },
    { name: 'direct', status: 'skipped', reason: 'unsupported' },
  ],
};

function normalizeRuleSets(value: unknown): string[] {
  if (typeof value === 'string' && value !== '') return [value];
  if (Array.isArray(value)) return value.filter((item): item is string => typeof item === 'string' && item !== '');

  return [];
}

function resolveAction(rule: Record<string, unknown>, outbound: string): string {
  if (typeof rule.action === 'string') return rule.action;
  return outbound !== '' ? 'route' : '';
}

/** Resolves service-rule queries against a supplied applied config fixture. */
export function createMockServiceReport(
  url: URL,
  { config = {}, etag: currentEtag = DEFAULT_MOCK_ETAG }: { config?: ServiceMockConfig; etag?: string } = {}
): ServiceReportWire {
  const etag = url.searchParams.get('etag') ?? '';
  const service = url.searchParams.get('service') ?? '';
  const rawIndex = url.searchParams.get('index');
  const draft = url.searchParams.get('draft') === 'true' || url.searchParams.get('draft') === '1';

  if (draft) {
    return { status: 'draft_only', reason: 'draft_only', current_etag: currentEtag };
  }

  if (etag !== '' && etag !== currentEtag) {
    return { status: 'stale', reason: 'revision_changed', current_etag: currentEtag };
  }

  const rules = config.route?.rules ?? [];
  let index = rawIndex === null || rawIndex === '' ? -1 : Number.parseInt(rawIndex, 10);

  if (rawIndex === null || rawIndex === '') {
    if (service === '') {
      return { status: 'missing', reason: 'target_missing', current_etag: currentEtag };
    }
    const matchingIndices = rules
      .map((rule, i) => (normalizeRuleSets(rule.rule_set).includes(service) ? i : -1))
      .filter((i) => i >= 0);

    if (matchingIndices.length === 0) {
      return { status: 'missing', reason: 'service_not_found', current_etag: currentEtag };
    }
    if (matchingIndices.length > 1) {
      return { status: 'ambiguous', reason: 'multiple_rules', current_etag: currentEtag };
    }
    index = matchingIndices[0];
  }

  if (!Number.isInteger(index) || index < 0 || index >= rules.length) {
    return { status: 'missing', reason: 'rule_out_of_range', current_etag: currentEtag };
  }

  const rule = rules[index];
  const services = normalizeRuleSets(rule.rule_set);
  if (services.length === 0) {
    return { status: 'missing', reason: 'not_service_rule', current_etag: currentEtag };
  }
  if (service !== '' && !services.includes(service)) {
    return {
      status: etag === '' ? 'stale' : 'missing',
      reason: etag === '' ? 'rule_changed' : 'service_mismatch',
      current_etag: currentEtag,
    };
  }

  const outbound = typeof rule.outbound === 'string' ? rule.outbound : '';
  const action = resolveAction(rule, outbound);
  const outboundNode = config.outbounds?.find((item) => item.tag === outbound);
  const outboundType = outboundNode?.type ?? (outbound === 'direct' || outbound === 'block' ? outbound : undefined);
  const matchingDnsRule = (config.dns?.rules ?? []).find((dnsRule) =>
    normalizeRuleSets(dnsRule.rule_set).some((tag) => services.includes(tag))
  );
  const dnsServerTag = typeof matchingDnsRule?.server === 'string' ? matchingDnsRule.server : undefined;
  const dnsServer = config.dns?.servers?.find((srv) => srv.tag === dnsServerTag);
  const detour = typeof dnsServer?.detour === 'string' ? dnsServer.detour : undefined;

  return {
    status: 'resolved',
    current_etag: currentEtag,
    rule: {
      index,
      etag: currentEtag,
      services,
      action,
      ...(outbound !== '' ? { outbound } : {}),
      ...(outboundType !== undefined ? { outbound_type: outboundType } : {}),
      ...(outbound === 'proxy' ? { active_node: 'hk-01' } : {}),
      ...(dnsServer?.tag !== undefined ? { dns_server: dnsServer.tag } : {}),
      ...(dnsServer?.type !== undefined ? { dns_server_type: dnsServer.type } : {}),
      ...(detour !== undefined ? { dns_detour: detour } : {}),
    },
    observations:
      services.includes('google-ip') || services.includes('youtube')
        ? {
            status: 'matched',
            observed_at: '2026-11-30T12:00:00Z',
            runtime_rule: `rule_set=${services[0]} => ${action}(${outbound})`,
            matches: [
              {
                connection_id: 'svc-obs-1',
                host: 'video.example.com:443',
                network: 'tcp',
                source_ip: '192.168.1.25',
                device_name: 'Living Room TV',
                rule: `rule_set=${services[0]} => ${action}(${outbound})`,
                action: `${action}(${outbound})`,
                chain: outbound === 'direct' ? ['direct'] : ['hk-01', outbound],
                observed_outbound: outbound === 'direct' ? 'direct' : 'hk-01',
                started_at: '2026-11-30T11:59:10Z',
                upload: 1200,
                download: 45000,
              },
            ],
          }
        : {
            status: 'none',
            observed_at: '2026-11-30T12:00:00Z',
            runtime_rule: outbound !== '' ? `rule_set=${services[0]} => ${action}(${outbound})` : action,
            matches: [],
          },
  };
}

export interface ServiceProbeBody {
  etag?: string;
  index?: number;
  service?: string;
  draft?: boolean;
  direct?: boolean;
}

/** Simulates scoped TCP/HTTPS, UDP/STUN, DNS and explicit direct comparison probes on the mock stand. */
export function createMockServiceProbeReport(
  body: ServiceProbeBody,
  { config = {}, etag = DEFAULT_MOCK_ETAG }: { config?: ServiceMockConfig; etag?: string } = {}
): ServiceProbeReportWire {
  const url = new URL('http://localhost/api/diag/service');
  if (body.etag !== undefined && body.etag !== '') url.searchParams.set('etag', body.etag);
  if (body.index !== undefined) url.searchParams.set('index', String(body.index));
  if (body.service !== undefined && body.service !== '') url.searchParams.set('service', body.service);
  if (body.draft === true) url.searchParams.set('draft', 'true');

  const target = createMockServiceReport(url, { config, etag });
  if (target.status !== 'resolved' || target.rule === undefined) {
    return { target, probes: [] };
  }

  const rule = target.rule;
  const pathName = rule.outbound ?? rule.action;
  const scope = pathName === 'direct' ? 'router_direct' : 'router_routed';
  const probes: ServiceProbeResultWire[] = [];

  if (pathName === 'block' || rule.action !== 'route') {
    probes.push(
      {
        scope,
        protocol: 'tcp_https',
        status: pathName === 'block' ? 'unavailable' : 'unknown',
        method: 'none',
        source: 'router',
        target: 'https://api.ipify.org',
        path: pathName,
        attribution: 'unproven',
        reason: pathName === 'block' ? 'blocked_route' : 'unsupported',
      },
      {
        scope,
        protocol: 'udp_stun',
        status: pathName === 'block' ? 'unavailable' : 'unknown',
        method: 'none',
        source: 'router',
        target: 'stun.l.google.com:19302',
        path: pathName,
        attribution: 'unproven',
        reason: pathName === 'block' ? 'blocked_route' : 'unsupported',
      },
      {
        scope,
        protocol: 'dns',
        status: 'observed',
        method: 'router_resolver',
        source: 'router',
        target: 'cloudflare.com via 127.0.0.1:5353',
        path: rule.dns_server ?? 'dns-in',
        observed: '198.51.100.1',
        delay_ms: 14,
        attribution: 'ip_reflector_only',
      }
    );
  } else if (pathName === 'direct') {
    probes.push(
      {
        scope: 'router_direct',
        protocol: 'tcp_https',
        status: 'observed',
        method: 'direct_socket_mark',
        source: 'router',
        target: 'https://api.ipify.org',
        path: 'direct',
        observed: '198.51.100.2',
        delay_ms: 41,
        attribution: 'ip_reflector_only',
      },
      {
        scope: 'router_direct',
        protocol: 'udp_stun',
        status: 'observed',
        method: 'direct_socket_mark',
        source: 'router',
        target: 'stun.l.google.com:19302',
        path: 'direct',
        observed: '198.51.100.2:41200',
        delay_ms: 36,
        attribution: 'ip_reflector_only',
      },
      {
        scope: 'router_direct',
        protocol: 'dns',
        status: 'observed',
        method: 'router_resolver',
        source: 'router',
        target: 'cloudflare.com via 127.0.0.1:5353',
        path: rule.dns_server ?? 'dns-in',
        observed: '198.51.100.1',
        delay_ms: 14,
        attribution: 'ip_reflector_only',
      }
    );
  } else {
    probes.push(
      {
        scope: 'router_routed',
        protocol: 'tcp_https',
        status: 'unknown',
        method: 'none',
        source: 'router',
        target: 'https://api.ipify.org',
        path: pathName,
        attribution: 'unproven',
        reason: 'method_unavailable',
      },
      {
        scope: 'router_routed',
        protocol: 'udp_stun',
        status: 'unknown',
        method: 'none',
        source: 'router',
        target: 'stun.l.google.com:19302',
        path: pathName,
        attribution: 'unproven',
        reason: 'method_unavailable',
      },
      {
        scope: 'router_routed',
        protocol: 'dns',
        status: 'observed',
        method: rule.dns_server_type === 'https' ? 'independent_doh' : 'router_resolver',
        source: 'router',
        target: 'cloudflare.com via 127.0.0.1:5353',
        path: rule.dns_detour ?? rule.dns_server ?? 'dns-in',
        observed: '203.0.113.53',
        delay_ms: 48,
        attribution: 'ip_reflector_only',
      }
    );
  }

  const directProbes: ServiceProbeResultWire[] | undefined =
    body.direct === true
      ? [
          {
            scope: 'router_direct',
            protocol: 'tcp_https',
            status: 'observed',
            method: 'direct_socket_mark',
            source: 'router',
            target: 'https://api.ipify.org',
            path: 'direct',
            observed: '198.51.100.2',
            delay_ms: 39,
            attribution: 'ip_reflector_only',
          },
          {
            scope: 'router_direct',
            protocol: 'udp_stun',
            status: 'observed',
            method: 'direct_socket_mark',
            source: 'router',
            target: 'stun.l.google.com:19302',
            path: 'direct',
            observed: '198.51.100.2:41200',
            delay_ms: 35,
            attribution: 'ip_reflector_only',
          },
          {
            scope: 'router_direct',
            protocol: 'dns',
            status: 'observed',
            method: 'wan_observation',
            source: 'router',
            target: 'cloudflare.com via 1.1.1.1:53',
            path: 'direct',
            observed: '198.51.100.9',
            delay_ms: 21,
            attribution: 'ip_reflector_only',
          },
        ]
      : undefined;

  return {
    target,
    checked_at: '2026-11-30T12:00:05Z',
    probes,
    ...(directProbes !== undefined ? { direct_probes: directProbes } : {}),
  };
}
