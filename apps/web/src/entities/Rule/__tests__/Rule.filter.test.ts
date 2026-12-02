import { describe, expect, it } from 'vitest';

import {
  filterRules,
  parseRuleSearch,
  toDeviceFilter,
  toDeviceGroups,
  toDeviceParam,
  toTargetFilter,
  toTargetGroups,
  toTargetParam,
  type RuleDeviceOption,
} from '../model/Rule.filter';
import { RULE_TARGET } from '../model/Rule.model';
import type { RuleRow } from '../model/Rule.model';

function makeRule(overrides: Partial<RuleRow> = {}): RuleRow {
  return {
    id: '0',
    index: 1,
    name: null,
    matchers: [{ key: 'rule_set', values: ['google-ip'] }],
    group: null,
    invert: false,
    target: 'us-west-fallback',
    targetKind: RULE_TARGET.Outbound,
    targetDetail: null,
    isCatchAll: false,
    recognized: true,
    searchText: 'rule_set google-ip us-west-fallback',
    ...overrides,
  };
}

describe('rule search', () => {
  const rules = [makeRule()];

  it('an empty query lets everything through', () => {
    expect(filterRules(rules, '', [])).toHaveLength(1);
  });

  it('is case-insensitive', () => {
    expect(filterRules(rules, 'GOOGLE', [])).toHaveLength(1);
  });

  it('requires all words to match', () => {
    expect(filterRules(rules, 'google fallback', [])).toHaveLength(1);
    expect(filterRules(rules, 'google direct', [])).toHaveLength(0);
  });
});

describe('rule outbounds', () => {
  it('counts rules and puts frequent ones first', () => {
    const rules = [
      makeRule({ id: '0', target: 'direct' }),
      makeRule({ id: '1', target: 'proxy' }),
      makeRule({ id: '2', target: 'proxy' }),
    ];

    expect(toTargetGroups(rules)).toEqual([
      { target: 'proxy', kind: RULE_TARGET.Outbound, count: 2 },
      { target: 'direct', kind: RULE_TARGET.Outbound, count: 1 },
    ]);
  });

  it('counts an action on a par with an outbound: for filtering it is the same kind of outbound', () => {
    const rules = [makeRule({ id: '0', target: 'sniff', targetKind: RULE_TARGET.Action }), makeRule({ id: '1' })];

    expect(toTargetGroups(rules).map(({ target, kind }) => [target, kind])).toEqual([
      ['sniff', RULE_TARGET.Action],
      ['us-west-fallback', RULE_TARGET.Outbound],
    ]);
  });

  it('keeps every outbound of the list and counts only the rows the other filters leave', () => {
    const rules = [
      makeRule({ id: '0', target: 'direct' }),
      makeRule({ id: '1', target: 'proxy' }),
      makeRule({ id: '2', target: 'proxy' }),
    ];

    expect(toTargetGroups(rules, [rules[0]])).toEqual([
      { target: 'proxy', kind: RULE_TARGET.Outbound, count: 0 },
      { target: 'direct', kind: RULE_TARGET.Outbound, count: 1 },
    ]);
  });
});

describe('rule filtering', () => {
  const rules = [
    makeRule({ id: '0', target: 'direct', searchText: 'clash_mode Direct direct' }),
    makeRule({ id: '1', target: 'proxy', searchText: 'rule_set github proxy' }),
  ];

  it('narrows by outbound', () => {
    expect(filterRules(rules, '', ['proxy']).map((rule) => rule.id)).toEqual(['1']);
  });

  it('takes rules of any selected outbound', () => {
    expect(filterRules(rules, '', ['direct', 'proxy']).map((rule) => rule.id)).toEqual(['0', '1']);
  });

  it('combines outbound and query', () => {
    expect(filterRules(rules, 'github', ['direct'])).toEqual([]);
    expect(filterRules(rules, 'github', ['proxy']).map((rule) => rule.id)).toEqual(['1']);
  });
});

