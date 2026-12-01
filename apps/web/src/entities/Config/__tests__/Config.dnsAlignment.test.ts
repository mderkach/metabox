import { describe, expect, it } from 'vitest';

import { analyzeDnsRouteAlignment, comparePathEndpoints, planDnsAlignmentRepair } from '../index';
import { CONFIG_FIXTURE, STAND_CONFIG_FIXTURE } from './Config.fixture';
import handwrittenCorpus from './corpus/handwritten.jsonc?raw';
import minimalCorpus from './corpus/minimal.json?raw';
import namedRulesCorpus from './corpus/named-rules.jsonc?raw';
import routerLikeCorpus from './corpus/router-like.json?raw';
import unknownNodesCorpus from './corpus/unknown-nodes.json?raw';

const VERIFIED_CORE = '1.14.3-extended-2.7.3';
const UNVERIFIED_CORE = '1.12.0';

function baseConfig(overrides: Record<string, unknown> = {}): string {
  return JSON.stringify(
    {
      inbounds: [{ type: 'tun', tag: 'tun-in' }],
      outbounds: [
        { type: 'direct', tag: 'direct' },
        {
          type: 'vless',
          tag: 'proxy',
          server: '198.51.100.1',
          server_port: 443,
          uuid: '00000000-0000-0000-0000-000000000000',
        },
      ],
      dns: {
        servers: [
          { type: 'https', tag: 'dns-direct', server: '1.1.1.1' },
          { type: 'https', tag: 'dns-remote', server: '8.8.8.8', detour: 'proxy' },
        ],
        rules: [{ domain_suffix: ['ok-proxy.example'], action: 'route', server: 'dns-remote' }],
        final: 'dns-direct',
      },
      route: {
        rules: [{ protocol: 'dns', action: 'hijack-dns' }],
        final: 'direct',
      },
      ...overrides,
    },
    null,
    2
  );
}

describe('comparePathEndpoints', () => {
  it('treats direct, proxy group overlap, block, local, and fakeip consistently', () => {
    expect(comparePathEndpoints({ kind: 'direct', outbound: 'direct' }, { kind: 'direct', outbound: null })).toBe(
      'equal'
    );
    expect(
      comparePathEndpoints(
        { kind: 'proxy', outbound: 'proxy', outbounds: ['proxy'] },
        { kind: 'proxy', outbound: 'proxy', outbounds: ['proxy'] }
      )
    ).toBe('equal');
    expect(
      comparePathEndpoints(
        { kind: 'proxy', outbound: 'auto', outbounds: ['auto', 'proxy-a', 'proxy-b'] },
        { kind: 'proxy', outbound: 'proxy-a', outbounds: ['proxy-a'] }
      )
    ).toBe('equal');
    expect(
      comparePathEndpoints(
        { kind: 'proxy', outbound: 'proxy', outbounds: ['proxy'] },
        { kind: 'local', outbound: null }
      )
    ).toBe('equal');
    expect(
      comparePathEndpoints(
        { kind: 'proxy', outbound: 'proxy', outbounds: ['proxy'] },
        { kind: 'fakeip', outbound: null }
      )
    ).toBe('equal');
    expect(comparePathEndpoints({ kind: 'block', outbound: 'block' }, { kind: 'direct', outbound: null })).toBe(
      'equal'
    );

    expect(
      comparePathEndpoints(
        { kind: 'proxy', outbound: 'proxy', outbounds: ['proxy'] },
        { kind: 'direct', outbound: null }
      )
    ).toBe('mismatch');
    expect(
      comparePathEndpoints(
        { kind: 'proxy', outbound: 'proxy-a', outbounds: ['proxy-a'] },
        { kind: 'proxy', outbound: 'proxy-b', outbounds: ['proxy-b'] }
      )
    ).toBe('mismatch');
    expect(
      comparePathEndpoints(
        { kind: 'proxy', outbound: 'proxy', outbounds: ['proxy'] },
        { kind: 'unknown', reason: 'server' }
      )
    ).toBe('unknown');
  });
});

