import { http, HttpResponse } from 'msw';

import { STAND_CONFIG_ETAG } from '@entities/Config/__tests__/Config.handlers';
import {
  DAEMON_STATUS_FIXTURE,
  OUTBOUND_SYSTEM_FIXTURE,
  SERVICE_FAILED_FIXTURE,
  SERVICE_RUNNING_FIXTURE,
} from '@entities/Daemon/__tests__/Daemon.fixture';
import { createStatefulDaemonHandlers } from '@entities/Daemon/__tests__/Daemon.handlers';
import { createDeviceHandlers } from '@entities/Device/__tests__/Device.handlers';
import { CLASH_DELAY_FIXTURE, type CLASH_PROXIES_FIXTURE } from '@entities/Proxy/__tests__/Proxy.fixture';
import { createStatefulProxyHandlers } from '@entities/Proxy/__tests__/Proxy.handlers';
import { RUNTIME_TOPIC } from '@shared/api';
import { MS_IN_SECOND } from '@shared/lib/time';

import { runtimeStreamHandler } from '../src/test/runtimeStream';

const PROXY_VOLUME = 31_457_280;
const DIRECT_VOLUME = 20_971_520;
const LINK_VOLUME = 104_857_600;
const RELAY_RATE = 12_800;
const DIRECT_RATE = 3200;
const SHA_LENGTH = 64;
const SLOW_DELAY = 240;
const HEALTHY_DELAY = 110;
const COMPUTED_NORM = 120;
const PEER_DELAY = 210;
const PEER_NORM = 190;
const TOLERANCE = 80;
const LAST_WORKING_VERSION = 12;
const STOP_ERROR = 'FATAL[0000] start service: outbound[relay-north]: invalid tls config';
const CHECKED_AT = '2026-11-28T10:15:00Z';
const HOUR_AT = '2026-11-28T09:00:00Z';

const CONFIG_TEXT = `{
  "outbounds": [
    { "type": "selector", "tag": "relay-group", "outbounds": ["relay-auto", "relay-south", "direct"] },
    { "type": "urltest", "tag": "relay-auto", "outbounds": ["relay-north", "relay-south"], "tolerance": ${String(TOLERANCE)} },
    { "type": "vless", "tag": "relay-north" },
    { "type": "vless", "tag": "relay-south" },
    { "type": "direct", "tag": "direct" }
  ],
  "route": {
    "rule_set": [
      { "type": "remote", "tag": "media-set", "format": "binary", "url": "https://rules.example/media.srs" }
    ],
    "rules": [
      { "clash_mode": "Direct", "outbound": "direct" },
      // Work portal
      { "domain": ["work.example"], "outbound": "relay-group" },
      { "domain": ["docs.example"], "outbound": "relay-group" },
      { "rule_set": ["media-set"], "outbound": "relay-group" },
      { "domain": ["calendar.example"], "outbound": "relay-group" },
      { "domain": ["lan.example"], "outbound": "direct" }
    ],
    "final": "direct"
  }
}`;

const INITIAL_METADATA = {
  'relay-group': { label: 'Primary relay' },
  'relay-auto': { label: 'Auto pool' },
  'relay-north': { label: 'North node' },
  'relay-south': { label: 'South node' },
};

const DEVICES = {
  devices: [
    {
      ip: '192.168.1.41',
      mac: '02:00:00:00:01:41',
      name: 'Workstation',
      name_source: 'custom' as const,
      static: true,
      online: true,
      lease_expires: 0,
    },
    {
      ip: '192.168.1.42',
      mac: '02:00:00:00:01:42',
      name: 'Tablet',
      name_source: 'custom' as const,
      static: true,
      online: true,
      lease_expires: 0,
    },
  ],
};

