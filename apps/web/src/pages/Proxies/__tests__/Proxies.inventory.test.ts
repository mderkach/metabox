import { describe, expect, it } from 'vitest';

import { parseConfig } from '@entities/Config';
import { DELAY_STATE, type ProxyGroup, type ProxyProvider, type ProxyRuntime } from '@entities/Proxy';

import { resolveProxiesInventory, type ProxiesInventoryInput } from '../model/Proxies.inventory';

function makeGroup(overrides: Partial<ProxyGroup> & Pick<ProxyGroup, 'name' | 'type'>): ProxyGroup {
  return {
    selectable: overrides.type === 'Selector',
    now: null,
    nodes: [],
    membersKnown: true,
    rawMembers: [],
    ...overrides,
  };
}

function makeProvider(name: string, memberNames: readonly string[]): ProxyProvider {
  return {
    name,
    nodes: memberNames.length,
    nodeNames: [...memberNames],
    members: memberNames.map((member) => ({ name: member, type: 'VLESS' })),
    update: { kind: 'at', at: new Date('2026-09-10T12:00:00Z'), raw: '2026-09-10T12:00:00Z' },
    usage: null,
    expiresAt: null,
  };
}

function makeRuntime(
  groups: readonly ProxyGroup[],
  standaloneNames: readonly { name: string; type: string }[] = []
): ProxyRuntime {
  return {
    groups: [...groups],
    standalone: standaloneNames.map((entry) => ({
      name: entry.name,
      type: entry.type,
      delay: null,
      delayState: DELAY_STATE.Unknown,
      selected: false,
    })),
  };
}

function buildInput(
  rawConfig: Record<string, unknown> | null,
  runtime: ProxyRuntime | undefined,
  providers: readonly ProxyProvider[] | undefined,
  overrides?: {
    configStatus?: ProxiesInventoryInput['config']['status'];
    proxiesStatus?: ProxiesInventoryInput['proxies']['status'];
    providersStatus?: ProxiesInventoryInput['providers']['status'];
  }
): ProxiesInventoryInput {
  const text = rawConfig === null ? null : JSON.stringify(rawConfig);
  const parsed = text === null ? null : parseConfig(text).config;

  return {
    config: {
      status: overrides?.configStatus ?? (text === null ? 'unavailable' : 'ready'),
      text,
      document: parsed,
      simpleAvailable: parsed != null,
    },
    proxies: {
      status: overrides?.proxiesStatus ?? (runtime === undefined ? 'unavailable' : 'ready'),
      runtime,
    },
    providers: {
      status: overrides?.providersStatus ?? (providers === undefined ? 'unavailable' : 'ready'),
      list: providers,
    },
  };
}