describe('analyzeDnsRouteAlignment', () => {
  it('returns equal with no findings when DNS and traffic paths match across matchers and selector groups', () => {
    const text = baseConfig({
      outbounds: [
        { type: 'direct', tag: 'direct' },
        {
          type: 'vless',
          tag: 'node-a',
          server: '198.51.100.1',
          server_port: 443,
          uuid: '00000000-0000-0000-0000-000000000000',
        },
        { type: 'selector', tag: 'proxy', outbounds: ['node-a'] },
      ],
      dns: {
        servers: [
          { type: 'hosts', tag: 'dns-hosts', predefined: { 'local.example': ['198.51.100.5'] } },
          { type: 'https', tag: 'dns-direct', server: '1.1.1.1' },
          { type: 'https', tag: 'dns-remote', server: '8.8.8.8', detour: 'node-a' },
        ],
        rules: [
          { domain: ['local.example'], action: 'route', server: 'dns-hosts' },
          { domain: ['exact.example'], action: 'route', server: 'dns-remote' },
          { domain_suffix: ['sub.example'], action: 'route', server: 'dns-remote' },
          { domain_keyword: ['stream'], action: 'route', server: 'dns-remote' },
          { domain_regex: ['^cdn-[0-9]+\\.example$'], action: 'route', server: 'dns-remote' },
        ],
        final: 'dns-direct',
      },
      route: {
        rules: [
          { action: 'sniff' },
          { protocol: 'dns', action: 'hijack-dns' },
          { domain: ['local.example', 'exact.example'], outbound: 'proxy' },
          { domain_suffix: ['sub.example'], outbound: 'proxy' },
          { domain_keyword: ['stream'], outbound: 'proxy' },
          { domain_regex: ['^cdn-[0-9]+\\.example$'], outbound: 'proxy' },
          { domain: ['home.example'], outbound: 'direct' },
        ],
        final: 'direct',
      },
    });

    const summary = analyzeDnsRouteAlignment(text, VERIFIED_CORE);
    expect(summary.status).toBe('ready');
    expect(summary.findings).toEqual([]);
    expect(summary.unknownRules).toEqual([]);
    expect(summary.alignedCount).toBe(5);
  });

  it('splits partially aligned domain rules cleanly and detects fallback/direct mismatches', () => {
    const text = baseConfig({
      route: {
        rules: [
          { protocol: 'dns', action: 'hijack-dns' },
          { domain_suffix: ['ok-proxy.example', 'leaked.example'], outbound: 'proxy' },
        ],
        final: 'direct',
      },
    });

    const summary = analyzeDnsRouteAlignment(text, VERIFIED_CORE);
    expect(summary.status).toBe('ready');
    expect(summary.alignedCount).toBe(1);
    expect(summary.findings).toHaveLength(1);
    expect(summary.findings[0]).toMatchObject({
      routeOutbound: 'proxy',
      matcherKey: 'domain_suffix',
      items: ['leaked.example'],
      dnsMatch: { kind: 'final', server: 'dns-direct' },
      repair: {
        supported: true,
        strategy: 'extendRule',
        targetRuleIndex: 0,
        targetServer: 'dns-remote',
        items: ['leaked.example'],
      },
    });
  });

  it('recognizes catalog/inline domain rule_set mismatches as honest findings without automatic repair', () => {
    const text = baseConfig({
      dns: {
        servers: [
          { type: 'https', tag: 'dns-direct', server: '1.1.1.1' },
          { type: 'https', tag: 'dns-remote', server: '8.8.8.8', detour: 'proxy' },
        ],
        rules: [],
        final: 'dns-direct',
      },
      route: {
        rule_set: [
          {
            tag: 'custom-domains',
            type: 'inline',
            rules: [{ domain_suffix: ['inline-target.example'] }],
          },
        ],
        rules: [
          { protocol: 'dns', action: 'hijack-dns' },
          { rule_set: ['custom-domains'], outbound: 'proxy' },
          { rule_set: ['geosite-stream'], outbound: 'proxy' },
        ],
        final: 'direct',
      },
    });

    const summary = analyzeDnsRouteAlignment(text, VERIFIED_CORE, {
      domainRuleSetTags: new Set(['geosite-stream']),
    });
    expect(summary.status).toBe('ready');
    expect(summary.findings).toHaveLength(2);
    expect(summary.findings[0].repair).toEqual({ supported: false, reason: 'ruleSet' });
    expect(summary.findings[1].repair).toEqual({ supported: false, reason: 'ruleSet' });
  });

  it('returns honest unknown boundaries for missing ingress, duplicate keys, and ambiguous DNS servers', () => {
    const noHijack = baseConfig({
      route: { rules: [{ domain: ['a.example'], outbound: 'proxy' }], final: 'direct' },
    });
    expect(analyzeDnsRouteAlignment(noHijack, VERIFIED_CORE)).toMatchObject({
      status: 'unknown',
      unknownReason: 'ingress',
      findings: [],
    });

    const duplicateKeyText = `{\n  "route": {},\n  "route": {}\n}`;
    expect(analyzeDnsRouteAlignment(duplicateKeyText, VERIFIED_CORE)).toMatchObject({
      status: 'unknown',
      unknownReason: 'draft',
    });

    const complex = baseConfig({
      outbounds: [
        { type: 'direct', tag: 'direct' },
        {
          type: 'vless',
          tag: 'proxy',
          server: '198.51.100.1',
          server_port: 443,
          uuid: '00000000-0000-0000-0000-000000000000',
        },
        { type: 'selector', tag: 'mixed-group', outbounds: ['direct', 'proxy'] },
      ],
      dns: {
        servers: [
          { type: 'https', tag: 'dns-direct', server: '1.1.1.1' },
          { type: 'https', tag: 'dns-mixed-host', server: 'doh.example', domain_resolver: 'dns-direct' },
        ],
        rules: [{ domain: ['host-resolver.example'], action: 'route', server: 'dns-mixed-host' }],
        final: 'dns-direct',
      },
      route: {
        rules: [
          { protocol: 'dns', action: 'hijack-dns' },
          { ip_cidr: ['198.51.100.0/24'], outbound: 'proxy' },
          { domain: ['mixed-out.example'], outbound: 'mixed-group' },
          { domain: ['host-resolver.example'], outbound: 'proxy' },
          { rule_set: ['unknown-remote-set'], outbound: 'proxy' },
        ],
        final: 'direct',
      },
    });

    const complexSummary = analyzeDnsRouteAlignment(complex, VERIFIED_CORE);
    expect(complexSummary.status).toBe('ready');
    expect(complexSummary.findings).toEqual([]);
    expect(complexSummary.unknownRules).toEqual([
      { routeRuleIndex: 1, reason: 'unsupportedRule' },
      { routeRuleIndex: 2, reason: 'outbound' },
      { routeRuleIndex: 3, reason: 'server' },
      { routeRuleIndex: 4, reason: 'ruleSet' },
    ]);
  });

  it('guards non-Rule clash_mode and detects earlier overlapping route barriers as unknown precedence', () => {
    const text = baseConfig({
      experimental: { clash_api: { default_mode: 'Rule' } },
      route: {
        rules: [
          { protocol: 'dns', action: 'hijack-dns' },
          { clash_mode: 'Global', outbound: 'direct' },
          { domain_suffix: ['sub.example.com'], outbound: 'direct' },
          { domain: ['api.sub.example.com'], outbound: 'proxy' },
        ],
        final: 'direct',
      },
    });

    const summary = analyzeDnsRouteAlignment(text, VERIFIED_CORE);
    expect(summary.status).toBe('ready');
    expect(summary.findings).toEqual([]);
    expect(summary.unknownRules).toEqual([{ routeRuleIndex: 3, reason: 'precedence' }]);

    const mismatchWithClash = baseConfig({
      experimental: { clash_api: { default_mode: 'Rule' } },
      route: {
        rules: [
          { protocol: 'dns', action: 'hijack-dns' },
          { clash_mode: 'Direct', outbound: 'direct' },
          { domain: ['leak.example'], outbound: 'proxy' },
        ],
        final: 'direct',
      },
    });
    const clashSummary = analyzeDnsRouteAlignment(mismatchWithClash, VERIFIED_CORE);
    expect(clashSummary.findings).toHaveLength(1);
    expect(clashSummary.findings[0].clashRuleModeAssumed).toBe(true);
  });
});

