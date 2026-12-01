import type { JSONPath } from 'jsonc-parser';
import { z } from 'zod';

import { DNSRuleSchema, DnsSchema, OutboundSchema, RuleSchema, type Config } from '@shared/api/generated';
import { isRecord } from '@shared/lib/isRecord';
import { hasDuplicateJsoncKeys } from '@shared/lib/jsonc';

import { parseConfig } from '../api/Config.query';
import { effectiveDnsTag, hasVerifiedDnsCore, onlyKeys, strings } from './Config.dnsPath';
import {
  findValue,
  insertValue,
  setValue,
  CONFIG_SECTION,
  RULES_PATH,
  readConfiguredOutbounds,
  sectionNodePath,
} from './Config.model';

export const ALIGNMENT_MATCHER_KEYS = [
  'domain',
  'domain_suffix',
  'domain_regex',
  'domain_keyword',
  'rule_set',
] as const;
export type AlignmentMatcherKey = (typeof ALIGNMENT_MATCHER_KEYS)[number];

export type AlignmentUnknownReason =
  | 'draft'
  | 'ingress'
  | 'unsupportedRule'
  | 'precedence'
  | 'outbound'
  | 'server'
  | 'fallback'
  | 'ruleSet';

export type PathEndpoint =
  | { kind: 'direct'; outbound: string | null }
  | { kind: 'proxy'; outbound: string; outbounds: string[] }
  | { kind: 'local'; outbound: null }
  | { kind: 'fakeip'; outbound: null }
  | { kind: 'block'; outbound: string | null }
  | { kind: 'unknown'; reason: AlignmentUnknownReason };

export type DnsMatchOrigin =
  | { kind: 'rule'; index: number; server: string }
  | { kind: 'final'; server: string }
  | { kind: 'implicitFirst'; server: string }
  | { kind: 'implicitLocal' };

export type DnsRepairReason =
  | 'core'
  | 'noCompatibleServer'
  | 'ambiguousServer'
  | 'precedence'
  | 'conflictingDnsRule'
  | 'ruleSet';

export type DnsRepairPlan =
  | {
      supported: true;
      strategy: 'extendRule';
      targetRuleIndex: number;
      targetServer: string;
      matcherKey: 'domain' | 'domain_suffix' | 'domain_regex' | 'domain_keyword';
      items: string[];
      promoteFromString: boolean;
    }
  | {
      supported: true;
      strategy: 'replaceRuleServer';
      targetRuleIndex: number;
      targetServer: string;
      matcherKey: 'domain' | 'domain_suffix' | 'domain_regex' | 'domain_keyword';
      items: string[];
    }
  | {
      supported: true;
      strategy: 'insertRule';
      insertIndex: number;
      targetServer: string;
      matcherKey: 'domain' | 'domain_suffix' | 'domain_regex' | 'domain_keyword';
      items: string[];
    }
  | {
      supported: false;
      reason: DnsRepairReason;
      detail?: string;
    };

export interface DnsAlignmentFinding {
  id: string;
  routeRuleIndex: number;
  routeRulePath: JSONPath;
  routeOutbound: string;
  routePath: PathEndpoint;
  matcherKey: AlignmentMatcherKey;
  items: string[];
  dnsMatch: DnsMatchOrigin;
  dnsPathObj: PathEndpoint;
  dnsNodePath: JSONPath;
  clashRuleModeAssumed: boolean;
  repair: DnsRepairPlan;
}

export interface DnsAlignmentSummary {
  status: 'ready' | 'unknown';
  unknownReason?: AlignmentUnknownReason;
  findings: DnsAlignmentFinding[];
  alignedCount: number;
  unknownRules: { routeRuleIndex: number; reason: AlignmentUnknownReason }[];
}

export interface DnsAlignmentOptions {
  /** Known domain-bearing rule-set tags (for example catalog geosite sets). */
  domainRuleSetTags?: ReadonlySet<string>;
}

const IP_LITERAL = z.union([z.ipv4(), z.ipv6()]);
const GROUP_TYPES = new Set(['selector', 'urltest', 'fallback']);
const REMOTE_DNS_TYPES = new Set(['tcp', 'udp', 'tls', 'https', 'h3', 'quic', 'sdns', 'local']);
const DOMAIN_BEARER_INBOUNDS = new Set(['socks', 'mixed', 'http']);
const PLAIN_ROUTE_ALLOWED_KEYS = ['type', 'action', 'outbound', ...ALIGNMENT_MATCHER_KEYS];
const PLAIN_DNS_ALLOWED_KEYS = ['type', 'action', 'server', ...ALIGNMENT_MATCHER_KEYS];
const DNS_NON_TERMINAL_SKIP_KEYS = new Set([
  'type',
  'action',
  'timeout',
  'strategy',
  'disable_cache',
  'disable_optimistic_cache',
  'rewrite_ttl',
  'client_subnet',
  'remove_client_subnet',
]);
const SAFE_REGEX_PATTERN = /^[a-zA-Z0-9._\\^$|?*+()[\]{}-]+$/;
const DNS_PORT = 53;
const DNS_RULE_OPTIONS_KEYS = new Set([
  'disable_cache',
  'disable_optimistic_cache',
  'rewrite_ttl',
  'client_subnet',
  'remove_client_subnet',
  'strategy',
  'timeout',
  'speculative',
]);

const KNOWN_OUTBOUND_TYPES = new Set(OutboundSchema.options.map((branch) => String(branch.shape.type.value)));
const KNOWN_ENDPOINT_TYPES = new Set(['wireguard', 'tailscale', 'warp', 'openconnect', 'openvpn']);
const KNOWN_DNS_TYPES = new Set(DnsSchema.options.map((branch) => String(branch.shape.type.value)));

function isIpLiteral(value: string): boolean {
  return IP_LITERAL.safeParse(value).success;
}

function canonicalDomain(value: string): string {
  return value.trim().toLowerCase().replace(/\.$/, '');
}

function canonicalSuffix(value: string): string {
  return value.trim().toLowerCase().replace(/^\./, '').replace(/\.$/, '');
}

