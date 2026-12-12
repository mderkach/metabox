import type { DiagnosticBundleWire, DiagnosticTraceEntryWire, DiagnosticTraceStatusWire } from '../api/Diag.schema';

export const DIAGNOSTIC_TRACE_IDLE_FIXTURE: DiagnosticTraceStatusWire = {
  state: 'idle',
  entry_count: 0,
  byte_size: 0,
  max_entries: 2000,
  max_bytes: 524_288,
  truncated: false,
  dropped_entries: 0,
};

export const DIAGNOSTIC_TRACE_CAPTURED_ENTRIES: DiagnosticTraceEntryWire[] = [
  {
    time: '2026-04-01T10:00:01.100Z',
    source: 'core',
    level: 'debug',
    message: 'inbound/tproxy[tproxy-in]: accepted tcp 192.168.1.40:51234 -> example.com:443',
  },
  {
    time: '2026-04-01T10:00:01.120Z',
    source: 'core',
    level: 'debug',
    message: 'router: match[0] rule_set=youtube => proxy-select (https://sub.example/••••••)',
  },
  {
    time: '2026-04-01T10:00:01.200Z',
    source: 'daemon',
    level: 'debug',
    message: 'diag trace sample recorded source=daemon',
  },
];

export const DIAGNOSTIC_TRACE_CAPTURED_FIXTURE: DiagnosticTraceStatusWire = {
  state: 'captured',
  duration_seconds: 60,
  elapsed_seconds: 12,
  remaining_seconds: 0,
  started_at: '2026-04-01T10:00:00Z',
  stopped_at: '2026-04-01T10:00:12Z',
  entry_count: DIAGNOSTIC_TRACE_CAPTURED_ENTRIES.length,
  byte_size: 248,
  max_entries: 2000,
  max_bytes: 524_288,
  truncated: false,
  dropped_entries: 0,
  core_stream: 'stopped',
};

export const DIAGNOSTIC_TRACE_TRUNCATED_FIXTURE: DiagnosticTraceStatusWire = {
  ...DIAGNOSTIC_TRACE_CAPTURED_FIXTURE,
  entry_count: 2000,
  byte_size: 524_288,
  truncated: true,
  dropped_entries: 412,
};