describe('resolveProxiesInventory', () => {
  it('resolves group behavior, capability, config/runtime disagreement, and configured references', () => {
    const config = {
      outbounds: [
        { type: 'direct', tag: 'direct' },
        { type: 'urltest', tag: 'auto', providers: ['sub-eu'] },
        { type: 'selector', tag: 'main', outbounds: ['auto', 'manual-edge'], default: 'auto' },
        { type: 'fallback', tag: 'unused-group', outbounds: ['manual-edge'] },
        { type: 'vless', tag: 'manual-edge', server: 'edge.example' },
      ],
      route: {
        rule_set: [{ type: 'remote', tag: 'geo', url: 'https://example.com/geo.srs', download_detour: 'main' }],
        rules: [{ domain: ['example.com'], outbound: 'main' }],
        final: 'main',
      },
    };
    const runtime = makeRuntime(
      [
        makeGroup({ name: 'auto', type: 'Selector', selectable: true, rawMembers: ['sub-eu/a'] }),
        makeGroup({ name: 'main', type: 'Selector', rawMembers: ['auto', 'manual-edge'] }),
        makeGroup({ name: 'unused-group', type: 'Fallback', rawMembers: ['manual-edge'] }),
        makeGroup({ name: 'runtime-only', type: 'URLTest', rawMembers: ['manual-edge'] }),
      ],
      [
        { name: 'direct', type: 'Direct' },
        { name: 'sub-eu/a', type: 'VLESS' },
        { name: 'manual-edge', type: 'VLESS' },
      ]
    );

    const inventory = resolveProxiesInventory(buildInput(config, runtime, [makeProvider('sub-eu', ['sub-eu/a'])]));

    const auto = inventory.groups.get('auto');
    expect(auto?.configuredType).toBe('URLTest');
    expect(auto?.differsFromRuntime).toBe(true);
    expect(auto?.canSelect).toBe(false);
    expect(auto?.usage).toEqual({
      status: 'used',
      references: [{ kind: 'group', tag: 'main', source: 'both' }],
    });

    const main = inventory.groups.get('main');
    expect(main?.configuredType).toBe('Selector');
    expect(main?.canSelect).toBe(true);
    expect(main?.usage).toEqual({
      status: 'used',
      references: [
        { kind: 'rules', count: 1, targetOutbound: 'main', simpleAvailable: true },
        { kind: 'finalRoute' },
        { kind: 'ruleSet', tag: 'geo' },
      ],
    });

    expect(inventory.groups.get('unused-group')?.usage).toEqual({ status: 'unused' });
    expect(inventory.groups.get('runtime-only')?.configuredType).toBeNull();
    expect(inventory.groups.get('runtime-only')?.canSelect).toBe(false);
  });

  it('attributes subscription, manual, renamed-on-refresh, direct-rule, and ungrouped servers cleanly', () => {
    const config = {
      outbounds: [
        { type: 'direct', tag: 'direct' },
        { type: 'vless', tag: 'manual-in-group', server: 'm1.example' },
        { type: 'vless', tag: 'manual-direct-only', server: 'm2.example' },
        { type: 'vless', tag: 'manual-unused', server: 'm3.example' },
        { type: 'urltest', tag: 'leaf', outbounds: ['manual-in-group', 'sub-eu/a'] },
        { type: 'selector', tag: 'top', outbounds: ['leaf'] },
      ],
      providers: [{ type: 'remote', tag: 'sub-eu', url: 'https://example.com/sub' }],
      route: {
        rules: [{ domain: ['only-direct.example'], outbound: 'manual-direct-only' }],
      },
    };
    const runtime = makeRuntime(
      [
        makeGroup({ name: 'leaf', type: 'URLTest', rawMembers: ['manual-in-group', 'sub-eu/a'] }),
        makeGroup({ name: 'top', type: 'Selector', rawMembers: ['leaf'] }),
      ],
      [
        { name: 'direct', type: 'Direct' },
        { name: 'manual-in-group', type: 'VLESS' },
        { name: 'manual-direct-only', type: 'VLESS' },
        { name: 'manual-unused', type: 'VLESS' },
        { name: 'sub-eu/a', type: 'VLESS' },
      ]
    );
    const providers = [makeProvider('sub-eu', ['sub-eu/a', 'sub-eu/pending-refresh'])];

    const inventory = resolveProxiesInventory(buildInput(config, runtime, providers));

    expect(inventory.membershipCompleteness).toBe('complete');
    expect(inventory.unknown).toEqual([]);
    expect(inventory.providers[0].servers).toEqual([
      {
        tag: 'sub-eu/a',
        type: 'VLESS',
        inRuntimeProxies: true,
        membership: {
          status: 'known',
          directGroups: ['leaf'],
          indirectGroups: [{ group: 'top', via: 'leaf' }],
          directRuleCount: 0,
          directFinalRoute: false,
        },
      },
      {
        tag: 'sub-eu/pending-refresh',
        type: 'VLESS',
        inRuntimeProxies: false,
        membership: {
          status: 'unknown',
          directGroups: [],
          indirectGroups: [],
          directRuleCount: 0,
          directFinalRoute: false,
        },
      },
    ]);

    expect(inventory.manual.servers.map((server) => [server.tag, server.membership])).toEqual([
      [
        'manual-in-group',
        {
          status: 'known',
          directGroups: ['leaf'],
          indirectGroups: [{ group: 'top', via: 'leaf' }],
          directRuleCount: 0,
          directFinalRoute: false,
        },
      ],
      [
        'manual-direct-only',
        {
          status: 'outsideAllGroups',
          directGroups: [],
          indirectGroups: [],
          directRuleCount: 1,
          directFinalRoute: false,
        },
      ],
      [
        'manual-unused',
        {
          status: 'outsideAllGroups',
          directGroups: [],
          indirectGroups: [],
          directRuleCount: 0,
          directFinalRoute: false,
        },
      ],
    ]);
  });

  it('handles cyclic nested groups without infinite recursion', () => {
    const config = {
      outbounds: [
        { type: 'vless', tag: 'edge', server: 'edge.example' },
        { type: 'selector', tag: 'g1', outbounds: ['edge', 'g2'] },
        { type: 'selector', tag: 'g2', outbounds: ['g1'] },
      ],
      route: { final: 'g1' },
    };
    const runtime = makeRuntime(
      [
        makeGroup({ name: 'g1', type: 'Selector', rawMembers: ['edge', 'g2'] }),
        makeGroup({ name: 'g2', type: 'Selector', rawMembers: ['g1'] }),
      ],
      [{ name: 'edge', type: 'VLESS' }]
    );

    const inventory = resolveProxiesInventory(buildInput(config, runtime, []));

    expect(inventory.manual.servers[0].membership).toEqual({
      status: 'known',
      directGroups: ['g1'],
      indirectGroups: [{ group: 'g2', via: 'g1' }],
      directRuleCount: 0,
      directFinalRoute: false,
    });
  });

  it('surfaces duplicate config tags and cross-source collisions under unknown without false attribution', () => {
    const config = {
      outbounds: [
        { type: 'vless', tag: 'dup-node', server: 'a.example' },
        { type: 'vless', tag: 'dup-node', server: 'b.example' },
        { type: 'vless', tag: 'colliding-node', server: 'c.example' },
        { type: 'selector', tag: 'main', outbounds: ['colliding-node'] },
      ],
    };
    const runtime = makeRuntime(
      [makeGroup({ name: 'main', type: 'Selector', rawMembers: ['colliding-node', 'stray-node'] })],
      [
        { name: 'dup-node', type: 'VLESS' },
        { name: 'colliding-node', type: 'VLESS' },
        { name: 'stray-node', type: 'Trojan' },
      ]
    );
    const providers = [makeProvider('sub-a', ['colliding-node', 'shared-sub']), makeProvider('sub-b', ['shared-sub'])];

    const inventory = resolveProxiesInventory(buildInput(config, runtime, providers));

    expect(inventory.providers.map((entry) => entry.servers)).toEqual([[], []]);
    expect(inventory.manual.servers).toEqual([]);
    expect(inventory.unknown.map((server) => [server.tag, server.sourceReason])).toEqual([
      ['colliding-node', 'collision'],
      ['shared-sub', 'collision'],
      ['dup-node', 'duplicateTag'],
      ['stray-node', 'unattributedRuntime'],
    ]);
  });

  it('marks group usage and membership honest/incomplete when runtime or config evidence is missing', () => {
    const config = {
      outbounds: [
        { type: 'vless', tag: 'edge', server: 'a.example' },
        { type: 'urltest', tag: 'g1', outbounds: [] },
      ],
    };
    const incompleteRuntime = makeRuntime(
      [makeGroup({ name: 'g1', type: 'URLTest', membersKnown: false, rawMembers: [] })],
      [{ name: 'edge', type: 'VLESS' }]
    );

    const incomplete = resolveProxiesInventory(buildInput(config, incompleteRuntime, []));

    expect(incomplete.membershipCompleteness).toBe('incomplete');
    expect(incomplete.groups.get('g1')?.usage).toEqual({
      status: 'unknown',
      reason: 'incompleteRuntime',
    });
    expect(incomplete.manual.servers[0].membership.status).toBe('unknown');

    const noConfigRuntime = makeRuntime(
      [makeGroup({ name: 'g1', type: 'URLTest', rawMembers: ['sub-a/x'] })],
      [{ name: 'sub-a/x', type: 'VLESS' }]
    );
    const configMissing = resolveProxiesInventory(
      buildInput(null, noConfigRuntime, [makeProvider('sub-a', ['sub-a/x'])], { configStatus: 'unavailable' })
    );

    expect(configMissing.groups.get('g1')?.usage).toEqual({
      status: 'unknown',
      reason: 'configUnavailable',
    });
    expect(configMissing.manual.status).toBe('unavailable');
    expect(configMissing.providers[0].servers[0].membership.status).toBe('partial');

    const noProviders = resolveProxiesInventory(
      buildInput(
        { outbounds: [{ type: 'direct', tag: 'direct' }] },
        makeRuntime([], [{ name: 'sub-a/x', type: 'VLESS' }]),
        undefined,
        { providersStatus: 'unavailable' }
      )
    );
    expect(noProviders.unknown).toEqual([
      expect.objectContaining({ tag: 'sub-a/x', sourceReason: 'providersUnavailable' }),
    ]);
  });
});