function domainSuffixCovers(suffix: string, candidateDomain: string): boolean {
  const rawSuffix = suffix.trim().toLowerCase().replace(/\.$/, '');
  const cleanSuffix = rawSuffix.replace(/^\./, '');
  const cleanDomain = canonicalDomain(candidateDomain);
  if (cleanSuffix === '' || cleanDomain === '') return false;
  if (rawSuffix.startsWith('.')) return cleanDomain.endsWith(rawSuffix);
  return cleanDomain === cleanSuffix || cleanDomain.endsWith(`.${cleanSuffix}`);
}

function compileSafeRegex(pattern: string): RegExp | null {
  if (!SAFE_REGEX_PATTERN.test(pattern)) return null;
  try {
    return new RegExp(pattern);
  } catch {
    return null;
  }
}

function isSimpleRuleMode(config: Config): boolean {
  const mode = config.experimental?.clash_api?.default_mode;
  return mode === undefined || mode === '' || mode === 'Rule';
}

function isInactiveClashModeRule(node: unknown, ruleMode: boolean): boolean {
  if (!ruleMode || !isRecord(node)) return false;
  if (node.type !== undefined && node.type !== 'default') return false;
  if (node.invert === true) return false;
  if (node.action !== undefined && node.action !== 'route') return false;
  const mode = node.clash_mode;
  return (
    (mode === 'Direct' || mode === 'Global') &&
    (onlyKeys(node, 'type', 'action', 'clash_mode', 'outbound') ||
      onlyKeys(node, 'type', 'action', 'clash_mode', 'server'))
  );
}

function isHijackDnsTransportRule(node: unknown): boolean {
  if (!isRecord(node) || node.action !== 'hijack-dns' || node.invert === true) return false;
  if (node.type !== undefined && node.type !== 'default') return false;
  const allowed = ['type', 'action', 'inbound', 'port', 'protocol', 'network'];
  if (!onlyKeys(node, ...allowed)) return false;
  let ports: unknown[] = [];
  if (Array.isArray(node.port)) ports = node.port;
  else if (node.port !== undefined) ports = [node.port];
  if (ports.some((port) => port !== DNS_PORT)) return false;
  const protos = strings(node.protocol);
  if (protos.some((proto) => proto !== 'dns')) return false;
  return strings(node.inbound).length > 0 || ports.includes(DNS_PORT) || protos.includes('dns');
}

function hasConfirmedDnsIngress(config: Config): boolean {
  const rules = config.route?.rules ?? [];
  for (const rule of rules) {
    if (isHijackDnsTransportRule(rule)) return true;
  }
  const inbounds = config.inbounds ?? [];
  if (inbounds.length === 0) return false;
  return inbounds.every((inbound) => DOMAIN_BEARER_INBOUNDS.has(inbound.type));
}

function isNarrowSourcePortRule(node: unknown): boolean {
  if (!isRecord(node) || node.invert === true) return false;
  if (node.type !== undefined && node.type !== 'default') return false;
  if (node.action !== undefined && node.action !== 'route') return false;
  if (
    !onlyKeys(
      node,
      'type',
      'action',
      'outbound',
      'source_ip_cidr',
      'source_mac_address',
      'source_port',
      'source_port_range'
    )
  )
    return false;
  const hasSourcePort =
    (Array.isArray(node.source_port) && node.source_port.length > 0) ||
    typeof node.source_port === 'number' ||
    strings(node.source_port_range).length > 0;
  return hasSourcePort;
}

function isNonTerminalRouteSkip(node: unknown): boolean {
  if (!isRecord(node)) return false;
  if (node.action === 'sniff' || node.action === 'route-options') return true;
  if (node.action === 'bypass' && (typeof node.outbound !== 'string' || node.outbound === '')) return true;
  return false;
}

function isNonTerminalDnsSkip(node: unknown): boolean {
  if (!isRecord(node) || node.action !== 'route-options') return false;
  return Object.keys(node).every((key) => DNS_NON_TERMINAL_SKIP_KEYS.has(key));
}

function resolveOutboundPath(
  config: Config,
  inventory: ReturnType<typeof readConfiguredOutbounds>,
  tag: string,
  visited = new Set<string>()
): PathEndpoint {
  if (tag === '' || visited.has(tag)) return { kind: 'unknown', reason: 'outbound' };

  if (inventory.duplicateTags.has(tag)) return { kind: 'unknown', reason: 'outbound' };
  const entry = inventory.entries.find((item) => item.tag === tag);
  if (entry === undefined) return { kind: 'unknown', reason: 'outbound' };

  if (entry.section === 'endpoints') {
    return KNOWN_ENDPOINT_TYPES.has(entry.type)
      ? { kind: 'proxy', outbound: tag, outbounds: [tag] }
      : { kind: 'unknown', reason: 'outbound' };
  }

  const rawNode = (config.outbounds ?? []).find((node) => node.tag === tag);
  if (rawNode === undefined || !KNOWN_OUTBOUND_TYPES.has(entry.type)) {
    return { kind: 'unknown', reason: 'outbound' };
  }

  if (entry.type === 'direct') {
    const detour: unknown = isRecord(rawNode) ? Reflect.get(rawNode, 'detour') : undefined;
    return typeof detour === 'string' && detour !== ''
      ? { kind: 'unknown', reason: 'outbound' }
      : { kind: 'direct', outbound: tag };
  }
  if (entry.type === 'block') return { kind: 'block', outbound: tag };
  if (entry.type === 'dns') return { kind: 'unknown', reason: 'outbound' };

  if (GROUP_TYPES.has(entry.type)) {
    const providers = isRecord(rawNode) ? strings(Reflect.get(rawNode, 'providers')) : [];
    if (entry.members.length === 0 && providers.length === 0) {
      return { kind: 'unknown', reason: 'outbound' };
    }
    const nextVisited = new Set(visited);
    nextVisited.add(tag);
    const memberPaths = entry.members.map((member) => resolveOutboundPath(config, inventory, member, nextVisited));
    if (memberPaths.some((path) => path.kind === 'unknown')) {
      return { kind: 'unknown', reason: 'outbound' };
    }
    const allDirect = providers.length === 0 && memberPaths.every((path) => path.kind === 'direct');
    if (allDirect) return { kind: 'direct', outbound: tag };
    const allBlock = providers.length === 0 && memberPaths.every((path) => path.kind === 'block');
    if (allBlock) return { kind: 'block', outbound: tag };
    const proxyMembers = memberPaths.filter(
      (path): path is Extract<PathEndpoint, { kind: 'proxy' }> => path.kind === 'proxy'
    );
    if (proxyMembers.length !== memberPaths.length) return { kind: 'unknown', reason: 'outbound' };

    const nested = proxyMembers.flatMap((path) => path.outbounds);
    return { kind: 'proxy', outbound: tag, outbounds: [...new Set([tag, ...nested])] };
  }

  return { kind: 'proxy', outbound: tag, outbounds: [tag] };
}

