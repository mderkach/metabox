import { parseIpv4Cidr } from './ipv4';

export const IPV6_HOST_PREFIX = 128;
const IPV6_GROUPS = 8;
const GROUP_BITS = 16n;
const HEXTET_SHIFT = 16;
const HEXTET_MASK = 0xff_ff;
const COMPRESSION_HALVES = 2;
const GROUP_HEX = /^[0-9a-f]{1,4}$/i;
const PREFIX_DIGITS = /^\d{1,3}$/;
const IPV6_ALL_ONES = (1n << 128n) - 1n;

/** IPv6 address or subnet; the address is an unsigned 128-bit bigint. */
export interface Ipv6Cidr {
  address: bigint;
  prefix: number;
}

function parseHextets(part: string): number[] | null {
  if (part === '') return [];

  const segments = part.split(':');
  const out: number[] = [];

  for (let index = 0; index < segments.length; index++) {
    const segment = segments[index];

    if (segment.includes('.')) {
      if (index !== segments.length - 1) return null;
      const ipv4 = parseIpv4Cidr(segment);
      if (ipv4 === null || segment.includes('/')) return null;
      out.push((ipv4.address >>> HEXTET_SHIFT) & HEXTET_MASK, ipv4.address & HEXTET_MASK);
      continue;
    }

    if (!GROUP_HEX.test(segment)) return null;
    out.push(Number.parseInt(segment, 16));
  }

  return out;
}

/** Parses a bare IPv6 address as a single-host `/128` subnet. */
export function parseIpv6Cidr(entry: string): Ipv6Cidr | null {
  if (entry === '' || entry !== entry.trim() || entry.includes('%')) return null;

  const slash = entry.indexOf('/');
  let addressText = entry;
  let prefix = IPV6_HOST_PREFIX;

  if (slash !== -1) {
    addressText = entry.slice(0, slash);
    const prefixText = entry.slice(slash + 1);
    if (!PREFIX_DIGITS.test(prefixText)) return null;
    prefix = Number(prefixText);
    if (prefix > IPV6_HOST_PREFIX) return null;
  }

  const compression = addressText.split('::');
  if (compression.length > COMPRESSION_HALVES) return null;

  const head = parseHextets(compression[0]);
  if (head === null) return null;

  let groups: number[];
  if (compression.length === 1) {
    if (head.length !== IPV6_GROUPS) return null;
    groups = head;
  } else {
    const tail = parseHextets(compression[1]);
    if (tail === null) return null;
    const missing = IPV6_GROUPS - head.length - tail.length;
    if (missing < 1) return null;
    groups = [...head, ...Array.from({ length: missing }, () => 0), ...tail];
  }

  let address = 0n;
  for (const group of groups) {
    address = (address << GROUP_BITS) | BigInt(group);
  }

  return { address, prefix };
}

function maskOf(prefix: number): bigint {
  if (prefix === 0) return 0n;
  const hostBits = BigInt(IPV6_HOST_PREFIX - prefix);
  return ((IPV6_ALL_ONES >> hostBits) << hostBits) & IPV6_ALL_ONES;
}

/** Reports whether the IPv6 address falls inside the IPv6 subnet. */
export function ipv6CidrContains(cidr: Ipv6Cidr, address: bigint): boolean {
  const mask = maskOf(cidr.prefix);
  return (cidr.address & mask) === (address & mask);
}