const CONNECTIONS = {
  download_total: 1_572_864,
  upload_total: 262_144,
  memory: 48_000_000,
  connections: [
    {
      id: 'conn-relay-1',
      host: 'work.example:443',
      network: 'tcp',
      source: '192.168.1.41',
      rule: 'domain=work.example',
      action: 'route(relay-group)',
      final: false,
      chain: ['relay-north', 'relay-auto', 'relay-group'],
      upload: 65_536,
      download: 1_048_576,
      started_at: CHECKED_AT,
    },
    {
      id: 'conn-default-1',
      host: 'news.example:443',
      network: 'tcp',
      source: '192.168.1.42',
      rule: '',
      action: 'route(direct)',
      final: true,
      chain: ['direct'],
      upload: 32_768,
      download: 524_288,
      started_at: CHECKED_AT,
    },
  ],
};

function makeSystem(stopped: boolean) {
  return {
    ...OUTBOUND_SYSTEM_FIXTURE,
    uplink: { name: 'wan0', rx: 4_200_000, tx: 640_000 },
    share: {
      link: LINK_VOLUME,
      proxy: PROXY_VOLUME + DIRECT_VOLUME,
      split: { proxy: PROXY_VOLUME, direct: DIRECT_VOLUME, block: 0 },
      seconds: 612,
    },
    outbounds: [
      { tag: 'relay-group', bytes: PROXY_VOLUME, rate: stopped ? 0 : RELAY_RATE, origin: 'computed' as const },
      { tag: 'direct', bytes: DIRECT_VOLUME, rate: stopped ? 0 : DIRECT_RATE, origin: 'observed' as const },
    ],
    servers: [{ tag: 'relay-north', bytes: PROXY_VOLUME, rate: stopped ? 0 : RELAY_RATE, origin: 'computed' as const }],
    blocked: {
      count: 12,
      origin: 'computed' as const,
      reject: { used: true, visible: true },
      block: { used: false, visible: true },
    },
    ...(stopped ? { singbox: undefined } : {}),
  };
}

function makeProxies(northDelay: number): typeof CLASH_PROXIES_FIXTURE {
  return {
    proxies: {
      'relay-group': {
        name: 'relay-group',
        type: 'Selector',
        all: ['relay-auto', 'relay-south', 'direct'],
        now: 'relay-auto',
        udp: true,
        history: [],
      },
      'relay-auto': {
        name: 'relay-auto',
        type: 'URLTest',
        all: ['relay-north', 'relay-south'],
        now: 'relay-north',
        udp: true,
        history: [],
      },
      'relay-north': {
        name: 'relay-north',
        type: 'VLESS',
        udp: true,
        history: [{ time: CHECKED_AT, delay: northDelay }],
      },
      'relay-south': {
        name: 'relay-south',
        type: 'VLESS',
        udp: true,
        history: [{ time: CHECKED_AT, delay: PEER_DELAY }],
      },
      direct: {
        name: 'direct',
        type: 'Direct',
        udp: true,
        history: [],
      },
    },
  };
}

export type OverviewScenarioState = 'normal' | 'attention' | 'stopped';

