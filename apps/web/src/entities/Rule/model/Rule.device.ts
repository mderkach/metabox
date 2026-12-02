import { cidrContains, IPV4_HOST_PREFIX, parseIpv4Cidr } from '@shared/lib/ipv4';
import { IPV6_HOST_PREFIX, ipv6CidrContains, parseIpv6Cidr } from '@shared/lib/ipv6';

import type { RuleBranch, RuleMatcher, RuleRow } from './Rule.model';

export const DEVICE_RULE_MATCH = {
  Exact: 'exact',
  Shared: 'shared',
  Unknown: 'unknown',
  None: 'none',
} as const;

export type DeviceRuleMatch = (typeof DEVICE_RULE_MATCH)[keyof typeof DEVICE_RULE_MATCH];

export interface RuleDeviceTarget {
  ip: string;
  mac: string;
}

type BranchState = 'exact' | 'shared' | 'unknown' | 'disjoint' | 'general';

const MAC_PATTERN = /^([0-9a-f]{2}:){5}[0-9a-f]{2}$/;
const UNATTRIBUTABLE_SOURCE_KEYS = new Set(['source_hostname', 'source_geoip', 'source_ip_is_private']);
const RULE_SET_SOURCE_KEYS = new Set(['rule_set_ip_cidr_match_source', 'rule_set_ipcidr_match_source']);

interface ParsedDevice {
  hasIp: boolean;
  ipValid: boolean;
  v4: number | null;
  v6: bigint | null;
  mac: string;
  macValid: boolean;
}

function normalizeMac(value: string): string {
  return value.trim().toLowerCase().replaceAll('-', ':');
}

function parseDeviceTarget(device: RuleDeviceTarget): ParsedDevice {
  const ip = device.ip.trim();
  const v4 = ip === '' ? null : parseIpv4Cidr(ip);
  const v6 = ip === '' ? null : parseIpv6Cidr(ip);
  const validV4 = v4?.prefix === IPV4_HOST_PREFIX ? v4.address : null;
  const validV6 = v6?.prefix === IPV6_HOST_PREFIX ? v6.address : null;
  const mac = normalizeMac(device.mac);

  return {
    hasIp: ip !== '',
    ipValid: ip === '' || validV4 !== null || validV6 !== null,
    v4: validV4,
    v6: validV6,
    mac,
    macValid: mac === '' || MAC_PATTERN.test(mac),
  };
}

function matchIpEntry(entry: string, device: ParsedDevice): 'exact' | 'shared' | 'disjoint' | 'unknown' {
  const candidate = entry.trim();
  const v4 = parseIpv4Cidr(candidate);
  const v6 = v4 === null ? parseIpv6Cidr(candidate) : null;

  if (v4 === null && v6 === null) {
    return 'unknown';
  }

  if (!device.hasIp) {
    return 'disjoint';
  }

  if (!device.ipValid) {
    return 'unknown';
  }

  if (v4 !== null) {
    if (device.v4 === null) return 'disjoint';
    if (!cidrContains(v4, device.v4)) return 'disjoint';
    return v4.prefix === IPV4_HOST_PREFIX ? 'exact' : 'shared';
  }

  if (v6 !== null) {
    if (device.v6 === null) return 'disjoint';
    if (!ipv6CidrContains(v6, device.v6)) return 'disjoint';
    return v6.prefix === IPV6_HOST_PREFIX ? 'exact' : 'shared';
  }

  return 'unknown';
}

function matchSourceIpMatcher(values: readonly string[], device: ParsedDevice): BranchState {
  if (values.length === 0) return 'general';

  const outcomes = values.map((entry) => matchIpEntry(entry, device));

  if (outcomes.includes('unknown')) return 'unknown';
  if (outcomes.includes('shared')) return 'shared';
  if (outcomes.includes('exact')) {
    return outcomes.every((outcome) => outcome === 'exact') ? 'exact' : 'shared';
  }

  return 'disjoint';
}

function matchSourceMacMatcher(values: readonly string[], device: ParsedDevice): BranchState {
  if (values.length === 0) return 'general';

  let matched = 0;

  for (const raw of values) {
    const mac = normalizeMac(raw);
    if (!MAC_PATTERN.test(mac)) return 'unknown';
    if (device.mac !== '' && !device.macValid) return 'unknown';
    if (device.mac !== '' && mac === device.mac) matched += 1;
  }

  if (matched === 0) return 'disjoint';

  return matched === values.length ? 'exact' : 'shared';
}