describe('filter by rule set', () => {
  const rules = [
    makeRule({ id: '0', matchers: [{ key: 'rule_set', values: ['geoip-ru', 'geosite-ru'] }] }),
    makeRule({
      id: '1',
      matchers: [],
      group: {
        mode: 'and',
        invert: false,
        children: [
          { matchers: [{ key: 'network', values: ['udp'] }], group: null },
          { matchers: [{ key: 'rule_set', values: ['geosite-ru'] }], group: null },
        ],
      },
    }),
    // A rule set tag in another condition is not a reference to a rule set.
    makeRule({ id: '2', matchers: [{ key: 'domain_suffix', values: ['geosite-ru'] }] }),
  ];

  it('takes rules that refer to the rule set, including from a nested branch', () => {
    expect(filterRules(rules, '', [], 'geosite-ru').map((rule) => rule.id)).toEqual(['0', '1']);
  });

  it('does not confuse a rule set with a substring match', () => {
    expect(filterRules(rules, '', [], 'geosite')).toEqual([]);
  });
});

describe('rule filter in the address', () => {
  it('accepts a rule number and a rule set', () => {
    expect(parseRuleSearch({ rule: '3', rule_set: 'geoip-ru' })).toEqual({ rule: 3, rule_set: 'geoip-ru' });
  });

  it('keeps a guarded rule number and its revision together', () => {
    expect(parseRuleSearch({ rule: '3', ruleEtag: '"applied"' })).toEqual({ rule: 3, ruleEtag: '"applied"' });
    expect(parseRuleSearch({ rule: '3', ruleEtag: '' })).toEqual({});
  });

  // The router parses a hand-typed `?rule_set=123` as a number: a tag of digits
  // stays a tag and does not drop the rule number along with it.
  it('a tag of digits is read as a string', () => {
    expect(parseRuleSearch({ rule: 3, rule_set: 123 })).toEqual({ rule: 3, rule_set: '123' });
  });

  it('reads one outbound as a string and several as a list', () => {
    expect(toTargetFilter(parseRuleSearch({ target: 'proxy' }).target)).toEqual(['proxy']);
    expect(toTargetFilter(parseRuleSearch({ target: ['proxy', 'direct'] }).target)).toEqual(['proxy', 'direct']);
    expect(toTargetFilter(parseRuleSearch({}).target)).toEqual([]);
  });

  it('a list of outbounds stays a list, with tags of digits read as strings', () => {
    expect(parseRuleSearch({ target: [1, 'proxy'] })).toEqual({ target: ['1', 'proxy'] });
  });

  it('writes one outbound as a string and drops an empty selection', () => {
    expect(toTargetParam(['proxy'])).toBe('proxy');
    expect(toTargetParam(['proxy', 'direct'])).toEqual(['proxy', 'direct']);
    expect(toTargetParam([])).toBeUndefined();
  });

  it('an empty rule set discards the whole filter', () => {
    expect(parseRuleSearch({ rule: 3, rule_set: '' })).toEqual({});
  });

  it('reads one device as a string, several as a list, and drops an empty value', () => {
    expect(toDeviceFilter(parseRuleSearch({ device: 'aa:bb:cc:00:00:70' }).device)).toEqual(['aa:bb:cc:00:00:70']);
    expect(toDeviceFilter(parseRuleSearch({ device: ['aa:bb:cc:00:00:70', '192.168.1.120'] }).device)).toEqual([
      'aa:bb:cc:00:00:70',
      '192.168.1.120',
    ]);
    expect(toDeviceFilter(parseRuleSearch({}).device)).toEqual([]);
    expect(parseRuleSearch({ rule: 3, device: '' })).toEqual({});
    expect(parseRuleSearch({ rule: 3, device: [] })).toEqual({});
  });

  it('writes one device as a string and drops an empty selection', () => {
    expect(toDeviceParam(['aa:bb:cc:00:00:70'])).toBe('aa:bb:cc:00:00:70');
    expect(toDeviceParam(['aa:bb:cc:00:00:70', 'aa:bb:cc:00:01:04'])).toEqual([
      'aa:bb:cc:00:00:70',
      'aa:bb:cc:00:01:04',
    ]);
    expect(toDeviceParam([])).toBeUndefined();
  });
});

