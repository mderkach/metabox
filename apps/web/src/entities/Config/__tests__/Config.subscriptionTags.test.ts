import { describe, expect, it } from 'vitest';

import { CONFIG_SECTION, readRuleSetTags } from '../model/Config.model';
import {
  hasSubscriptionTagConflict,
  isCacheWriterNode,
  readCacheWriterTags,
  readSubscriptionTagReservations,
} from '../model/Config.subscriptionTags';

const TEXT = `{
  // Tags are compared verbatim; the URL does not reserve a tag.
  "providers": [
    { "type": "remote", "tag": "one", "url": "https://example.test/sub" },
    { "type": "remote", "tag": "", "url": "https://example.test/sub" },
    { "type": "local", "tag": "local-sub" },
    { "type": "remote", "tag": " spaced ", "url": "https://example.test/sub" },
  ],
  "endpoints": [
    { "type": "wireguard", "tag": "wg" },
    { "type": "warp", "tag": "" },
    { "type": "warp", "tag": "warp-tag" },
  ],
  "route": {
    "rule_set": [
      { "type": "inline", "tag": "inline-set" },
      { "type": "local", "tag": "local-set" },
      { "tag": "implicit-inline" },
      { "type": "remote", "tag": "catalog" },
      { "type": "remote", "tag": ["multi-a", "multi-b"] },
    ],
  },
  "outbounds": [
    { "type": "direct", "tag": "direct" },
    { "type": "masque", "tag": "" },
    { "type": "masque", "tag": "masque-tag" },
  ],
}`;

describe('shared cache writer tag reservations', () => {
  it('reads both scalar and listable rule_set tags', () => {
    expect(readRuleSetTags(TEXT)).toEqual([
      'inline-set',
      'local-set',
      'implicit-inline',
      'catalog',
      'multi-a',
      'multi-b',
    ]);
  });

  it('collects tags from JSONC, including numeric defaults, only across shared cache writers', () => {
    expect(readCacheWriterTags(TEXT)).toEqual([
      'one',
      '1',
      ' spaced ',
      'catalog',
      'multi-a',
      'multi-b',
      '1',
      'warp-tag',
      '1',
      'masque-tag',
    ]);
    expect(readSubscriptionTagReservations(TEXT, CONFIG_SECTION.Providers, undefined, 'remote')).toContain(
      'masque-tag'
    );
    expect(readSubscriptionTagReservations(TEXT, CONFIG_SECTION.Providers, undefined, 'local')).toEqual([]);
    expect(readSubscriptionTagReservations(TEXT, CONFIG_SECTION.Endpoints, undefined, 'wireguard')).toEqual([]);
    expect(readSubscriptionTagReservations(TEXT, CONFIG_SECTION.Endpoints, undefined, 'warp')).toContain('catalog');
    expect(readSubscriptionTagReservations(TEXT, CONFIG_SECTION.Outbounds, undefined, 'vless')).toEqual([]);
    expect(readSubscriptionTagReservations(TEXT, CONFIG_SECTION.Outbounds, undefined, 'masque')).toContain('multi-b');
    expect(readSubscriptionTagReservations(TEXT, CONFIG_SECTION.RuleSet, undefined, 'inline')).toEqual([]);
    expect(readSubscriptionTagReservations(TEXT, CONFIG_SECTION.RuleSet, undefined, 'remote')).toContain('warp-tag');
    expect(isCacheWriterNode(CONFIG_SECTION.Outbounds, 'masque')).toBe(true);
    expect(isCacheWriterNode(CONFIG_SECTION.Outbounds, 'vless')).toBe(false);
  });

  it('rejects changes to a reserved shared-cache tag and accepts non-cache profiles or distinct tags', () => {
    expect(hasSubscriptionTagConflict(TEXT, ['providers', 0], 'catalog')).toBe(true);
    expect(hasSubscriptionTagConflict(TEXT, ['providers', 0], 'multi-a')).toBe(true);
    expect(hasSubscriptionTagConflict(TEXT, ['providers', 0], 'warp-tag')).toBe(true);
    expect(hasSubscriptionTagConflict(TEXT, ['providers', 0], 'masque-tag')).toBe(true);
    expect(hasSubscriptionTagConflict(TEXT, ['providers', 0], 'inline-set')).toBe(false);
    expect(hasSubscriptionTagConflict(TEXT, ['providers', 0], 'wg')).toBe(false);
    expect(hasSubscriptionTagConflict(TEXT, ['providers', 0], 'direct')).toBe(false);
    expect(hasSubscriptionTagConflict(TEXT, ['providers', 0], 'spaced')).toBe(false);
    expect(hasSubscriptionTagConflict(TEXT, ['providers', 0], 'new')).toBe(false);

    expect(hasSubscriptionTagConflict(TEXT, ['endpoints', 2], 'catalog')).toBe(true);
    expect(hasSubscriptionTagConflict(TEXT, ['endpoints', 0], 'catalog')).toBe(false);
    expect(hasSubscriptionTagConflict(TEXT, ['endpoints', 0], 'catalog', 'warp')).toBe(true);

    expect(hasSubscriptionTagConflict(TEXT, ['outbounds', 2], 'multi-b')).toBe(true);
    expect(hasSubscriptionTagConflict(TEXT, ['outbounds', 0], 'multi-b')).toBe(false);
    expect(hasSubscriptionTagConflict(TEXT, ['outbounds', 0], 'multi-b', 'masque')).toBe(true);
  });

  it('leaves an unchanged tag alone even when the imported config already contains a conflict', () => {
    const text =
      '{"providers":[{"type":"remote","tag":"catalog"}],"route":{"rule_set":[{"type":"remote","tag":"catalog"}]}}';

    expect(hasSubscriptionTagConflict(text, ['providers', 0], 'catalog')).toBe(false);
  });
});
