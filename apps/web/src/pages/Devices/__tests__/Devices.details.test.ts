import { describe, expect, it } from 'vitest';

import { FINAL_ACTION, ROUTE_KIND, type ConnectionRow } from '@entities/Connection';
import { SERVICE_STATUS } from '@entities/Daemon';
import { DEVICE_RULE_MATCH } from '@entities/Rule';

import { buildDeviceConnectionsDetail, buildDeviceRulesDetail, MAX_DEVICE_CONNECTIONS } from '../model/Devices.details';

const PHONE = { ip: '192.168.1.50', mac: 'aa:bb:cc:dd:ee:01' };

function makeConfigText(rules: Record<string, unknown>[] = []): string {
  return JSON.stringify(
    {
      outbounds: [
        { tag: 'proxy', type: 'selector', outbounds: ['de-1'], default: 'de-1' },
        { tag: 'de-1', type: 'vless' },
        { tag: 'direct', type: 'direct' },
      ],
      route: { final: 'proxy', rules },
    },
    null,
    2
  );
}

function makeConnectionRow(overrides: Partial<ConnectionRow> & { id: string }): ConnectionRow {
  return {
    host: 'example.com:443',
    network: 'tcp',
    source: '192.168.1.10',
    rule: '',
    action: 'route(proxy)',
    kind: ROUTE_KIND.Proxy,
    chain: ['proxy', 'de-1'],
    upload: 100,
    download: 200,
    downRate: 0,
    upRate: 0,
    startedAt: 1_700_000_000_000,
    searchText: '',
    ...overrides,
  };
}

describe('buildDeviceRulesDetail', () => {
  it('returns loading while applied config is still pending and no draft exists', () => {
    const detail = buildDeviceRulesDetail({
      device: PHONE,
      configText: null,
      draftText: null,
      configPending: true,
      configError: false,
      daemonReachable: true,
    });

    expect(detail).toEqual({ kind: 'loading' });
  });

  it('returns unavailable when daemon is unreachable or config failed to load or parse', () => {
    expect(
      buildDeviceRulesDetail({
        device: PHONE,
        configText: makeConfigText(),
        draftText: null,
        configPending: false,
        configError: false,
        daemonReachable: false,
      })
    ).toEqual({ kind: 'unavailable' });

    expect(
      buildDeviceRulesDetail({
        device: PHONE,
        configText: '{ invalid json',
        draftText: null,
        configPending: false,
        configError: false,
        daemonReachable: true,
      })
    ).toEqual({ kind: 'unavailable' });
  });

  it('orders matching rules by route.rules priority, separates unknown rules, and marks draft edits', () => {
    const applied = makeConfigText([
      { source_ip_cidr: ['192.168.1.50/32'], domain_suffix: ['exact.example'], action: 'route', outbound: 'proxy' },
      { source_ip_cidr: ['192.168.1.0/24'], action: 'route', outbound: 'direct' },
      { source_hostname: ['laptop.lan'], action: 'route', outbound: 'block' },
    ]);
    const draft = makeConfigText([
      { source_ip_cidr: ['192.168.1.50/32'], domain_suffix: ['edited.example'], action: 'route', outbound: 'proxy' },
      { source_ip_cidr: ['192.168.1.0/24'], action: 'route', outbound: 'direct' },
      { source_hostname: ['laptop.lan'], action: 'route', outbound: 'block' },
    ]);

    const detail = buildDeviceRulesDetail({
      device: PHONE,
      configText: applied,
      draftText: draft,
      configPending: false,
      configError: false,
      daemonReachable: true,
    });

    expect(detail.kind).toBe('ready');
    if (detail.kind !== 'ready') return;

    expect(detail.hasDraft).toBe(true);
    expect(detail.removedCount).toBe(0);
    expect(detail.matched.map(({ rule, match, edited }) => ({ pos: rule.index, match, edited }))).toEqual([
      { pos: 1, match: DEVICE_RULE_MATCH.Exact, edited: true },
      { pos: 2, match: DEVICE_RULE_MATCH.Shared, edited: false },
    ]);
    expect(detail.unknown.map(({ rule }) => rule.index)).toEqual([3]);
  });

  it('returns confirmed empty and counts removed device rules when draft deletes them', () => {
    const applied = makeConfigText([{ source_ip_cidr: ['192.168.1.50/32'], action: 'route', outbound: 'proxy' }]);
    const draft = makeConfigText([]);

    const detail = buildDeviceRulesDetail({
      device: PHONE,
      configText: applied,
      draftText: draft,
      configPending: false,
      configError: false,
      daemonReachable: true,
    });

    expect(detail).toEqual({ kind: 'empty', hasDraft: true, removedCount: 1 });
  });
});