describe('planDnsAlignmentRepair', () => {
  it('stages extendRule repair in-place while preserving JSONC comments and formatting', () => {
    const jsonc = `{
  // Keep top comment
  "inbounds": [{ "type": "mixed", "tag": "mixed-in" }],
  "outbounds": [
    { "type": "direct", "tag": "direct" },
    { "type": "vless", "tag": "proxy", "server": "198.51.100.1", "server_port": 443, "uuid": "00000000-0000-0000-0000-000000000000" }
  ],
  "dns": {
    "servers": [
      { "type": "https", "tag": "dns-direct", "server": "1.1.1.1" },
      { "type": "https", "tag": "dns-remote", "server": "8.8.8.8", "detour": "proxy" }
    ],
    "rules": [
      // Existing remote list
      { "domain_suffix": ["ok-proxy.example"], "action": "route", "server": "dns-remote" }
    ],
    "final": "dns-direct"
  },
  "route": {
    "rules": [
      { "domain_suffix": ["leaked.example"], "outbound": "proxy" }
    ],
    "final": "direct"
  }
}`;

    const before = analyzeDnsRouteAlignment(jsonc, VERIFIED_CORE);
    expect(before.findings).toHaveLength(1);
    expect(before.findings[0].repair.supported).toBe(true);

    const staged = planDnsAlignmentRepair(jsonc, VERIFIED_CORE, before.findings[0].id);
    expect(staged.ok).toBe(true);
    if (!staged.ok) throw new Error('expected repair to succeed');

    expect(staged.text).toContain('// Keep top comment');
    expect(staged.text).toContain('// Existing remote list');
    expect(staged.text).toContain('"leaked.example"');

    const after = analyzeDnsRouteAlignment(staged.text, VERIFIED_CORE);
    expect(after.status).toBe('ready');
    expect(after.findings).toEqual([]);
  });

  it('inserts ahead of intervening precedence blocker instead of blindly extending later rule, and handles stale revisions', () => {
    const text = baseConfig({
      dns: {
        servers: [
          { type: 'https', tag: 'dns-direct', server: '1.1.1.1' },
          { type: 'https', tag: 'dns-remote', server: '8.8.8.8', detour: 'proxy' },
        ],
        rules: [
          { domain_suffix: ['corp.example'], action: 'route', server: 'dns-direct' },
          { domain: ['ok.example'], action: 'route', server: 'dns-remote' },
        ],
        final: 'dns-direct',
      },
      route: {
        rules: [
          { protocol: 'dns', action: 'hijack-dns' },
          { domain: ['api.corp.example'], outbound: 'proxy' },
        ],
        final: 'direct',
      },
    });

    const summary = analyzeDnsRouteAlignment(text, VERIFIED_CORE);
    expect(summary.findings).toHaveLength(1);
    expect(summary.findings[0].repair).toMatchObject({
      supported: true,
      strategy: 'insertRule',
      insertIndex: 0,
      targetServer: 'dns-remote',
      items: ['api.corp.example'],
    });

    const staged = planDnsAlignmentRepair(text, VERIFIED_CORE, summary.findings[0].id);
    expect(staged.ok).toBe(true);
    if (!staged.ok) throw new Error('expected insertRule repair to succeed');
    expect(analyzeDnsRouteAlignment(staged.text, VERIFIED_CORE).findings).toEqual([]);

    // Concurrent edit that already fixed the domain makes the prior finding id stale.
    expect(planDnsAlignmentRepair(staged.text, VERIFIED_CORE, summary.findings[0].id)).toEqual({
      ok: false,
      reason: 'stale',
    });
  });

  it('marks unrepairable findings when core is unverified or conflicting DNS rule carries extra options', () => {
    const text = baseConfig({
      dns: {
        servers: [
          { type: 'https', tag: 'dns-direct', server: '1.1.1.1' },
          { type: 'https', tag: 'dns-remote', server: '8.8.8.8', detour: 'proxy' },
        ],
        rules: [{ domain: ['pin.example'], action: 'route', server: 'dns-direct', disable_cache: true }],
        final: 'dns-direct',
      },
      route: {
        rules: [
          { protocol: 'dns', action: 'hijack-dns' },
          { domain: ['pin.example'], outbound: 'proxy' },
        ],
        final: 'direct',
      },
    });

    const unverifiedSummary = analyzeDnsRouteAlignment(text, UNVERIFIED_CORE);
    expect(unverifiedSummary.findings[0].repair).toEqual({ supported: false, reason: 'core' });
    expect(planDnsAlignmentRepair(text, UNVERIFIED_CORE, unverifiedSummary.findings[0].id)).toEqual({
      ok: false,
      reason: 'core',
    });

    const verifiedSummary = analyzeDnsRouteAlignment(text, VERIFIED_CORE);
    expect(verifiedSummary.findings[0].repair).toEqual({ supported: false, reason: 'conflictingDnsRule' });
  });

  it('supports promoteFromString extendRule and replaceRuleServer strategies', () => {
    const stringExtendText = baseConfig({
      dns: {
        servers: [
          { type: 'https', tag: 'dns-direct', server: '1.1.1.1' },
          { type: 'https', tag: 'dns-remote', server: '8.8.8.8', detour: 'proxy' },
        ],
        rules: [{ domain: 'sibling.example', action: 'route', server: 'dns-remote' }],
        final: 'dns-direct',
      },
      route: {
        rules: [
          { protocol: 'dns', action: 'hijack-dns' },
          { domain: ['sibling.example', 'promoted.example'], outbound: 'proxy' },
        ],
        final: 'direct',
      },
    });
    const promoteSummary = analyzeDnsRouteAlignment(stringExtendText, VERIFIED_CORE);
    expect(promoteSummary.findings[0].repair).toMatchObject({
      supported: true,
      strategy: 'extendRule',
      promoteFromString: true,
      items: ['promoted.example'],
    });
    const promoted = planDnsAlignmentRepair(stringExtendText, VERIFIED_CORE, promoteSummary.findings[0].id);
    if (!promoted.ok) throw new Error('expected promoteFromString repair to succeed');
    expect(analyzeDnsRouteAlignment(promoted.text, VERIFIED_CORE).findings).toEqual([]);

    const replaceServerText = baseConfig({
      dns: {
        servers: [
          { type: 'https', tag: 'dns-direct', server: '1.1.1.1' },
          { type: 'https', tag: 'dns-remote', server: '8.8.8.8', detour: 'proxy' },
        ],
        rules: [{ domain_suffix: ['exact-mismatch.example'], action: 'route', server: 'dns-direct' }],
        final: 'dns-direct',
      },
      route: {
        rules: [
          { protocol: 'dns', action: 'hijack-dns' },
          { domain_suffix: ['exact-mismatch.example'], outbound: 'proxy' },
        ],
        final: 'direct',
      },
    });
    const replaceSummary = analyzeDnsRouteAlignment(replaceServerText, VERIFIED_CORE);
    expect(replaceSummary.findings[0].repair).toMatchObject({
      supported: true,
      strategy: 'replaceRuleServer',
      targetRuleIndex: 0,
      targetServer: 'dns-remote',
    });
    const replaced = planDnsAlignmentRepair(replaceServerText, VERIFIED_CORE, replaceSummary.findings[0].id);
    if (!replaced.ok) throw new Error('expected replaceRuleServer repair to succeed');
    expect(analyzeDnsRouteAlignment(replaced.text, VERIFIED_CORE).findings).toEqual([]);
  });
});

