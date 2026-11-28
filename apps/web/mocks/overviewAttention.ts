import { http, HttpResponse } from 'msw';

import { STAND_CONFIG_ETAG } from '@entities/Config/__tests__/Config.handlers';
import { DAEMON_STATUS_FIXTURE, RECOVERY_FIXTURE } from '@entities/Daemon/__tests__/Daemon.fixture';
import { createStatefulDaemonHandlers } from '@entities/Daemon/__tests__/Daemon.handlers';
import { CLASH_DELAY_FIXTURE, type CLASH_PROXIES_FIXTURE } from '@entities/Proxy/__tests__/Proxy.fixture';
import { createStatefulProxyHandlers } from '@entities/Proxy/__tests__/Proxy.handlers';

const DEAD = ['edge-a', 'edge-b', 'edge-c', 'edge-d', 'edge-e', 'edge-f'];
const SLOW = 'lowland';
const PEERS = ['upland', 'ridge'];
const NEW = 'inlet';
const SLOW_DELAY = 410;
const PEER_DELAY = 380;
const NORM = 200;
const TOLERANCE = 100;
const PEER_NORM = 400;

function reading(tag: string, level: string, delay?: number, norm = NORM) {
  const point = { at: CLASH_DELAY_FIXTURE.time, delay_ms: delay };

  return {
    tag,
    level,
    current: level === 'no_measurement' ? undefined : point,
    usual_ms: norm,
    computed_usual_ms: norm,
    recent: level === 'no_measurement' ? [] : [point],
    hourly: [],
    origin: 'computed',
  };
}

export function groupAttentionHandlers() {
  const groups = [
    { tag: 'harbor', type: 'selector', outbounds: [...DEAD, 'direct'] },
    { tag: 'coast', type: 'selector', outbounds: ['cape', 'shoal'] },
    { tag: 'hills', type: 'urltest', outbounds: [SLOW, ...PEERS], tolerance: TOLERANCE },
    { tag: 'bay', type: 'selector', outbounds: [NEW] },
  ];
  const rule = (outbound: string, domain: string) => ({ domain, outbound, action: 'route' });
  const servers = [...DEAD, 'cape', 'shoal', SLOW, ...PEERS, NEW];
  const config = {
    outbounds: [...groups, ...servers.map((tag) => ({ tag, type: 'vless' })), { type: 'direct', tag: 'direct' }],
    route: {
      final: 'direct',
      rules: [
        ...Array.from({ length: 8 }, (_, i) => rule('harbor', `site-${String(i + 1)}.example`)),
        rule('coast', 'news.example'),
        rule('hills', 'media.example'),
        rule('bay', 'games.example'),
      ],
    },
  };
  const proxies: typeof CLASH_PROXIES_FIXTURE.proxies = {};
  for (const name of [...servers, 'direct']) {
    proxies[name] = { name, type: name === 'direct' ? 'Direct' : 'VLESS', udp: true, history: [] };
  }
  for (const group of groups) {
    proxies[group.tag] = {
      name: group.tag,
      type: group.type === 'selector' ? 'Selector' : 'URLTest',
      all: group.outbounds,
      now: group.outbounds[0],
      udp: true,
      history: [],
    };
  }
  const measured = new Map(
    [
      ...DEAD.map((tag) => reading(tag, 'no_answer')),
      reading('cape', 'within_norm', CLASH_DELAY_FIXTURE.delay),
      reading('shoal', 'no_answer'),
      reading(SLOW, 'above_norm', SLOW_DELAY),
      ...PEERS.map((tag) => reading(tag, 'within_norm', PEER_DELAY, PEER_NORM)),
      reading(NEW, 'no_measurement'),
    ].map((entry) => [entry.tag, entry])
  );

  return [
    http.get('/api/config', () => HttpResponse.text(JSON.stringify(config), { headers: { ETag: STAND_CONFIG_ETAG } })),
    http.get('/api/latency', () => HttpResponse.json({ servers: [...measured.values()] })),
    http.get('/api/clash/proxies/:tag/delay', ({ params }) => {
      const tag = String(params.tag);
      measured.set(tag, reading(tag, 'within_norm', CLASH_DELAY_FIXTURE.delay));
      return HttpResponse.json(CLASH_DELAY_FIXTURE);
    }),
    ...createStatefulProxyHandlers({ proxies }),
    ...createStatefulDaemonHandlers(undefined, RECOVERY_FIXTURE),
  ];
}

export const unavailableLatency = http.get('/api/latency', () => HttpResponse.json({ available: false, servers: [] }));

export function recoveryOnlyHandlers() {
  return [unavailableLatency, ...createStatefulDaemonHandlers(undefined, RECOVERY_FIXTURE)];
}

/** Independent browser contexts share the mock daemon's recovery state through their test fixture. */
export function sharedRecoveryHandlers(present: () => Promise<boolean>, dismiss: () => Promise<void>) {
  return [
    unavailableLatency,
    http.get('/api/status', async () =>
      HttpResponse.json({ ...DAEMON_STATUS_FIXTURE, recovery: (await present()) ? RECOVERY_FIXTURE : undefined })
    ),
    http.delete('/api/status/recovery', async () => {
      await dismiss();
      return new HttpResponse(null, { status: 204 });
    }),
  ];
}