function hasDnsDialerModifiers(server: Record<string, unknown>): boolean {
  const keys = ['bind_interface', 'inet4_bind_address', 'inet6_bind_address', 'netns', 'routing_mark'];
  return keys.some((key) => server[key] !== undefined && server[key] !== '' && server[key] !== 0);
}

function resolveDnsServerPath(
  config: Config,
  inventory: ReturnType<typeof readConfiguredOutbounds>,
  tag: string,
  indexLimit?: number
): PathEndpoint {
  const servers = config.dns?.servers ?? [];
  const tags = servers.map((server, idx) => effectiveDnsTag(server, idx));
  if (new Set(tags).size !== tags.length) return { kind: 'unknown', reason: 'server' };

  const idx = tags.indexOf(tag);
  if (idx === -1 || (indexLimit !== undefined && idx >= indexLimit)) {
    return { kind: 'unknown', reason: 'server' };
  }

  const server = servers[idx];
  if (!KNOWN_DNS_TYPES.has(server.type)) return { kind: 'unknown', reason: 'server' };
  if (server.type === 'hosts') return { kind: 'local', outbound: null };
  if (server.type === 'fakeip') return { kind: 'fakeip', outbound: null };

  if (server.type === 'fallback') {
    const members = server.servers ?? [];
    if (members.length === 0) return { kind: 'unknown', reason: 'fallback' };
    const memberPaths = members.map((member) => resolveDnsServerPath(config, inventory, member, idx));
    if (
      memberPaths.some(
        (path) => path.kind === 'unknown' || path.kind === 'local' || path.kind === 'fakeip' || path.kind === 'block'
      )
    ) {
      return { kind: 'unknown', reason: 'fallback' };
    }
    if (memberPaths.every((path) => path.kind === 'direct')) {
      return { kind: 'direct', outbound: null };
    }
    const proxyMembers = memberPaths.filter(
      (path): path is Extract<PathEndpoint, { kind: 'proxy' }> => path.kind === 'proxy'
    );
    if (proxyMembers.length === memberPaths.length && proxyMembers.length > 0) {
      const primary = proxyMembers[0];
      const outbounds = [...new Set(proxyMembers.flatMap((path) => path.outbounds))];
      return { kind: 'proxy', outbound: primary.outbound, outbounds };
    }
    return { kind: 'unknown', reason: 'fallback' };
  }

  if (!REMOTE_DNS_TYPES.has(server.type) || !isRecord(server)) {
    return { kind: 'unknown', reason: 'server' };
  }
  if (hasDnsDialerModifiers(server)) return { kind: 'unknown', reason: 'server' };

  const rawDetour: unknown = Reflect.get(server, 'detour');
  const detour = typeof rawDetour === 'string' ? rawDetour : '';
  if (detour === '') {
    const rawHost: unknown = Reflect.get(server, 'server');
    const host = typeof rawHost === 'string' ? rawHost : '';
    const rawResolver: unknown = Reflect.get(server, 'domain_resolver');
    const hasResolver = rawResolver !== undefined && rawResolver !== '';
    if (server.type !== 'local' && host !== '' && !isIpLiteral(host) && hasResolver) {
      return { kind: 'unknown', reason: 'server' };
    }
    return { kind: 'direct', outbound: null };
  }

  return resolveOutboundPath(config, inventory, detour);
}

export function comparePathEndpoints(
  routePath: PathEndpoint,
  dnsPathObj: PathEndpoint
): 'equal' | 'mismatch' | 'unknown' {
  if (routePath.kind === 'unknown' || dnsPathObj.kind === 'unknown') return 'unknown';
  if (routePath.kind === 'block') return 'equal';
  if (dnsPathObj.kind === 'local' || dnsPathObj.kind === 'fakeip') return 'equal';
  if (routePath.kind === 'direct' && dnsPathObj.kind === 'direct') return 'equal';
  if (routePath.kind === 'direct' || dnsPathObj.kind === 'direct') return 'mismatch';
  if (routePath.kind === 'proxy' && dnsPathObj.kind === 'proxy') {
    if (
      routePath.outbound === dnsPathObj.outbound ||
      routePath.outbounds.includes(dnsPathObj.outbound) ||
      dnsPathObj.outbounds.includes(routePath.outbound)
    ) {
      return 'equal';
    }
    return 'mismatch';
  }
  return 'unknown';
}

interface ParsedPlainMatcherRule {
  matchers: Partial<Record<AlignmentMatcherKey, string[]>>;
  isCatchAll: boolean;
}

function readPlainMatcherRule(
  node: unknown,
  kind: 'route' | 'dns'
): { plain: ParsedPlainMatcherRule; target: string; hasExtraOptions: boolean } | null {
  if (!isRecord(node) || node.invert === true) return null;
  if (node.type !== undefined && node.type !== 'default') return null;
  const action = node.action;
  if (kind === 'route') {
    if (action !== undefined && action !== 'route' && action !== 'bypass') return null;
    if (typeof node.outbound !== 'string' || node.outbound === '') return null;
  } else {
    if (action !== undefined && action !== 'route') return null;
    if (typeof node.server !== 'string' || node.server === '') return null;
  }

  const allowed = kind === 'route' ? PLAIN_ROUTE_ALLOWED_KEYS : PLAIN_DNS_ALLOWED_KEYS;
  const keys = Object.keys(node);
  const extraOptionKeys = keys.filter((key) => !allowed.includes(key));
  if (kind === 'route' && extraOptionKeys.length > 0) return null;
  if (kind === 'dns' && extraOptionKeys.some((key) => !DNS_RULE_OPTIONS_KEYS.has(key))) return null;

  const matchers: Partial<Record<AlignmentMatcherKey, string[]>> = {};
  let matcherCount = 0;
  for (const key of ALIGNMENT_MATCHER_KEYS) {
    if (!Object.hasOwn(node, key)) continue;
    const vals = strings(node[key]).filter((item) => item !== '');
    if (vals.length === 0) return null;
    matchers[key] = vals;
    matcherCount += 1;
  }

  const target = kind === 'route' ? String(node.outbound) : String(node.server);
  return {
    plain: { matchers, isCatchAll: matcherCount === 0 },
    target,
    hasExtraOptions: extraOptionKeys.length > 0,
  };
}