export const DIAGNOSTIC_BUNDLE_HEALTHY_FIXTURE: DiagnosticBundleWire = {
  kind: 'metabox.diagnostic-bundle',
  bundle_version: 1,
  restorable: false,
  generated_at: '2026-04-01T10:05:00Z',
  daemon_uptime_seconds: 86_400,
  privacy: {
    masked_or_omitted: [
      'catalogued_config_secrets',
      'url_paths_queries_credentials',
      'non_rule_name_json_comments',
      'panel_passwords_and_sessions',
      'mcp_tokens',
      'tls_private_keys_and_paths',
      'custom_rule_set_bodies',
    ],
    retained_identifiers: [
      'proxy_server_hosts_and_ports',
      'tls_sni_and_public_keys',
      'subscription_and_rule_set_hosts',
      'lan_interfaces_and_subnets',
      'device_ipv4_and_mac_acls',
      'outbound_tags_and_rule_conditions',
      'routing_and_metabox_firewall_counters',
      'plain_text_hosts_and_ips_in_logs',
    ],
  },
  system: {
    status: 'ok',
    data: {
      daemon_version: '0.14.0-mock',
      core: { type: 'sing-box', variant: 'extended', version: '1.12.0', build: { tags: ['with_clash_api'] } },
      runtime: { sources: ['clash_api'], connections: 'clash_api' },
      service: { status: 'running', uptime: 3600, binary: '1.12.0', managed: true },
      loaded_revision: { proven: true, match: true, sha256: 'abc123def456' },
      proxy_groups: [{ tag: 'proxy-select', type: 'Selector', now: 'de-frankfurt', count: 4 }],
    },
  },
  settings: {
    status: 'ok',
    data: {
      auth_enabled: true,
      mcp_enabled: false,
      https_enabled: true,
      custom_https_cert: false,
      lang: 'en',
      log_level: 'info',
      confirm_window_seconds: 60,
      dataplane: {
        enabled: true,
        redirect_port: 5331,
        tproxy_port: 5332,
        dns_port: 5333,
        dns_hijack: true,
        self_mark: 100,
        tproxy_mark: 101,
        route_table: 100,
        acl_mode: 'listed',
        source_ip: ['192.168.1.40'],
        source_mac: ['aa:bb:cc:dd:ee:ff'],
        source_ip_exclude: [],
        source_mac_exclude: [],
        lan_interface: ['br-lan'],
        wan_proxy_cidr: [],
        wan_direct_cidr: [],
        ipv6: false,
      },
      dataplane_applied: true,
    },
  },
  diagnostics: {
    status: 'ok',
    checks: [
      { name: 'redirect_port', status: 'ok' },
      { name: 'tproxy_port', status: 'ok' },
      { name: 'dns_port', status: 'ok' },
      { name: 'dns_probe', status: 'ok' },
      { name: 'nft_chains', status: 'ok' },
      { name: 'routing_setup', status: 'ok' },
      { name: 'proxy', status: 'ok', delay_ms: 84 },
      { name: 'direct', status: 'ok', delay_ms: 21 },
    ],
  },
  network: {
    status: 'ok',
    data: {
      networks: [{ name: 'lan', device: 'br-lan', base_device: 'br-lan', aliases: [], active: true, role: 'local' }],
      nft_chains: ['metabox_redirect', 'metabox_mangle_prerouting'],
      routing_setup: { status: 'ok' },
      ip_rules: '0: from all lookup local\n32765: from all fwmark 0x65 lookup 100',
      ipv4_routes: 'default via 192.0.2.1 dev wan\n192.168.1.0/24 dev br-lan scope link',
      table_routes: 'local default dev lo scope host',
      nft_metabox: 'chain metabox_redirect {\n\tcounter packets 42 bytes 3000 redirect to :5331\n}',
    },
  },
  config: {
    status: 'ok',
    data: {
      sum: 'abc123def456',
      last_running_sum: 'abc123def456',
      masked_json: JSON.stringify(
        {
          log: { level: 'info' },
          outbounds: [
            { type: 'vless', tag: 'de-frankfurt', server: 'de.example.net', server_port: 443, uuid: '••••••' },
          ],
          providers: [{ type: 'remote', tag: 'main-sub', url: 'https://sub.example.net/••••••' }],
        },
        null,
        2
      ),
      rule_names: { '0': 'Streaming services' },
      local_rule_sets: [{ name: 'work.json', size: 512, sha256: 'deadbeef' }],
    },
  },
  logs: {
    status: 'ok',
    data: {
      source: 'logread',
      entries: [
        { time: '2026-04-01T10:04:55Z', level: 'info', message: 'router: loaded rule-set youtube' },
        {
          time: '2026-04-01T10:04:58Z',
          level: 'warn',
          message: 'provider fetch https://sub.example.net/•••••• timeout',
        },
      ],
    },
  },
};

export const DIAGNOSTIC_BUNDLE_DEGRADED_FIXTURE: DiagnosticBundleWire = {
  ...DIAGNOSTIC_BUNDLE_HEALTHY_FIXTURE,
  system: {
    status: 'ok',
    data: {
      daemon_version: '0.14.0-mock',
      core: { type: 'sing-box', version: '1.12.0' },
      runtime: { sources: [] },
      service: { status: 'stopped', uptime: 0, binary: '1.12.0', managed: true },
      loaded_revision: { proven: false, match: false, reason: 'revision_unverified' },
    },
  },
  network: {
    status: 'unavailable',
    reason: 'network_utilities_unavailable',
  },
  config: {
    status: 'unavailable',
    reason: 'config_missing',
  },
  logs: {
    status: 'unavailable',
    reason: 'log_unavailable',
  },
};