export function overviewStateHandlers(state: OverviewScenarioState) {
  const stopped = state === 'stopped';
  const northDelay = state === 'attention' ? SLOW_DELAY : HEALTHY_DELAY;
  const proxies = makeProxies(northDelay);
  const metadata = new Map<string, { label?: string; norm_ms?: number }>(Object.entries(INITIAL_METADATA));
  const system = makeSystem(stopped);
  const service = stopped
    ? {
        ...SERVICE_FAILED_FIXTURE,
        managed: true,
        lastError: STOP_ERROR,
      }
    : SERVICE_RUNNING_FIXTURE;

  const northPoint = { at: CHECKED_AT, delay_ms: northDelay };
  const southPoint = { at: CHECKED_AT, delay_ms: PEER_DELAY };

  function getMetadata() {
    return Object.fromEntries(
      [...metadata].map(([tag, entry]) => [
        tag,
        {
          ...(entry.label === undefined ? {} : { label: entry.label }),
          ...(entry.norm_ms === undefined ? {} : { norm_ms: entry.norm_ms }),
        },
      ])
    );
  }

  function getLatency() {
    const northManual = metadata.get('relay-north')?.norm_ms;
    const northUsual = northManual ?? COMPUTED_NORM;
    const northLevel = northDelay > northUsual ? 'above_norm' : 'within_norm';

    const southManual = metadata.get('relay-south')?.norm_ms;
    const southUsual = southManual ?? PEER_NORM;
    const southLevel = PEER_DELAY > southUsual && southManual !== undefined ? 'above_norm' : 'within_norm';

    return {
      servers: [
        {
          tag: 'relay-north',
          current: northPoint,
          recent: [northPoint, northPoint, northPoint],
          hourly: [{ hour: HOUR_AT, delay_ms: COMPUTED_NORM }],
          usual_ms: northUsual,
          computed_usual_ms: COMPUTED_NORM,
          origin: northManual === undefined ? 'computed' : 'manual',
          level: northLevel,
        },
        {
          tag: 'relay-south',
          current: southPoint,
          recent: [southPoint],
          hourly: [{ hour: HOUR_AT, delay_ms: PEER_NORM }],
          usual_ms: southUsual,
          computed_usual_ms: PEER_NORM,
          origin: southManual === undefined ? 'computed' : 'manual',
          level: southLevel,
        },
      ],
    };
  }

  const streamSamples = stopped
    ? [
        { topic: RUNTIME_TOPIC.Service, data: () => service },
        { topic: RUNTIME_TOPIC.System, data: () => system },
      ]
    : [
        { topic: RUNTIME_TOPIC.Service, data: () => service },
        { topic: RUNTIME_TOPIC.Connections, data: () => CONNECTIONS },
        { topic: RUNTIME_TOPIC.Traffic, data: () => ({ down: 16_000, up: 4000 }) },
        { topic: RUNTIME_TOPIC.System, data: () => system },
        { topic: RUNTIME_TOPIC.Memory, data: () => ({ inuse: 48_000_000, oslimit: 0 }) },
      ];

  return [
    http.get('/api/config', () => HttpResponse.text(CONFIG_TEXT, { headers: { ETag: STAND_CONFIG_ETAG } })),
    http.get('/api/status', () => HttpResponse.json(DAEMON_STATUS_FIXTURE)),
    http.get('/api/service', () => HttpResponse.json(service)),
    http.get('/api/config/versions', () =>
      HttpResponse.json(
        stopped
          ? {
              current_sum: 'a'.repeat(SHA_LENGTH),
              last_running_sum: 'b'.repeat(SHA_LENGTH),
              versions: [{ id: LAST_WORKING_VERSION, sum: 'b'.repeat(SHA_LENGTH), size: 512, saved_at: 1_700_000_000 }],
            }
          : { versions: [] }
      )
    ),
    http.get('/api/outbounds', () => HttpResponse.json(getMetadata())),
    http.put('/api/outbounds/:tag', async ({ request }) => {
      const tag = decodeURIComponent(new URL(request.url).pathname.slice('/api/outbounds/'.length));
      const body: unknown = await request.json();
      if (typeof body !== 'object' || body === null) {
        return HttpResponse.json({ code: 'outbound_invalid' }, { status: 400 });
      }
      const next: { label?: string; norm_ms?: number } = {};
      if ('label' in body && typeof body.label === 'string') next.label = body.label;
      if ('norm_ms' in body && typeof body.norm_ms === 'number') next.norm_ms = body.norm_ms;

      if (next.label === undefined && next.norm_ms === undefined) {
        metadata.delete(tag);
      } else {
        metadata.set(tag, next);
      }

      return HttpResponse.json(getMetadata());
    }),
    http.get('/api/latency', () => HttpResponse.json(getLatency())),
    http.get('/api/clash/proxies/:tag/delay', () => HttpResponse.json(CLASH_DELAY_FIXTURE)),
    runtimeStreamHandler(streamSamples, MS_IN_SECOND),
    ...createStatefulDaemonHandlers(),
    ...createStatefulProxyHandlers(proxies, { providers: {} }, INITIAL_METADATA),
    ...createDeviceHandlers(DEVICES),
  ];
}
