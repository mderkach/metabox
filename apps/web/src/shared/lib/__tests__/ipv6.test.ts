import { describe, expect, it } from 'vitest';

import { ipv6CidrContains, parseIpv6Cidr } from '../ipv6';

function addressOf(ip: string): bigint {
  const cidr = parseIpv6Cidr(ip);

  if (cidr === null) {
    throw new Error(`${ip} is not a valid IPv6 address`);
  }

  return cidr.address;
}

function contains(cidr: string, ip: string): boolean {
  const parsed = parseIpv6Cidr(cidr);

  return parsed !== null && ipv6CidrContains(parsed, addressOf(ip));
}

describe('parseIpv6Cidr', () => {
  it('parses compressed, full, embedded-IPv4 and CIDR IPv6 notations', () => {
    expect(parseIpv6Cidr('::1')).toEqual({ address: 1n, prefix: 128 });
    expect(parseIpv6Cidr('fd00::1/64')?.prefix).toBe(64);
    expect(parseIpv6Cidr('::ffff:192.0.2.1')).toEqual(parseIpv6Cidr('::ffff:c000:0201'));
    expect(parseIpv6Cidr('2001:db8:0::1')).toEqual(parseIpv6Cidr('2001:0db8:0000:0000:0000:0000:0000:0001'));
  });

  it('rejects invalid addresses, multiple :: and out-of-range prefixes', () => {
    expect(parseIpv6Cidr('')).toBeNull();
    expect(parseIpv6Cidr('192.168.1.1')).toBeNull();
    expect(parseIpv6Cidr('fd00::1::2')).toBeNull();
    expect(parseIpv6Cidr('fd00::1/129')).toBeNull();
    expect(parseIpv6Cidr('fd00::1/')).toBeNull();
    expect(parseIpv6Cidr('fd00::g')).toBeNull();
    expect(parseIpv6Cidr(' fe80::1')).toBeNull();
  });
});

describe('ipv6CidrContains', () => {
  it('checks subnet containment including /0, /64 and /128', () => {
    expect(contains('::/0', '2001:db8::42')).toBe(true);
    expect(contains('fd00::/64', 'fd00::1234')).toBe(true);
    expect(contains('fd00::/64', 'fd00:0:0:1::1')).toBe(false);
    expect(contains('2001:db8::1/128', '2001:0db8:0::1')).toBe(true);
    expect(contains('2001:db8::1/128', '2001:db8::2')).toBe(false);
  });
});