describe('buildDeviceConnectionsDetail', () => {
  const baseService = { status: SERVICE_STATUS.Running, uptime: 120, managed: true, binary: '1.12.0' };

  it('returns noAddress when device has no current IP address', () => {
    expect(
      buildDeviceConnectionsDetail({
        device: { ip: '' },
        connections: [],
        sampledAt: Date.now(),
        appliedConfig: null,
        proxies: undefined,
        proxiesPending: false,
        proxiesError: false,
        service: baseService,
        servicePending: false,
        serviceError: false,
        daemonReachable: true,
      })
    ).toEqual({ kind: 'noAddress' });
  });

  it('separates loading, confirmed empty, and unavailable states', () => {
    expect(
      buildDeviceConnectionsDetail({
        device: PHONE,
        connections: [],
        sampledAt: null,
        appliedConfig: null,
        proxies: undefined,
        proxiesPending: false,
        proxiesError: false,
        service: baseService,
        servicePending: false,
        serviceError: false,
        daemonReachable: true,
      })
    ).toEqual({ kind: 'loading' });

    expect(
      buildDeviceConnectionsDetail({
        device: PHONE,
        connections: [],
        sampledAt: Date.now(),
        appliedConfig: null,
        proxies: undefined,
        proxiesPending: false,
        proxiesError: false,
        service: { ...baseService, status: SERVICE_STATUS.Stopped },
        servicePending: false,
        serviceError: false,
        daemonReachable: true,
      })
    ).toEqual({ kind: 'unavailable' });

    expect(
      buildDeviceConnectionsDetail({
        device: PHONE,
        connections: [],
        sampledAt: Date.now(),
        appliedConfig: null,
        proxies: undefined,
        proxiesPending: false,
        proxiesError: false,
        service: baseService,
        servicePending: false,
        serviceError: false,
        daemonReachable: true,
      })
    ).toEqual({ kind: 'empty' });
  });

  it('caps summary at 5 connections and marks unattributable fields as unknown without guessing selector state', () => {
    const appliedConfig = {
      route: { final: 'proxy', rules: [] },
      outbounds: [
        { tag: 'proxy', type: 'selector' as const, outbounds: ['de-1'], default: 'de-1' },
        { tag: 'de-1', type: 'vless' as const },
        { tag: 'direct', type: 'direct' as const },
      ],
    };
    const proxies = {
      groups: [
        {
          name: 'proxy',
          type: 'Selector',
          selectable: true,
          now: 'de-1',
          nodes: [],
          membersKnown: true,
          rawMembers: ['de-1'],
        },
      ],
      standalone: [],
    };
    const rows = [
      makeConnectionRow({
        id: 'c1',
        source: PHONE.ip,
        host: 'video.example:443',
        rule: 'domain_suffix=video.example',
        action: 'route(proxy)',
        kind: ROUTE_KIND.Proxy,
        chain: ['proxy', 'de-1'],
        download: 5000,
      }),
      makeConnectionRow({
        id: 'c2',
        source: PHONE.ip,
        host: 'ambiguous.example:443',
        rule: '',
        action: 'route(proxy)',
        kind: ROUTE_KIND.Proxy,
        // Chain stops at selector group: cannot prove leaf server without guessing `group.now`.
        chain: ['proxy'],
        download: 4000,
      }),
      makeConnectionRow({
        id: 'c3',
        source: PHONE.ip,
        host: 'direct.example:443',
        rule: '',
        action: FINAL_ACTION,
        kind: ROUTE_KIND.Direct,
        chain: ['direct'],
        download: 3000,
      }),
      makeConnectionRow({ id: 'c4', source: PHONE.ip, host: 'd4.example:443', download: 2000 }),
      makeConnectionRow({ id: 'c5', source: PHONE.ip, host: 'd5.example:443', download: 1000 }),
      makeConnectionRow({ id: 'c6', source: PHONE.ip, host: 'd6.example:443', download: 500 }),
      makeConnectionRow({ id: 'other', source: '192.168.1.99', host: 'other.example:443', download: 9999 }),
    ];

    const detail = buildDeviceConnectionsDetail({
      device: PHONE,
      connections: rows,
      sampledAt: Date.now(),
      appliedConfig,
      proxies,
      proxiesPending: false,
      proxiesError: false,
      service: baseService,
      servicePending: false,
      serviceError: false,
      daemonReachable: true,
    });

    expect(detail.kind).toBe('ready');
    if (detail.kind !== 'ready') return;

    expect(detail.totalCount).toBe(6);
    expect(detail.hiddenCount).toBe(6 - MAX_DEVICE_CONNECTIONS);
    expect(detail.items).toHaveLength(MAX_DEVICE_CONNECTIONS);

    expect(detail.items[0]).toMatchObject({
      id: 'c1',
      destination: 'video.example:443',
      rule: { kind: 'rule', raw: 'domain_suffix=video.example' },
      outbound: { kind: 'outbound', tag: 'proxy' },
      server: { kind: 'server', name: 'de-1' },
    });

    expect(detail.items[1]).toMatchObject({
      id: 'c2',
      rule: { kind: 'final' },
      outbound: { kind: 'outbound', tag: 'proxy' },
      server: { kind: 'unknown' },
    });

    expect(detail.items[2]).toMatchObject({
      id: 'c3',
      rule: { kind: 'final' },
      outbound: { kind: 'outbound', tag: 'direct' },
      server: { kind: 'direct', tag: 'direct' },
    });
  });

  it('marks empty-rule non-final connection with unknown config fallback as unknown rule provenance', () => {
    const detail = buildDeviceConnectionsDetail({
      device: PHONE,
      connections: [
        makeConnectionRow({
          id: 'c-no-cfg',
          source: PHONE.ip,
          host: 'mystery.example:443',
          rule: '',
          action: 'route(proxy)',
          chain: [],
          download: 100,
        }),
      ],
      sampledAt: Date.now(),
      appliedConfig: null,
      proxies: undefined,
      proxiesPending: false,
      proxiesError: true,
      service: baseService,
      servicePending: false,
      serviceError: false,
      daemonReachable: true,
    });

    expect(detail.kind).toBe('ready');
    if (detail.kind !== 'ready') return;

    expect(detail.items[0]?.rule).toEqual({ kind: 'unknown' });
    expect(detail.items[0]?.server).toEqual({ kind: 'unknown' });
  });
});