function itemMatchesRule(
  matcherKey: AlignmentMatcherKey,
  item: string,
  rule: ParsedPlainMatcherRule
): 'match' | 'disjoint' | 'unknown' {
  if (rule.isCatchAll) return 'match';

  const domains = rule.matchers.domain;
  const suffixes = rule.matchers.domain_suffix;
  const keywords = rule.matchers.domain_keyword;
  const regexes = rule.matchers.domain_regex;
  const ruleSets = rule.matchers.rule_set;

  if (matcherKey === 'domain') {
    const target = canonicalDomain(item);
    if (domains?.some((d) => canonicalDomain(d) === target) === true) return 'match';
    if (suffixes?.some((s) => domainSuffixCovers(s, target)) === true) return 'match';
    if (keywords?.some((kw) => target.includes(kw.toLowerCase())) === true) return 'match';
    if (regexes !== undefined) {
      let anyUnknown = false;
      for (const pattern of regexes) {
        const re = compileSafeRegex(pattern);
        if (re === null) anyUnknown = true;
        else if (re.test(target)) return 'match';
      }
      if (anyUnknown) return 'unknown';
    }
    if (ruleSets !== undefined) return 'unknown';
    return 'disjoint';
  }

  if (matcherKey === 'domain_suffix') {
    const suffix = canonicalSuffix(item);
    if (domains?.some((d) => domainSuffixCovers(suffix, d)) === true) return 'unknown';
    if (suffixes?.some((s) => domainSuffixCovers(s, suffix)) === true) return 'match';
    if (suffixes?.some((s) => domainSuffixCovers(suffix, s)) === true) return 'unknown';
    if (keywords?.some((kw) => suffix.includes(kw.toLowerCase())) === true) return 'match';
    if (keywords !== undefined) return 'unknown';
    if (regexes !== undefined) {
      for (const pattern of regexes) {
        const re = compileSafeRegex(pattern);
        if (re === null || re.test(suffix)) return 'unknown';
      }
      return ruleSets !== undefined ? 'unknown' : 'disjoint';
    }
    if (ruleSets !== undefined) return 'unknown';
    return 'disjoint';
  }

  if (matcherKey === 'domain_regex') {
    if (regexes?.includes(item) === true) return 'match';
    if (
      domains !== undefined &&
      suffixes === undefined &&
      keywords === undefined &&
      regexes === undefined &&
      ruleSets === undefined
    ) {
      const re = compileSafeRegex(item);
      if (re !== null) {
        return domains.some((d) => re.test(canonicalDomain(d))) ? 'match' : 'disjoint';
      }
    }
    if (
      domains !== undefined ||
      suffixes !== undefined ||
      keywords !== undefined ||
      regexes !== undefined ||
      ruleSets !== undefined
    ) {
      return 'unknown';
    }
    return 'disjoint';
  }

  if (matcherKey === 'domain_keyword') {
    if (keywords?.includes(item) === true) return 'match';
    if (
      domains !== undefined &&
      suffixes === undefined &&
      keywords === undefined &&
      regexes === undefined &&
      ruleSets === undefined
    ) {
      const kw = item.toLowerCase();
      return domains.some((d) => canonicalDomain(d).includes(kw)) ? 'match' : 'disjoint';
    }
    if (
      domains !== undefined ||
      suffixes !== undefined ||
      keywords !== undefined ||
      regexes !== undefined ||
      ruleSets !== undefined
    ) {
      return 'unknown';
    }
    return 'disjoint';
  }

  // matcherKey === 'rule_set'
  if (ruleSets?.includes(item) === true) return 'match';
  if (
    domains !== undefined ||
    suffixes !== undefined ||
    keywords !== undefined ||
    regexes !== undefined ||
    ruleSets !== undefined
  ) {
    return 'unknown';
  }
  return 'disjoint';
}

function isDomainBearingRuleSet(config: Config, tag: string, domainRuleSetTags?: ReadonlySet<string>): boolean {
  if (domainRuleSetTags?.has(tag) === true) return true;
  const set = (config.route?.rule_set ?? []).find((entry) => entry.tag === tag);
  if (set === undefined) return false;
  if (set.type === 'inline' && 'rules' in set && Array.isArray(set.rules)) {
    return set.rules.some(
      (head) =>
        isRecord(head) &&
        (Reflect.get(head, 'domain') !== undefined ||
          Reflect.get(head, 'domain_suffix') !== undefined ||
          Reflect.get(head, 'domain_keyword') !== undefined ||
          Reflect.get(head, 'domain_regex') !== undefined)
    );
  }
  return (config.dns?.rules ?? []).some(
    (rule) => isRecord(rule) && strings(Reflect.get(rule, 'rule_set')).includes(tag)
  );
}

function resolveDefaultDns(
  config: Config,
  inventory: ReturnType<typeof readConfiguredOutbounds>
): { origin: DnsMatchOrigin; path: PathEndpoint; nodePath: JSONPath } {
  const servers = config.dns?.servers ?? [];
  const finalTag = config.dns?.final ?? '';
  if (finalTag !== '') {
    return {
      origin: { kind: 'final', server: finalTag },
      path: resolveDnsServerPath(config, inventory, finalTag),
      nodePath: ['dns', 'final'],
    };
  }
  if (servers.length > 0) {
    const firstTag = effectiveDnsTag(servers[0], 0);
    return {
      origin: { kind: 'implicitFirst', server: firstTag },
      path: resolveDnsServerPath(config, inventory, firstTag),
      nodePath: ['dns', 'servers', 0],
    };
  }
  return {
    origin: { kind: 'implicitLocal' },
    path: { kind: 'direct', outbound: null },
    nodePath: ['dns'],
  };
}