describe('LAN device facet and filtering', () => {
  const devices: readonly RuleDeviceOption[] = [
    { id: 'aa:bb:cc:00:00:40', ip: '192.168.1.36', mac: 'aa:bb:cc:00:00:40', label: '192.168.1.36' },
    { id: 'aa:bb:cc:00:01:04', ip: '192.168.1.120', mac: 'aa:bb:cc:00:01:04', label: 'iphone-guest' },
    { id: 'aa:bb:cc:00:00:70', ip: '192.168.1.60', mac: 'aa:bb:cc:00:00:70', label: 'Ноутбук' },
    { id: 'aa:bb:cc:00:0f:ff', ip: '', mac: 'aa:bb:cc:00:0f:ff', label: 'Принтер' },
  ];

  const rules: RuleRow[] = [
    makeRule({
      id: 'exact-laptop',
      target: 'proxy',
      matchers: [{ key: 'source_ip_cidr', values: ['192.168.1.60/32'] }],
      searchText: 'source_ip_cidr 192.168.1.60/32 proxy',
    }),
    makeRule({
      id: 'shared-lan',
      target: 'direct',
      matchers: [{ key: 'source_ip_cidr', values: ['192.168.1.0/24'] }],
      searchText: 'source_ip_cidr 192.168.1.0/24 direct',
    }),
    makeRule({
      id: 'printer-mac',
      target: 'direct',
      matchers: [{ key: 'source_mac_address', values: ['AA:BB:CC:00:0F:FF'] }],
      searchText: 'source_mac_address AA:BB:CC:00:0F:FF direct',
    }),
    makeRule({
      id: 'general-domain',
      target: 'proxy',
      matchers: [{ key: 'domain_suffix', values: ['example.org'] }],
      searchText: 'domain_suffix example.org proxy',
    }),
    makeRule({
      id: 'unknown-hostname',
      target: 'direct',
      matchers: [{ key: 'source_hostname', values: ['laptop'] }],
      searchText: 'source_hostname laptop direct',
    }),
    makeRule({
      id: 'unrecognized',
      target: 'quantum-teleport',
      targetKind: RULE_TARGET.Action,
      recognized: false,
      matchers: [{ key: 'source_ip_cidr', values: ['192.168.1.60/32'] }],
      searchText: 'source_ip_cidr 192.168.1.60/32 quantum-teleport',
    }),
  ];

  it('orders named devices before unnamed addresses independently of counts and counts exact and shared matches', () => {
    const groups = toDeviceGroups(devices, rules);

    expect(groups.map((group) => [group.label, group.count])).toEqual([
      ['iphone-guest', 1],
      ['Ноутбук', 2],
      ['Принтер', 1],
      ['192.168.1.36', 1],
    ]);
  });

  it('updates device counters from the rows left by other filters while keeping zero-count devices', () => {
    const proxyOnly = rules.filter((rule) => rule.target === 'proxy');
    const groups = toDeviceGroups(devices, proxyOnly);

    expect(groups.map((group) => [group.label, group.count])).toEqual([
      ['iphone-guest', 0],
      ['Ноутбук', 1],
      ['Принтер', 0],
      ['192.168.1.36', 0],
    ]);
  });

  it('filters by one device (exact and shared) and combines multiple devices with OR', () => {
    expect(filterRules(rules, '', [], null, { selected: ['aa:bb:cc:00:00:70'], devices }).map((r) => r.id)).toEqual([
      'exact-laptop',
      'shared-lan',
    ]);
    expect(
      filterRules(rules, '', [], null, {
        selected: ['aa:bb:cc:00:00:70', 'aa:bb:cc:00:0f:ff'],
        devices,
      }).map((r) => r.id)
    ).toEqual(['exact-laptop', 'shared-lan', 'printer-mac']);
  });

  it('resolves an IP address in the device filter and combines with outbound and query using AND', () => {
    expect(filterRules(rules, '', ['proxy'], null, { selected: ['192.168.1.60'], devices }).map((r) => r.id)).toEqual([
      'exact-laptop',
    ]);
    expect(filterRules(rules, 'ноутбук', [], null, { selected: [], devices }).map((r) => r.id)).toEqual([
      'exact-laptop',
      'shared-lan',
    ]);
    expect(filterRules(rules, 'ноутбук proxy', [], null, { selected: [], devices }).map((r) => r.id)).toEqual([
      'exact-laptop',
    ]);
  });
});