function matchMatcher(matcher: RuleMatcher, device: ParsedDevice): BranchState {
  if (matcher.key === 'source_ip_cidr') {
    return matchSourceIpMatcher(matcher.values, device);
  }

  if (matcher.key === 'source_mac_address') {
    return matchSourceMacMatcher(matcher.values, device);
  }

  if (UNATTRIBUTABLE_SOURCE_KEYS.has(matcher.key)) {
    return matcher.values.length > 0 || matcher.flag !== undefined ? 'unknown' : 'general';
  }

  if (RULE_SET_SOURCE_KEYS.has(matcher.key)) {
    return matcher.flag === true ? 'unknown' : 'general';
  }

  return 'general';
}

function combineAnd(states: readonly BranchState[]): BranchState {
  if (states.includes('disjoint')) return 'disjoint';
  if (states.includes('unknown')) return 'unknown';
  if (states.includes('exact')) return 'exact';
  if (states.includes('shared')) return 'shared';

  return 'general';
}

function combineOr(states: readonly BranchState[]): BranchState {
  if (states.length === 0) return 'general';

  const hasMatch = states.includes('exact') || states.includes('shared');

  if (hasMatch) {
    if (states.every((state) => state === 'exact')) return 'exact';
    return 'shared';
  }

  if (states.includes('unknown')) return 'unknown';
  if (states.every((state) => state === 'disjoint')) return 'disjoint';

  return 'general';
}

function evaluateBranch(branch: RuleBranch, device: ParsedDevice, invert = false): BranchState {
  const matcherStates = branch.matchers.map((matcher) => matchMatcher(matcher, device));
  const ownState = combineAnd(matcherStates);

  let state: BranchState;

  if (branch.group === null) {
    state = ownState;
  } else {
    const childStates = branch.group.children.map((child) => evaluateBranch(child, device));
    let groupState: BranchState;

    if (branch.group.mode === 'and') {
      groupState = combineAnd(childStates);
    } else if (branch.group.mode === 'or') {
      groupState = combineOr(childStates);
    } else {
      groupState = childStates.every((child) => child === 'general') ? 'general' : 'unknown';
    }

    if (branch.group.invert && groupState !== 'general') {
      groupState = 'unknown';
    }

    state = ownState === 'general' ? groupState : combineAnd([ownState, groupState]);
  }

  if (invert && state !== 'general') {
    return 'unknown';
  }

  return state;
}

/**
 * Classifies whether a routing rule applies to a specific LAN device.
 *
 * Shared between the Devices row details and the Routes device facet so both
 * surfaces treat exact, overlapping, inverted, mixed and unattributable
 * `source_*` conditions identically.
 */
export function matchRuleToDevice(
  rule: Pick<RuleRow, 'matchers' | 'group' | 'invert' | 'recognized'>,
  device: RuleDeviceTarget
): DeviceRuleMatch {
  if (!rule.recognized) {
    return DEVICE_RULE_MATCH.Unknown;
  }

  const state = evaluateBranch(rule, parseDeviceTarget(device), rule.invert);

  switch (state) {
    case 'exact':
      return DEVICE_RULE_MATCH.Exact;
    case 'shared':
      return DEVICE_RULE_MATCH.Shared;
    case 'unknown':
      return DEVICE_RULE_MATCH.Unknown;
    case 'disjoint':
    case 'general':
      return DEVICE_RULE_MATCH.None;
  }
}

export interface DeviceMatchedRule<T> {
  rule: T;
  match: typeof DEVICE_RULE_MATCH.Exact | typeof DEVICE_RULE_MATCH.Shared;
}

/** Whether a routing rule applies to a specific LAN device (exact host or shared subnet/list). */
export function ruleMatchesDevice(
  rule: Pick<RuleRow, 'matchers' | 'group' | 'invert' | 'recognized'>,
  device: RuleDeviceTarget
): boolean {
  const match = matchRuleToDevice(rule, device);

  return match === DEVICE_RULE_MATCH.Exact || match === DEVICE_RULE_MATCH.Shared;
}

export function filterRulesByDevice<T extends Pick<RuleRow, 'matchers' | 'group' | 'invert' | 'recognized'>>(
  rules: readonly T[],
  device: RuleDeviceTarget
): { matched: DeviceMatchedRule<T>[]; unknown: T[] } {
  const matched: DeviceMatchedRule<T>[] = [];
  const unknown: T[] = [];

  for (const rule of rules) {
    const match = matchRuleToDevice(rule, device);

    if (match === DEVICE_RULE_MATCH.Exact || match === DEVICE_RULE_MATCH.Shared) {
      matched.push({ rule, match });
    } else if (match === DEVICE_RULE_MATCH.Unknown) {
      unknown.push(rule);
    }
  }

  return { matched, unknown };
}