function collectPairedRuleSets(
  config: Config,
  inventory: ReturnType<typeof readConfiguredOutbounds>,
  ruleMode: boolean
): ReadonlySet<string> {
  const routeSets = new Map<string, PathEndpoint>();
  const dnsSets = new Map<string, PathEndpoint>();

  for (const node of config.route?.rules ?? []) {
    if (
      isNonTerminalRouteSkip(node) ||
      isHijackDnsTransportRule(node) ||
      isInactiveClashModeRule(node, ruleMode) ||
      isNarrowSourcePortRule(node)
    ) {
      continue;
    }
    const parsed = readPlainMatcherRule(node, 'route');
    if (parsed?.plain.matchers.rule_set === undefined) continue;
    const path = resolveOutboundPath(config, inventory, parsed.target);
    for (const tag of parsed.plain.matchers.rule_set) {
      if (!routeSets.has(tag)) routeSets.set(tag, path);
    }
  }

  for (const node of config.dns?.rules ?? []) {
    if (isNonTerminalDnsSkip(node) || isInactiveClashModeRule(node, ruleMode)) continue;
    const parsed = readPlainMatcherRule(node, 'dns');
    if (parsed?.plain.matchers.rule_set === undefined) continue;
    const path = resolveDnsServerPath(config, inventory, parsed.target);
    for (const tag of parsed.plain.matchers.rule_set) {
      if (!dnsSets.has(tag)) dnsSets.set(tag, path);
    }
  }

  const paired = new Set<string>();
  for (const [tag, rPath] of routeSets.entries()) {
    const dPath = dnsSets.get(tag);
    if (dPath !== undefined && comparePathEndpoints(rPath, dPath) === 'equal') {
      paired.add(tag);
    }
  }
  return paired;
}

function findCompatibleDnsServers(
  config: Config,
  inventory: ReturnType<typeof readConfiguredOutbounds>,
  routeOutbound: string,
  routePath: PathEndpoint
): string[] {
  const servers = config.dns?.servers ?? [];
  const tags = servers.map((server, idx) => effectiveDnsTag(server, idx));
  if (new Set(tags).size !== tags.length) return [];

  const compatible: string[] = [];
  for (const tag of tags) {
    const sPath = resolveDnsServerPath(config, inventory, tag);
    if (routePath.kind === 'direct' && sPath.kind === 'direct') {
      compatible.push(tag);
    } else if (routePath.kind === 'proxy' && sPath.kind === 'proxy' && sPath.outbound === routeOutbound) {
      compatible.push(tag);
    }
  }
  return compatible;
}

function chooseUniqueTargetServer(
  config: Config,
  inventory: ReturnType<typeof readConfiguredOutbounds>,
  routeOutbound: string,
  routePath: PathEndpoint,
  matcherKey: AlignmentMatcherKey,
  routeRuleItems: readonly string[]
): { ok: true; server: string } | { ok: false; reason: 'noCompatibleServer' | 'ambiguousServer' } {
  const compatible = findCompatibleDnsServers(config, inventory, routeOutbound, routePath);
  if (compatible.length === 0) return { ok: false, reason: 'noCompatibleServer' };
  if (compatible.length === 1) return { ok: true, server: compatible[0] };

  const dnsRules = config.dns?.rules ?? [];
  const siblingServers = new Set<string>();
  const usedCompatible = new Set<string>();
  for (const rule of dnsRules) {
    const parsed = readPlainMatcherRule(rule, 'dns');
    if (parsed === null || parsed.hasExtraOptions || !compatible.includes(parsed.target)) continue;
    usedCompatible.add(parsed.target);
    const list = parsed.plain.matchers[matcherKey] ?? [];
    if (list.some((item) => routeRuleItems.includes(item))) {
      siblingServers.add(parsed.target);
    }
  }
  if (siblingServers.size === 1) return { ok: true, server: [...siblingServers][0] };
  if (usedCompatible.size === 1) return { ok: true, server: [...usedCompatible][0] };

  if (routePath.kind === 'direct') {
    const finalTag = config.dns?.final;
    if (finalTag !== undefined && compatible.includes(finalTag)) return { ok: true, server: finalTag };
  }

  // A fallback transport whose members are all compatible is the composite choice over its individual relays.
  const fallbacks = (config.dns?.servers ?? [])
    .map((server, idx) => ({ server, tag: effectiveDnsTag(server, idx) }))
    .filter(({ server, tag }) => server.type === 'fallback' && compatible.includes(tag));
  if (fallbacks.length === 1) return { ok: true, server: fallbacks[0].tag };

  return { ok: false, reason: 'ambiguousServer' };
}

