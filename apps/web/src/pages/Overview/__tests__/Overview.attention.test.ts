import { describe, expect, it } from 'vitest';

import { parseConfig } from '@entities/Config';
import { LATENCY_LEVEL, toProxyRuntime, withSelectedNode, type ServerLatency } from '@entities/Proxy';
import { CHECKED_AT, CLASH_PROXIES_FIXTURE } from '@entities/Proxy/__tests__/Proxy.fixture';

import { toOverviewAttention } from '../model/Overview.attention';
import { toOverviewOutboundConfig, toOverviewOutbounds } from '../model/Overview.outbounds';
import { OVERVIEW_ACTIVE_SERVER, OVERVIEW_ROUTED_CONFIG } from './Overview.fixture';

const PRIMARY = 'sub-eu/eu-reality';
const PEER = 'sub-us/us-xhttp';
const SELECTOR = 'us-fallback';

function reading(delay: number | null, level: ServerLatency['level']): ServerLatency {
  return {
    current: { at: CHECKED_AT, delayMS: delay },
    recent: [],
    hourly: [],
    usualMS: 120,
    computedUsualMS: 120,
    origin: 'computed',
    level,
  };
}

function attention(
  measurements: Record<string, ServerLatency>,
  {
    target = 'us',
    text = OVERVIEW_ROUTED_CONFIG,
    source = CLASH_PROXIES_FIXTURE,
    labels = {},
  }: {
    target?: string;
    text?: string;
    source?: typeof CLASH_PROXIES_FIXTURE;
    labels?: Record<string, string>;
  } = {}
) {
  const runtime = toProxyRuntime(withSelectedNode(source, SELECTOR, target));
  const latencies = new Map(Object.entries(measurements));
  const metadata = new Map(Object.entries(labels).map(([tag, label]) => [tag, { label }]));
  const rows = toOverviewOutbounds({
    config: toOverviewOutboundConfig(text, parseConfig(text).config),
    runtime,
    metadata: metadata.size === 0 ? undefined : metadata,
    latencies,
    legacyNorm: false,
    traffic: [{ tag: 'proxy', bytes: 4096, rate: 0, origin: 'observed' }],
    connections: null,
    subject: (rule) => rule.name ?? rule.id,
  });
  return toOverviewAttention(rows, latencies, runtime.groups);
}

describe('Overview attention groups', () => {
  const healthy = reading(120, LATENCY_LEVEL.WithinNorm);
  const offline = reading(null, LATENCY_LEVEL.NoAnswer);
  const slow = reading(400, LATENCY_LEVEL.AboveNorm);

  it('switches the manual parent when its selected group has no live server, and keeps the remaining peer failures distinct', () => {
    const measurements = { [OVERVIEW_ACTIVE_SERVER]: offline, [PEER]: offline, [PRIMARY]: healthy };
    const items = attention(measurements);
    expect(items).toHaveLength(1);
    expect(items[0]).toMatchObject({
      kind: 'failed',
      blocked: true,
      selector: SELECTOR,
      replacement: 'proxy',
      group: { name: 'us', total: 2 },
      checks: [{ name: OVERVIEW_ACTIVE_SERVER }, { name: PEER }],
    });
    expect(items[0].rules).toHaveLength(4);
    expect(attention(measurements, { target: 'proxy' })).toMatchObject([
      { kind: 'failed', blocked: false, replacement: undefined, group: { name: SELECTOR } },
    ]);
  });

  it('walks out to the first manual parent that can switch, ahead of partial failures on a busier outbound', () => {
    const source = {
      proxies: { ...CLASH_PROXIES_FIXTURE.proxies, us: { ...CLASH_PROXIES_FIXTURE.proxies.us, type: 'Selector' } },
    };
    expect(
      attention(
        { [OVERVIEW_ACTIVE_SERVER]: offline, [PEER]: offline, [PRIMARY]: healthy, 'sub-nl/nl-reality': offline },
        { source }
      )
    ).toMatchObject([
      { kind: 'failed', blocked: true, selector: SELECTOR, replacement: 'proxy' },
      { kind: 'failed', blocked: false, selector: undefined, group: { name: 'proxy' } },
    ]);
  });

  it('keeps a failed peer distinct from an outage and never recommends an unmeasured alternative', () => {
    expect(attention({ [OVERVIEW_ACTIVE_SERVER]: healthy, [PEER]: offline, [PRIMARY]: healthy })).toMatchObject([
      {
        kind: 'failed',
        blocked: false,
        selector: undefined,
        replacement: undefined,
        group: { name: 'us', available: 1 },
      },
    ]);
    expect(attention({ [OVERVIEW_ACTIVE_SERVER]: offline, [PEER]: offline })).toMatchObject([
      { kind: 'failed', blocked: true, replacement: undefined },
      { kind: 'unmeasured', serverTag: PRIMARY },
    ]);
  });

  it.each([
    [350, true],
    [349, false],
    [null, false],
  ])(
    'only attributes the URLTest choice to the margin when every peer reading supports it (%s ms)',
    (delay, withinTolerance) => {
      const measurements = {
        [OVERVIEW_ACTIVE_SERVER]: slow,
        [PRIMARY]: healthy,
        ...(delay === null ? {} : { [PEER]: reading(delay, LATENCY_LEVEL.WithinNorm) }),
      };
      expect(attention(measurements)).toMatchObject([
        { kind: 'slow', serverTag: OVERVIEW_ACTIVE_SERVER, group: 'us', peers: [PEER], tolerance: 50, withinTolerance },
      ]);
    }
  );

  it('uses the applied tolerance of the selected URLTest group', () => {
    const text = OVERVIEW_ROUTED_CONFIG.replace('"tag": "us",', '"tag": "us", "tolerance": 100,');
    expect(
      attention(
        { [OVERVIEW_ACTIVE_SERVER]: slow, [PEER]: reading(300, LATENCY_LEVEL.WithinNorm), [PRIMARY]: healthy },
        { text }
      )
    ).toMatchObject([{ kind: 'slow', tolerance: 100, withinTolerance: true }]);
  });

  it('displays configured human labels for failed servers while preserving raw-tag fallback', () => {
    const measurements = { [OVERVIEW_ACTIVE_SERVER]: offline, [PEER]: offline, [PRIMARY]: healthy };
    expect(attention(measurements, { labels: { [OVERVIEW_ACTIVE_SERVER]: 'US West (xhttp)' } })).toMatchObject([
      {
        kind: 'failed',
        checks: [
          { name: 'US West (xhttp)', at: CHECKED_AT },
          { name: PEER, at: CHECKED_AT },
        ],
      },
    ]);
  });
});