describe('corpus and stand fixture alignment', () => {
  it('detects exact repairable and unrepairable mismatches on STAND_CONFIG_FIXTURE and repairs safely', () => {
    expect(analyzeDnsRouteAlignment(JSON.stringify(CONFIG_FIXTURE, null, 2), VERIFIED_CORE).findings).toHaveLength(2);
    const standText = JSON.stringify(STAND_CONFIG_FIXTURE, null, 2);
    const summary = analyzeDnsRouteAlignment(standText, VERIFIED_CORE);

    expect(summary.status).toBe('ready');
    const summaryRows = summary.findings.map((finding) => ({
      items: finding.items,
      routeOutbound: finding.routeOutbound,
      supported: finding.repair.supported,
      strategy: finding.repair.supported ? finding.repair.strategy : finding.repair.reason,
    }));

    expect(summaryRows).toEqual([
      {
        items: ['media-c.example'],
        routeOutbound: 'alt-fallback',
        supported: true,
        strategy: 'extendRule',
      },
      {
        items: ['video-g.example', 'video-h.example', 'video-i.example'],
        routeOutbound: 'proxy',
        supported: true,
        strategy: 'extendRule',
      },
      {
        items: ['example.com'],
        routeOutbound: 'media',
        supported: false,
        strategy: 'noCompatibleServer',
      },
      {
        items: ['docs.example.com'],
        routeOutbound: 'server-b',
        supported: false,
        strategy: 'noCompatibleServer',
      },
    ]);

    let nextText = standText;
    for (const finding of summary.findings) {
      if (!finding.repair.supported) continue;
      const res = planDnsAlignmentRepair(nextText, VERIFIED_CORE, finding.id);
      expect(res.ok).toBe(true);
      if (res.ok) nextText = res.text;
    }

    const after = analyzeDnsRouteAlignment(nextText, VERIFIED_CORE);
    expect(after.status).toBe('ready');
    expect(after.findings.map((finding) => finding.items)).toEqual([['example.com'], ['docs.example.com']]);
  });

  it('evaluates repository corpus configs without false heuristics', () => {
    expect(analyzeDnsRouteAlignment(routerLikeCorpus, VERIFIED_CORE).status).toBe('ready');
    const handwritten = analyzeDnsRouteAlignment(handwrittenCorpus, VERIFIED_CORE);
    expect(handwritten.status).toBe('ready');
    expect(handwritten.findings).toEqual([]);
    const namedRules = analyzeDnsRouteAlignment(namedRulesCorpus, VERIFIED_CORE);
    expect(namedRules.status).toBe('ready');
    expect(namedRules.findings).toEqual([]);
    const minimal = analyzeDnsRouteAlignment(minimalCorpus, VERIFIED_CORE);
    expect(minimal.status).toBe('ready');
    expect(minimal.findings).toEqual([]);
    expect(analyzeDnsRouteAlignment(unknownNodesCorpus, VERIFIED_CORE).status).toBe('unknown');
  });
});
