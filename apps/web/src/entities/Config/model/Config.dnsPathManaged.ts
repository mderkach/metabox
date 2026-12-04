import { z } from 'zod';

import { isRecord } from '@shared/lib/isRecord';
import { hasDuplicateJsoncKeys } from '@shared/lib/jsonc';

import { parseConfig } from '../api/Config.query';
import { onlyKeys } from './Config.dnsPath';
import { findValue, insertValue, RULES_PATH, setValue, type ConfigDocument } from './Config.model';
import { diffNode } from './Config.patch';

export interface ManagedDnsPlane {
  redirectPort: number;
  tproxyPort: number;
  dnsPort: number;
  selfMark: number;
}

const IPV4 = z.ipv4();
const UUID = z.uuid();
const MAX_PORT = 65_535;
const MAX_MARK = 0xffffffff;
const PORT = z.int().min(1).max(MAX_PORT);
const MARK = z.int().min(1).max(MAX_MARK);
const MANAGED_EXIT_COUNT = 2;
const REDIRECT = 'redirect-in';
const TPROXY = 'tproxy-in';
const DNS = 'dns-in';
const DIRECT = 'direct';
const DNS_DIRECT = 'dns-direct';
const DNS_PROXY = 'dns-proxy';
const DIRECT_OUTBOUND = { type: 'direct', tag: DIRECT };
const MANAGED_RULES = [
  { inbound: [DNS], action: 'hijack-dns' },
  { inbound: [REDIRECT, TPROXY], action: 'sniff', sniffer: ['http', 'tls'] },
];

function hasManagedRulePrefix(rules: unknown): boolean {
  return Array.isArray(rules) && diffNode([], rules.slice(0, MANAGED_RULES.length), MANAGED_RULES).length === 0;
}

export function hasManagedCatalogIngress(text: string): boolean {
  return hasManagedRulePrefix(findValue(text, RULES_PATH));
}

function validPlane({ dnsPort, redirectPort, tproxyPort, selfMark }: ManagedDnsPlane): boolean {
  const ports = [dnsPort, redirectPort, tproxyPort];
  return (
    MARK.safeParse(selfMark).success &&
    ports.every((port) => PORT.safeParse(port).success) &&
    new Set(ports).size === ports.length
  );
}

function managedInbounds(plane: ManagedDnsPlane) {
  return [
    { type: 'redirect', tag: REDIRECT, listen: '0.0.0.0', listen_port: plane.redirectPort },
    { type: 'tproxy', tag: TPROXY, listen: '0.0.0.0', listen_port: plane.tproxyPort, network: 'udp' },
    { type: 'direct', tag: DNS, listen: '127.0.0.1', listen_port: plane.dnsPort, network: 'udp' },
  ];
}

function managedResolvers(upstream: string, proxy: string) {
  return [
    { type: 'tcp', tag: DNS_DIRECT, server: upstream, detour: DIRECT },
    { type: 'tcp', tag: DNS_PROXY, server: upstream, detour: proxy },
  ];
}

function plainVlessTag(node: unknown): string | undefined {
  if (
    !isRecord(node) ||
    node.type !== 'vless' ||
    typeof node.tag !== 'string' ||
    node.tag.trim() === '' ||
    node.tag === DIRECT ||
    !onlyKeys(node, 'type', 'tag', 'server', 'server_port', 'uuid') ||
    !IPV4.safeParse(node.server).success ||
    !PORT.safeParse(node.server_port).success ||
    !UUID.safeParse(node.uuid).success
  ) {
    return undefined;
  }

  return node.tag;
}

function bareExit(text: string) {
  const { config, unknown } = parseConfig(text);

  if (
    config === null ||
    unknown.length !== 0 ||
    hasDuplicateJsoncKeys(text) ||
    !onlyKeys(config, 'outbounds', 'experimental') ||
    (config.experimental !== undefined && !onlyKeys(config.experimental, 'clash_api')) ||
    config.outbounds?.length !== 1
  ) {
    return undefined;
  }

  return plainVlessTag(config.outbounds[0]);
}

export function canStartManagedConfig(text: string, plane: ManagedDnsPlane): boolean {
  return validPlane(plane) && bareExit(text) !== undefined;
}

/** Add the first managed listeners and defaults without rewriting the imported server or applied Clash API. */
export function planManagedStarter(text: string, upstream: string, plane: ManagedDnsPlane): string | null {
  const tag = bareExit(text);

  if (tag === undefined || !validPlane(plane) || !IPV4.safeParse(upstream).success) return null;

  const withDirect = insertValue(text, ['outbounds', 1], DIRECT_OUTBOUND);
  if (withDirect === null) return null;

  const withInbounds = setValue(withDirect, ['inbounds'], managedInbounds(plane));
  const withDns = setValue(withInbounds, ['dns'], { servers: managedResolvers(upstream, tag), final: DNS_DIRECT });
  const candidate = setValue(withDns, ['route'], {
    rules: MANAGED_RULES,
    final: DIRECT,
    default_domain_resolver: DNS_DIRECT,
    default_mark: plane.selfMark,
  });

  return parseConfig(candidate).config === null ? null : candidate;
}

export function managedStarterExit(config: ConfigDocument, plane: ManagedDnsPlane | undefined): string | undefined {
  if (
    plane === undefined ||
    !validPlane(plane) ||
    !onlyKeys(config, 'inbounds', 'outbounds', 'dns', 'route', 'experimental') ||
    (config.experimental !== undefined && !onlyKeys(config.experimental, 'clash_api')) ||
    config.outbounds?.length !== MANAGED_EXIT_COUNT
  ) {
    return undefined;
  }

  const [proxy, direct] = config.outbounds;
  const { inbounds, dns, route } = config;
  const tag = plainVlessTag(proxy);
  const firstResolver = dns?.servers?.[0];
  const upstream = firstResolver?.type === 'tcp' ? firstResolver.server : undefined;

  if (
    tag === undefined ||
    direct.type !== 'direct' ||
    direct.tag !== DIRECT ||
    !onlyKeys(direct, 'type', 'tag') ||
    diffNode([], inbounds, managedInbounds(plane)).length !== 0 ||
    dns === undefined ||
    dns.final !== DNS_DIRECT ||
    !onlyKeys(dns, 'servers', 'rules', 'final') ||
    typeof upstream !== 'string' ||
    !IPV4.safeParse(upstream).success ||
    diffNode([], dns.servers, managedResolvers(upstream, tag)).length !== 0 ||
    route === undefined ||
    route.final !== DIRECT ||
    route.default_domain_resolver !== DNS_DIRECT ||
    route.default_mark !== plane.selfMark ||
    !onlyKeys(route, 'rules', 'rule_set', 'final', 'default_domain_resolver', 'default_mark') ||
    !hasManagedRulePrefix(route.rules)
  ) {
    return undefined;
  }

  return tag;
}

export function managedCatalogPath(config: ConfigDocument, outbound: string, plane: ManagedDnsPlane | undefined) {
  return managedStarterExit(config, plane) === outbound
    ? { resolvers: [DNS_PROXY], routeStart: MANAGED_RULES.length }
    : undefined;
}