function planFindingRepair(
  config: Config,
  inventory: ReturnType<typeof readConfiguredOutbounds>,
  coreVersion: string | undefined,
  routeRuleItems: readonly string[],
  routeOutbound: string,
  routePath: PathEndpoint,
  matcherKey: AlignmentMatcherKey,
  items: string[],
  dnsMatch: DnsMatchOrigin,
  ruleMode: boolean,
  pairedRuleSets: ReadonlySet<string>
): DnsRepairPlan {
  if (!hasVerifiedDnsCore(coreVersion)) {
    return { supported: false, reason: 'core' };
  }
  if (matcherKey === 'rule_set') {
    return { supported: false, reason: 'ruleSet' };
  }

  const target = chooseUniqueTargetServer(config, inventory, routeOutbound, routePath, matcherKey, routeRuleItems);
  if (!target.ok) return { supported: false, reason: target.reason };
  const targetServer = target.server;

  const dnsRules = config.dns?.rules ?? [];
  const currentIndex = dnsMatch.kind === 'rule' ? dnsMatch.index : dnsRules.length;

  // Strategy A: extend an existing plain DNS rule for the same server and matcherKey.
  const candidates: { index: number; siblingMatch: boolean; promoteFromString: boolean }[] = [];
  for (let idx = 0; idx < currentIndex; idx += 1) {
    const node = dnsRules[idx];
    const parsed = readPlainMatcherRule(node, 'dns');
    if (parsed === null || parsed.hasExtraOptions || parsed.target !== targetServer) continue;
    const keys = Object.keys(parsed.plain.matchers);
    if (keys.length !== 1 || keys[0] !== matcherKey) continue;
    const list = parsed.plain.matchers[matcherKey] ?? [];
    const siblingMatch = list.some((entry) => routeRuleItems.includes(entry));
    const rawValue: unknown = isRecord(node) ? Reflect.get(node, matcherKey) : undefined;
    candidates.push({ index: idx, siblingMatch, promoteFromString: typeof rawValue === 'string' });
  }

  const siblingCandidates = candidates.filter((c) => c.siblingMatch);
  let chosenExtend: { index: number; siblingMatch: boolean; promoteFromString: boolean } | null = null;
  if (siblingCandidates.length === 1) {
    chosenExtend = siblingCandidates[0];
  } else if (siblingCandidates.length === 0 && candidates.length === 1) {
    chosenExtend = candidates[0];
  }

  if (chosenExtend !== null) {
    let safeToExtend = true;
    for (let j = chosenExtend.index + 1; j < currentIndex; j += 1) {
      const between = dnsRules[j];
      if (isNonTerminalDnsSkip(between) || isInactiveClashModeRule(between, ruleMode)) continue;
      const parsedBetween = readPlainMatcherRule(between, 'dns');
      if (parsedBetween === null) {
        safeToExtend = false;
        break;
      }
      if (parsedBetween.target === targetServer) continue;
      if (parsedBetween.plain.matchers.rule_set !== undefined) {
        const allPaired = parsedBetween.plain.matchers.rule_set.every((tag) => pairedRuleSets.has(tag));
        if (allPaired) continue;
      }
      if (items.some((item) => itemMatchesRule(matcherKey, item, parsedBetween.plain) !== 'disjoint')) {
        safeToExtend = false;
        break;
      }
    }
    if (safeToExtend) {
      return {
        supported: true,
        strategy: 'extendRule',
        targetRuleIndex: chosenExtend.index,
        targetServer,
        matcherKey,
        items,
        promoteFromString: chosenExtend.promoteFromString,
      };
    }
  }

  // Strategy B: update an exact conflicting DNS rule or insert immediately ahead of the mismatch rule / final.
  if (dnsMatch.kind === 'rule') {
    const matchedNode = dnsRules[dnsMatch.index];
    const parsedMatched = readPlainMatcherRule(matchedNode, 'dns');
    if (parsedMatched === null || parsedMatched.hasExtraOptions) {
      return { supported: false, reason: 'conflictingDnsRule' };
    }
    if (parsedMatched.plain.isCatchAll) {
      return {
        supported: true,
        strategy: 'insertRule',
        insertIndex: dnsMatch.index,
        targetServer,
        matcherKey,
        items,
      };
    }
    const keys = Object.keys(parsedMatched.plain.matchers);
    const matchedList = parsedMatched.plain.matchers[matcherKey] ?? [];
    if (
      keys.length === 1 &&
      keys[0] === matcherKey &&
      matchedList.length === items.length &&
      matchedList.every((entry) => items.includes(entry))
    ) {
      return {
        supported: true,
        strategy: 'replaceRuleServer',
        targetRuleIndex: dnsMatch.index,
        targetServer,
        matcherKey,
        items,
      };
    }
    return {
      supported: true,
      strategy: 'insertRule',
      insertIndex: dnsMatch.index,
      targetServer,
      matcherKey,
      items,
    };
  }

  return {
    supported: true,
    strategy: 'insertRule',
    insertIndex: dnsRules.length,
    targetServer,
    matcherKey,
    items,
  };
}

function evaluateDnsMatchForItem(
  config: Config,
  inventory: ReturnType<typeof readConfiguredOutbounds>,
  matcherKey: AlignmentMatcherKey,
  item: string,
  ruleMode: boolean,
  pairedRuleSets: ReadonlySet<string>,
  routePath: PathEndpoint,
  defaultDns: { origin: DnsMatchOrigin; path: PathEndpoint; nodePath: JSONPath }
):
  | { ok: true; origin: DnsMatchOrigin; path: PathEndpoint; nodePath: JSONPath }
  | { ok: false; reason: AlignmentUnknownReason } {
  const dnsRules = config.dns?.rules ?? [];
  let sawEqualUnknownOverlap = false;

  for (let idx = 0; idx < dnsRules.length; idx += 1) {
    const node = dnsRules[idx];
    if (!DNSRuleSchema.safeParse(node).success) {
      return { ok: false, reason: 'precedence' };
    }
    if (isNonTerminalDnsSkip(node) || isInactiveClashModeRule(node, ruleMode)) {
      continue;
    }

    const parsed = readPlainMatcherRule(node, 'dns');
    if (parsed === null) {
      return { ok: false, reason: 'precedence' };
    }

    const ruleSets = parsed.plain.matchers.rule_set;
    if (matcherKey !== 'rule_set' && ruleSets?.every((tag) => pairedRuleSets.has(tag)) === true) {
      // Paired rule sets apply the same condition to both route and DNS; items reaching a later route rule are not handled by them.
      if (
        parsed.plain.matchers.domain === undefined &&
        parsed.plain.matchers.domain_suffix === undefined &&
        parsed.plain.matchers.domain_keyword === undefined &&
        parsed.plain.matchers.domain_regex === undefined
      ) {
        continue;
      }
    }

    const match = itemMatchesRule(matcherKey, item, parsed.plain);
    if (match === 'disjoint') continue;

    const serverPath = resolveDnsServerPath(config, inventory, parsed.target);
    if (match === 'match') {
      if (serverPath.kind === 'unknown') return { ok: false, reason: serverPath.reason };
      if (sawEqualUnknownOverlap && comparePathEndpoints(routePath, serverPath) !== 'equal') {
        return { ok: false, reason: 'precedence' };
      }
      return {
        ok: true,
        origin: { kind: 'rule', index: idx, server: parsed.target },
        path: serverPath,
        nodePath: sectionNodePath(CONFIG_SECTION.DnsRules, idx),
      };
    }

    if (serverPath.kind !== 'unknown' && comparePathEndpoints(routePath, serverPath) === 'equal') {
      sawEqualUnknownOverlap = true;
      continue;
    }

    return { ok: false, reason: matcherKey === 'rule_set' || ruleSets !== undefined ? 'ruleSet' : 'precedence' };
  }

  if (defaultDns.path.kind === 'unknown') return { ok: false, reason: defaultDns.path.reason };
  if (sawEqualUnknownOverlap && comparePathEndpoints(routePath, defaultDns.path) !== 'equal') {
    return { ok: false, reason: 'precedence' };
  }
  return { ok: true, origin: defaultDns.origin, path: defaultDns.path, nodePath: defaultDns.nodePath };
}

