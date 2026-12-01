import { describe, expect, it } from 'vitest';

import { findOutboundReferences, findReferences } from '../model/Config.references';

const CONFIG = JSON.stringify({
  outbounds: [
    { type: 'direct', tag: 'direct' },
    { type: 'vless', tag: 'nl', server: 'nl.example' },
    { type: 'vless', tag: 'de', server: 'nl', detour: 'direct' },
    { type: 'urltest', tag: 'auto', outbounds: ['nl', 'direct'] },
  ],
  route: {
    rules: [
      { domain: ['a.example'], outbound: 'nl' },
      { type: 'logical', mode: 'and', rules: [{ rule_set: ['ads'] }, { domain: ['nl'] }], outbound: 'direct' },
      { domain: ['b.example'], outbound: 'direct' },
      { action: 'route', outbound: 'nl' },
    ],
    final: 'nl',
  },
});

describe('findReferences', () => {
  it('names rules, group members and parameters that point to the tag', () => {
    expect(findReferences(CONFIG, 'nl')).toEqual([
      { kind: 'node', section: 'outbounds', name: 'auto' },
      { kind: 'rule', index: 1 },
      { kind: 'rule', index: 4 },
      { kind: 'setting', path: 'route.final' },
    ]);
  });

  it('skips a field that holds the same string but is not a tag reference', () => {
    const references = findReferences(CONFIG, 'nl');

    expect(references).not.toContainEqual({ kind: 'node', section: 'outbounds', name: 'de' });
    expect(references).not.toContainEqual({ kind: 'rule', index: 2 });
  });

  it('follows references into nested logical rules', () => {
    expect(findReferences(CONFIG, 'ads')).toEqual([{ kind: 'rule', index: 2 }]);
  });

  it('does not count the node own tag or a type of the same name', () => {
    expect(findReferences(CONFIG, 'direct')).toEqual([
      { kind: 'node', section: 'outbounds', name: 'de' },
      { kind: 'node', section: 'outbounds', name: 'auto' },
      { kind: 'rule', index: 2 },
      { kind: 'rule', index: 3 },
    ]);
  });

  it('names a fallback group whose member is the tag', () => {
    const config = JSON.stringify({
      outbounds: [
        { type: 'vless', tag: 'nl', server: 'nl.example' },
        { type: 'fallback', tag: 'backup', outbounds: ['nl'] },
      ],
    });

    expect(findReferences(config, 'nl')).toEqual([{ kind: 'node', section: 'outbounds', name: 'backup' }]);
  });

  it('follows fields the fork leaves without a reference mark', () => {
    const config = JSON.stringify({
      outbounds: [{ type: 'vless', tag: 'nl', server: 'nl.example' }],
      experimental: { v2ray_api: { stats: { enabled: true, outbounds: ['nl'] } } },
    });

    expect(findReferences(config, 'nl')).toEqual([{ kind: 'setting', path: 'experimental.v2ray_api.stats.outbounds' }]);
  });

  it('finds nothing for a node nobody points to', () => {
    expect(findReferences(CONFIG, 'auto')).toEqual([]);
  });
});

describe('findOutboundReferences', () => {
  it('returns outbound-targeting references with 1-based indices and excludes non-outbound sections', () => {
    const config = JSON.stringify({
      inbounds: [{ type: 'tun', tag: 'auto', detour: 'proxy' }],
      outbounds: [
        { type: 'direct', tag: 'direct' },
        { type: 'urltest', tag: 'proxy', outbounds: ['direct'] },
        { type: 'selector', tag: 'main', outbounds: ['proxy'], default: 'proxy' },
        { type: 'vless', tag: 'hop', server: 'hop.example', detour: 'proxy' },
      ],
      providers: [{ type: 'remote', tag: 'proxy', url: 'https://example.com', download_detour: 'proxy' }],
      route: {
        rule_set: [{ type: 'remote', tag: 'proxy', url: 'https://example.com/rs.srs', download_detour: 'proxy' }],
        rules: [
          { rule_set: ['proxy'], server: 'proxy', outbound: 'direct' },
          { type: 'logical', mode: 'and', rules: [{ domain: ['a.example'] }], outbound: 'proxy' },
        ],
        final: 'proxy',
        default_domain_resolver: 'proxy',
      },
      dns: {
        servers: [{ type: 'https', tag: 'proxy', server: '1.1.1.1', detour: 'proxy' }],
        rules: [{ server: 'proxy' }],
        final: 'proxy',
      },
      experimental: {
        clash_api: { external_ui_download_detour: 'proxy' },
      },
    });

    expect(findOutboundReferences(config, 'proxy')).toEqual([
      { kind: 'node', section: 'inbounds', name: 'auto', index: 1 },
      { kind: 'node', section: 'outbounds', name: 'main', index: 3 },
      { kind: 'node', section: 'outbounds', name: 'hop', index: 4 },
      { kind: 'node', section: 'providers', name: 'proxy', index: 1 },
      { kind: 'node', section: 'ruleSet', name: 'proxy', index: 1 },
      { kind: 'rule', index: 2 },
      { kind: 'setting', path: 'route.final' },
      { kind: 'node', section: 'dns', name: 'proxy', index: 1 },
      { kind: 'setting', path: 'experimental.clash_api.external_ui_download_detour' },
    ]);
  });
});
