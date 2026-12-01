import { describe, expect, it } from 'vitest';

import { toRuleRowsFromNodes } from '../model/Rule.adapter';
import { DEVICE_RULE_MATCH, filterRulesByDevice, matchRuleToDevice } from '../model/Rule.device';

const LAPTOP = { ip: '192.168.1.60', mac: 'aa:bb:cc:00:00:70' };
const OTHER = { ip: '192.168.1.120', mac: 'aa:bb:cc:00:01:04' };
const NO_IP = { ip: '', mac: 'aa:bb:cc:00:0f:ff' };
const IPV6_DEVICE = { ip: 'fd00::60', mac: 'aa:bb:cc:00:00:71' };

function classify(node: unknown, device = LAPTOP) {
  const [rule] = toRuleRowsFromNodes([node]);
  return matchRuleToDevice(rule, device);
}

describe('matchRuleToDevice', () => {
  it('matches exact host IPv4, IPv6 and MAC conditions and rejects disjoint targets', () => {
    expect(classify({ source_ip_cidr: '192.168.1.60', outbound: 'proxy' })).toBe(DEVICE_RULE_MATCH.Exact);
    expect(classify({ source_ip_cidr: ['192.168.1.60/32'], outbound: 'proxy' })).toBe(DEVICE_RULE_MATCH.Exact);
    expect(classify({ source_mac_address: ['AA:BB:CC:00:00:70'], outbound: 'proxy' })).toBe(DEVICE_RULE_MATCH.Exact);
    expect(classify({ source_ip_cidr: ['fd00::60/128'], outbound: 'proxy' }, IPV6_DEVICE)).toBe(
      DEVICE_RULE_MATCH.Exact
    );

    expect(classify({ source_ip_cidr: ['192.168.1.60/32'], outbound: 'proxy' }, OTHER)).toBe(DEVICE_RULE_MATCH.None);
    expect(classify({ source_ip_cidr: ['fd00::/64'], outbound: 'proxy' }, LAPTOP)).toBe(DEVICE_RULE_MATCH.None);
    expect(classify({ source_mac_address: ['aa:bb:cc:00:00:70'], outbound: 'proxy' }, OTHER)).toBe(
      DEVICE_RULE_MATCH.None
    );
  });

  it('classifies overlapping subnets and multi-device lists as shared', () => {
    expect(classify({ source_ip_cidr: ['192.168.1.0/24'], outbound: 'proxy' })).toBe(DEVICE_RULE_MATCH.Shared);
    expect(classify({ source_ip_cidr: ['192.168.1.60/32', '192.168.1.120/32'], outbound: 'proxy' })).toBe(
      DEVICE_RULE_MATCH.Shared
    );
    expect(classify({ source_mac_address: ['aa:bb:cc:00:00:70', 'aa:bb:cc:00:01:04'], outbound: 'proxy' })).toBe(
      DEVICE_RULE_MATCH.Shared
    );
    expect(classify({ source_ip_cidr: ['fd00::/64'], outbound: 'proxy' }, IPV6_DEVICE)).toBe(DEVICE_RULE_MATCH.Shared);
  });

  it('ignores non-device rules and transport-only source_port conditions', () => {
    expect(classify({ action: 'sniff' })).toBe(DEVICE_RULE_MATCH.None);
    expect(classify({ domain_suffix: ['example.org'], outbound: 'proxy' })).toBe(DEVICE_RULE_MATCH.None);
    expect(classify({ source_port: [25565], outbound: 'direct' })).toBe(DEVICE_RULE_MATCH.None);
    expect(classify({ source_ip_cidr: ['192.168.1.60/32'], source_port: [25565], outbound: 'direct' })).toBe(
      DEVICE_RULE_MATCH.Exact
    );
  });

  it('handles devices without a current IP without blaming other devices rules', () => {
    expect(classify({ source_ip_cidr: ['192.168.1.60/32'], outbound: 'proxy' }, NO_IP)).toBe(DEVICE_RULE_MATCH.None);
    expect(classify({ source_mac_address: [NO_IP.mac], outbound: 'proxy' }, NO_IP)).toBe(DEVICE_RULE_MATCH.Exact);
    expect(
      classify({ source_ip_cidr: ['192.168.1.60/32'], source_mac_address: [NO_IP.mac], outbound: 'proxy' }, NO_IP)
    ).toBe(DEVICE_RULE_MATCH.None);
  });

  it('marks inverted source rules and unattributable source conditions as unknown', () => {
    expect(classify({ source_ip_cidr: ['192.168.1.60/32'], invert: true, outbound: 'proxy' })).toBe(
      DEVICE_RULE_MATCH.Unknown
    );
    expect(classify({ domain_suffix: ['example.org'], invert: true, outbound: 'proxy' })).toBe(DEVICE_RULE_MATCH.None);
    expect(classify({ source_hostname: ['laptop'], outbound: 'proxy' })).toBe(DEVICE_RULE_MATCH.Unknown);
    expect(classify({ source_geoip: ['private'], outbound: 'direct' })).toBe(DEVICE_RULE_MATCH.Unknown);
    expect(classify({ source_ip_is_private: true, outbound: 'direct' })).toBe(DEVICE_RULE_MATCH.Unknown);
    expect(classify({ rule_set: ['lan'], rule_set_ip_cidr_match_source: true, outbound: 'direct' })).toBe(
      DEVICE_RULE_MATCH.Unknown
    );
    expect(classify({ rule_set: ['lan'], rule_set_ip_cidr_match_source: false, outbound: 'direct' })).toBe(
      DEVICE_RULE_MATCH.None
    );
    expect(classify({ source_ip_cidr: ['not-a-cidr'], outbound: 'proxy' })).toBe(DEVICE_RULE_MATCH.Unknown);
    expect(classify({ unknown_field: true, outbound: 'proxy' })).toBe(DEVICE_RULE_MATCH.Unknown);
  });

  it('handles mixed conjunctive and disjunctive logical rules cleanly', () => {
    expect(
      classify({
        source_ip_cidr: ['192.168.1.120/32'],
        source_hostname: ['laptop'],
        outbound: 'proxy',
      })
    ).toBe(DEVICE_RULE_MATCH.None);

    expect(
      classify({
        source_ip_cidr: ['192.168.1.60/32'],
        source_hostname: ['laptop'],
        outbound: 'proxy',
      })
    ).toBe(DEVICE_RULE_MATCH.Unknown);

    expect(
      classify({
        type: 'logical',
        mode: 'and',
        rules: [{ source_ip_cidr: ['192.168.1.60/32'] }, { domain_suffix: ['example.org'] }],
        outbound: 'proxy',
      })
    ).toBe(DEVICE_RULE_MATCH.Exact);

    expect(
      classify({
        type: 'logical',
        mode: 'or',
        rules: [{ source_ip_cidr: ['192.168.1.60/32'] }, { source_ip_cidr: ['192.168.1.120/32'] }],
        outbound: 'proxy',
      })
    ).toBe(DEVICE_RULE_MATCH.Shared);

    expect(
      classify({
        type: 'logical',
        mode: 'or',
        rules: [{ source_ip_cidr: ['192.168.1.60/32'] }, { domain_suffix: ['example.org'] }],
        outbound: 'proxy',
      })
    ).toBe(DEVICE_RULE_MATCH.Shared);

    expect(
      classify({
        type: 'logical',
        mode: 'or',
        rules: [{ source_ip_cidr: ['192.168.1.120/32'] }, { domain_suffix: ['example.org'] }],
        outbound: 'proxy',
      })
    ).toBe(DEVICE_RULE_MATCH.None);

    expect(
      classify({
        type: 'logical',
        mode: 'and',
        invert: true,
        rules: [{ source_ip_cidr: ['192.168.1.60/32'] }],
        outbound: 'proxy',
      })
    ).toBe(DEVICE_RULE_MATCH.Unknown);
  });

  it('preserves rule order when filtering rules for a device', () => {
    const rules = toRuleRowsFromNodes([
      { domain: ['general.example'], outbound: 'direct' },
      { source_ip_cidr: ['192.168.1.60/32'], domain: ['a.example'], outbound: 'proxy' },
      { source_ip_cidr: ['192.168.1.0/24'], outbound: 'alt' },
      { source_hostname: ['laptop'], outbound: 'direct' },
    ]);

    const result = filterRulesByDevice(rules, LAPTOP);

    expect(result.matched.map(({ rule, match }) => [rule.index, match])).toEqual([
      [2, DEVICE_RULE_MATCH.Exact],
      [3, DEVICE_RULE_MATCH.Shared],
    ]);
    expect(result.unknown.map(({ index }) => index)).toEqual([4]);
  });
});