function checkEarlierRouteBarriers(
  config: Config,
  inventory: ReturnType<typeof readConfiguredOutbounds>,
  routeIndex: number,
  matcherKey: AlignmentMatcherKey,
  item: string,
  routePath: PathEndpoint,
  ruleMode: boolean,
  pairedRuleSets: ReadonlySet<string>
): AlignmentUnknownReason | null {
  const rules = config.route?.rules ?? [];
  for (let idx = 0; idx < routeIndex; idx += 1) {
    const node = rules[idx];
    if (!RuleSchema.safeParse(node).success) return 'precedence';
    if (
      isNonTerminalRouteSkip(node) ||
      isHijackDnsTransportRule(node) ||
      isInactiveClashModeRule(node, ruleMode) ||
      isNarrowSourcePortRule(node)
    ) {
      continue;
    }

    const parsed = readPlainMatcherRule(node, 'route');
    if (parsed === null) {
      if (
        isRecord(node) &&
        (Reflect.get(node, 'ip_cidr') !== undefined ||
          Reflect.get(node, 'ip_is_private') === true ||
          Reflect.get(node, 'geoip') !== undefined)
      ) {
        const rawOutbound: unknown = Reflect.get(node, 'outbound');
        const out =
          typeof rawOutbound === 'string'
            ? resolveOutboundPath(config, inventory, rawOutbound)
            : { kind: 'unknown' as const, reason: 'precedence' as const };
        if (comparePathEndpoints(routePath, out) === 'equal') continue;
      }
      return 'precedence';
    }

    const earlierPath = resolveOutboundPath(config, inventory, parsed.target);
    if (
      matcherKey !== 'rule_set' &&
      parsed.plain.matchers.rule_set !== undefined &&
      parsed.plain.matchers.rule_set.every((tag) => pairedRuleSets.has(tag)) &&
      parsed.plain.matchers.domain === undefined &&
      parsed.plain.matchers.domain_suffix === undefined &&
      parsed.plain.matchers.domain_keyword === undefined &&
      parsed.plain.matchers.domain_regex === undefined
    ) {
      continue;
    }

    const rel = itemMatchesRule(matcherKey, item, parsed.plain);
    if (rel === 'disjoint') continue;
    if (rel === 'match') return 'precedence';
    if (comparePathEndpoints(routePath, earlierPath) === 'equal') continue;
    return parsed.plain.matchers.rule_set !== undefined ? 'ruleSet' : 'precedence';
  }
  return null;
}

/**
 * Analyzes one configuration text revision for proven DNS vs traffic path mismatches.
 * Returns `status: 'unknown'` when global ingress, parse, or schema preconditions cannot be established.
 */
export function analyzeDnsRouteAlignment(
  text: string,
  coreVersion: string | undefined,
  options: DnsAlignmentOptions = {}
): DnsAlignmentSummary {
  const parsed = parseConfig(text);
  const { config } = parsed;
  if (
    config === null ||
    hasDuplicateJsoncKeys(text) ||
    parsed.unknown.some(({ path }) => path === '' || path === 'route' || path === 'dns')
  ) {
    return { status: 'unknown', unknownReason: 'draft', findings: [], alignedCount: 0, unknownRules: [] };
  }

  const dnsFinal = config.dns?.final ?? '';
  const dnsTags = (config.dns?.servers ?? []).map((server, idx) => effectiveDnsTag(server, idx));
  if (new Set(dnsTags).size !== dnsTags.length || (dnsFinal !== '' && !dnsTags.includes(dnsFinal))) {
    return { status: 'unknown', unknownReason: 'draft', findings: [], alignedCount: 0, unknownRules: [] };
  }

  const routeRules = config.route?.rules ?? [];
  if (routeRules.length === 0) {
    return { status: 'ready', findings: [], alignedCount: 0, unknownRules: [] };
  }

  if (!hasConfirmedDnsIngress(config)) {
    return { status: 'unknown', unknownReason: 'ingress', findings: [], alignedCount: 0, unknownRules: [] };
  }

  const ruleMode = isSimpleRuleMode(config);
  const inventory = readConfiguredOutbounds(text);
  const defaultDns = resolveDefaultDns(config, inventory);
  const pairedRuleSets = collectPairedRuleSets(config, inventory, ruleMode);
  const findings: DnsAlignmentFinding[] = [];
  const unknownRules: { routeRuleIndex: number; reason: AlignmentUnknownReason }[] = [];
  let alignedCount = 0;

  for (let routeIndex = 0; routeIndex < routeRules.length; routeIndex += 1) {
    const node = routeRules[routeIndex];
    if (
      isNonTerminalRouteSkip(node) ||
      isHijackDnsTransportRule(node) ||
      isInactiveClashModeRule(node, ruleMode) ||
      isNarrowSourcePortRule(node)
    ) {
      continue;
    }

    if (!RuleSchema.safeParse(node).success) {
      unknownRules.push({ routeRuleIndex: routeIndex, reason: 'unsupportedRule' });
      continue;
    }

    const parsedRoute = readPlainMatcherRule(node, 'route');
    if (parsedRoute === null) {
      unknownRules.push({ routeRuleIndex: routeIndex, reason: 'unsupportedRule' });
      continue;
    }
    if (parsedRoute.plain.isCatchAll) continue;

    const routePath = resolveOutboundPath(config, inventory, parsedRoute.target);
    if (routePath.kind === 'unknown') {
      unknownRules.push({ routeRuleIndex: routeIndex, reason: routePath.reason });
      continue;
    }
    if (routePath.kind === 'block') continue;

    for (const matcherKey of ALIGNMENT_MATCHER_KEYS) {
      const rawItems = parsedRoute.plain.matchers[matcherKey];
      if (rawItems === undefined) continue;
      const items = [...new Set(rawItems)];
      let unknownReason: AlignmentUnknownReason | null = null;
      const mismatchBuckets = new Map<
        string,
        {
          items: string[];
          dnsMatch: DnsMatchOrigin;
          dnsPathObj: PathEndpoint;
          dnsNodePath: JSONPath;
        }
      >();
      let groupAligned = 0;

      for (const item of items) {
        if (matcherKey === 'rule_set' && !isDomainBearingRuleSet(config, item, options.domainRuleSetTags)) {
          unknownReason ??= 'ruleSet';
          continue;
        }

        const barrier = checkEarlierRouteBarriers(
          config,
          inventory,
          routeIndex,
          matcherKey,
          item,
          routePath,
          ruleMode,
          pairedRuleSets
        );
        if (barrier !== null) {
          unknownReason ??= barrier;
          continue;
        }

        const dnsResult = evaluateDnsMatchForItem(
          config,
          inventory,
          matcherKey,
          item,
          ruleMode,
          pairedRuleSets,
          routePath,
          defaultDns
        );
        if (!dnsResult.ok) {
          unknownReason ??= dnsResult.reason;
          continue;
        }

        const cmp = comparePathEndpoints(routePath, dnsResult.path);
        if (cmp === 'unknown') {
          unknownReason ??= 'server';
          continue;
        }
        if (cmp === 'equal') {
          groupAligned += 1;
          continue;
        }

        const bucketKey = JSON.stringify(dnsResult.origin);
        const existing = mismatchBuckets.get(bucketKey);
        if (existing === undefined) {
          mismatchBuckets.set(bucketKey, {
            items: [item],
            dnsMatch: dnsResult.origin,
            dnsPathObj: dnsResult.path,
            dnsNodePath: dnsResult.nodePath,
          });
        } else {
          existing.items.push(item);
        }
      }

      if (groupAligned > 0) alignedCount += 1;
      if (unknownReason !== null && mismatchBuckets.size === 0) {
        unknownRules.push({ routeRuleIndex: routeIndex, reason: unknownReason });
      }

      for (const [bucketKey, bucket] of mismatchBuckets.entries()) {
        const repair = planFindingRepair(
          config,
          inventory,
          coreVersion,
          items,
          parsedRoute.target,
          routePath,
          matcherKey,
          bucket.items,
          bucket.dnsMatch,
          ruleMode,
          pairedRuleSets
        );
        findings.push({
          id: `${String(routeIndex)}:${matcherKey}:${bucketKey}`,
          routeRuleIndex: routeIndex,
          routeRulePath: [...RULES_PATH, routeIndex],
          routeOutbound: parsedRoute.target,
          routePath,
          matcherKey,
          items: bucket.items,
          dnsMatch: bucket.dnsMatch,
          dnsPathObj: bucket.dnsPathObj,
          dnsNodePath: bucket.dnsNodePath,
          clashRuleModeAssumed:
            ruleMode &&
            ((config.route?.rules ?? []).some((r) => isInactiveClashModeRule(r, true)) ||
              (config.dns?.rules ?? []).some((r) => isInactiveClashModeRule(r, true))),
          repair,
        });
      }
    }
  }

  return { status: 'ready', findings, alignedCount, unknownRules };
}

export type DnsAlignmentRepairResult =
  | { ok: true; text: string }
  | { ok: false; reason: DnsRepairReason | 'stale' | 'draft' };

/**
 * Revalidates `findingId` against the supplied `text` revision and prepares an in-place
 * JSONC edit without altering unrelated rules, comments, or rule precedence.
 */
export function planDnsAlignmentRepair(
  text: string,
  coreVersion: string | undefined,
  findingId: string,
  options: DnsAlignmentOptions = {}
): DnsAlignmentRepairResult {
  const summary = analyzeDnsRouteAlignment(text, coreVersion, options);
  if (summary.status !== 'ready') return { ok: false, reason: 'stale' };

  const finding = summary.findings.find((item) => item.id === findingId);
  if (finding === undefined) return { ok: false, reason: 'stale' };
  if (!finding.repair.supported) return { ok: false, reason: finding.repair.reason };

  const plan = finding.repair;
  let candidate: string | null = text;

  if (plan.strategy === 'extendRule') {
    const fieldPath = [...sectionNodePath(CONFIG_SECTION.DnsRules, plan.targetRuleIndex), plan.matcherKey];
    const current = findValue(text, fieldPath);
    if (plan.promoteFromString) {
      if (typeof current !== 'string') return { ok: false, reason: 'stale' };
      candidate = setValue(text, fieldPath, [current, ...plan.items]);
    } else {
      if (!Array.isArray(current)) return { ok: false, reason: 'stale' };
      let nextLength = current.length;
      for (const item of plan.items) {
        if (candidate === null) break;
        candidate = insertValue(candidate, [...fieldPath, nextLength], item);
        nextLength += 1;
      }
    }
  } else if (plan.strategy === 'replaceRuleServer') {
    const serverPath = [...sectionNodePath(CONFIG_SECTION.DnsRules, plan.targetRuleIndex), 'server'];
    candidate = setValue(text, serverPath, plan.targetServer);
  } else {
    const newRule = {
      [plan.matcherKey]: plan.items,
      action: 'route',
      server: plan.targetServer,
    };
    const existingRules = findValue(text, ['dns', 'rules']);
    if (existingRules === undefined) {
      candidate = setValue(text, ['dns', 'rules'], [newRule]);
    } else {
      candidate = insertValue(text, sectionNodePath(CONFIG_SECTION.DnsRules, plan.insertIndex), newRule);
    }
  }

  if (candidate === null || hasDuplicateJsoncKeys(candidate) || parseConfig(candidate).config === null) {
    return { ok: false, reason: 'draft' };
  }

  const rechecked = analyzeDnsRouteAlignment(candidate, coreVersion, options);
  const stillUnaligned =
    rechecked.status !== 'ready' ||
    rechecked.findings.some(
      (item) =>
        item.routeRuleIndex === finding.routeRuleIndex &&
        item.matcherKey === finding.matcherKey &&
        item.items.some((entry) => finding.items.includes(entry))
    );
  if (stillUnaligned) {
    return { ok: false, reason: 'draft' };
  }

  return { ok: true, text: candidate };
}
