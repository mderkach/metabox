import {
  readRuleNames,
  readRules,
  toFinalOutbound,
  toOutboundTypes,
  toURLTestTolerances,
  type ConfigDocument,
} from '@entities/Config';
import {
  CONNECTION_RULE_MATCH,
  connectionOutboundOf,
  connectionRuleMatch,
  type ConnectionRate,
  type ConnectionRow,
} from '@entities/Connection';
import type { SystemStat } from '@entities/Daemon';
import {
  GROUP_TYPES,
  LATENCY_LEVEL,
  isLatencyServer,
  toLatencyReading,
  toOutboundTargets,
  type OutboundMetadataMap,
  type ProxyGroup,
  type ProxyNode,
  type ProxyRuntime,
  type ServerLatencies,
  type ServerLatency,
} from '@entities/Proxy';
import { ROUTE_ORIGIN } from '@entities/Route';
import { RULE_TARGET, ruleSetReferencesOf, toRuleRowsFromNodes, type RuleRow } from '@entities/Rule';
import { isRecord } from '@shared/lib/isRecord';

export const OUTBOUND_KIND = {
  Group: 'group',
  Direct: 'direct',
  Block: 'block',
  Dns: 'dns',
  Server: 'server',
  Unknown: 'unknown',
} as const;

export const GROUP_CHOICE = {
  Manual: 'manual',
  Latency: 'latency',
  FirstAvailable: 'firstAvailable',
  LoadBalance: 'loadBalance',
  Automatic: 'automatic',
} as const;

export interface OverviewFallback {
  tag: string;
  rule: RuleRow | null;
}

interface OutboundConfig {
  rules: ReadonlyMap<string, RuleRow[]>;
  types: ReadonlyMap<string, string>;
  tolerances: ReadonlyMap<string, number>;
  fallback: OverviewFallback | null;
}

export interface OverviewRulePreview {
  id: string;
  caption: string;
  named: boolean;
  mode: boolean;
  ruleSets: string[];
}

export interface OutboundName {
  tag: string;
  label: string | undefined;
}

interface OutboundGroup extends OutboundName {
  health: OverviewOutbound['health'];
  tolerance: number | undefined;
  choice: (typeof GROUP_CHOICE)[keyof typeof GROUP_CHOICE];
  count: number;
}

interface OutboundConnectionStats extends ConnectionRate {
  count: number;
}

export interface OutboundLatency {
  server: OutboundName;
  latency: ServerLatency | undefined;
  reading: ReturnType<typeof toLatencyReading>;
  automatedNorm: boolean;
}

type OutboundTraffic = Pick<NonNullable<SystemStat['outbounds']>[number], 'bytes' | 'rate' | 'origin'>;

export type OutboundRate =
  | { kind: 'directional'; down: number; up: number }
  | { kind: 'combined'; rate: number; origin: string }
  | { kind: 'idle' };

export function toOutboundRateTotal(rate: OutboundRate | null): number {
  if (rate?.kind === 'directional') return rate.down + rate.up;
  if (rate?.kind === 'combined') return rate.rate;

  return 0;
}

export interface OverviewOutbound {
  name: OutboundName;
  proxyAvailable: boolean;
  kind: (typeof OUTBOUND_KIND)[keyof typeof OUTBOUND_KIND];
  group: OutboundGroup | null;
  nested: OutboundGroup[];
  latency: OutboundLatency | null;
  health: {
    failed: number;
    total: number;
    available: number;
    failedServers: readonly OutboundName[];
  } | null;
  rules: OverviewRulePreview[];
  final: boolean;
  traffic: OutboundTraffic | null;
  rate: OutboundRate | null;
  connections: number | null;
}

export function outboundRowKey(row: OverviewOutbound): string {
  if (!row.final) return `rule:${row.name.tag}`;

  return `${row.rules.length > 0 ? 'catch-all' : 'final'}:${row.name.tag}`;
}

const ROW_PRIORITY = { Ordinary: 0, Direct: 1, Final: 2 } as const;
const NO_CONNECTIONS: OutboundConnectionStats = { count: 0, down: 0, up: 0 };
const NO_TRAFFIC = { bytes: 0, rate: 0, origin: ROUTE_ORIGIN.Observed };
const GROUP_CONFIG_TYPES = new Set(Array.from(GROUP_TYPES, (type) => type.toLowerCase()));
const RUNTIME_GROUP_CHOICE: Readonly<Record<string, OutboundGroup['choice']>> = {
  URLTest: GROUP_CHOICE.Latency,
  Fallback: GROUP_CHOICE.FirstAvailable,
  LoadBalance: GROUP_CHOICE.LoadBalance,
};

export function toOverviewOutboundConfig(text: string, config: ConfigDocument | null): OutboundConfig {
  const rules = new Map<string, RuleRow[]>();

  const nodes = readRules(text);
  const configured = toFinalOutbound(config);
  let fallback: OutboundConfig['fallback'] = configured === null ? null : { tag: configured, rule: null };

  for (const rule of toRuleRowsFromNodes(nodes, readRuleNames(text))) {
    const node = nodes[rule.index - 1];
    if (!isRecord(node)) continue;

    const unconditional = rule.recognized && rule.isCatchAll && !rule.invert;
    if (unconditional && (node.action === 'reject' || node.action === 'hijack-dns')) {
      fallback = null;
      break;
    }
    if (rule.targetKind !== RULE_TARGET.Outbound) continue;
    if (unconditional && (node.action === undefined || node.action === 'route')) {
      fallback = { tag: rule.target, rule };
      break;
    }

    const group = rules.get(rule.target);
    if (group === undefined) rules.set(rule.target, [rule]);
    else group.push(rule);
    if (unconditional && node.action === 'bypass') {
      fallback = null;
      break;
    }
  }

  return { rules, fallback, types: toOutboundTypes(config), tolerances: toURLTestTolerances(config) };
}

export function toOverviewOutboundConnections(connections: readonly ConnectionRow[], catchAll: string | undefined) {
  const byRule = new Map<string, OutboundConnectionStats>();
  const byFinal = new Map<string, OutboundConnectionStats>();
  let ambiguousCatchAll = false;

  for (const connection of connections) {
    const tag = connectionOutboundOf(connection);
    const match = connectionRuleMatch(connection, tag, catchAll);
    if (match === CONNECTION_RULE_MATCH.Ambiguous) {
      ambiguousCatchAll = true;
      continue;
    }
    if (tag === null || match === CONNECTION_RULE_MATCH.ShadowedFinal) continue;

    const rows = match === CONNECTION_RULE_MATCH.Default ? byFinal : byRule;
    const stats = rows.get(tag) ?? { ...NO_CONNECTIONS };

    stats.count += 1;
    stats.down += connection.downRate;
    stats.up += connection.upRate;
    rows.set(tag, stats);
  }

  return { byRule, byFinal, ambiguousCatchAll };
}

function toGroupChoice(group: ProxyGroup): OutboundGroup['choice'] {
  if (group.selectable) return GROUP_CHOICE.Manual;

  return RUNTIME_GROUP_CHOICE[group.type] ?? GROUP_CHOICE.Automatic;
}

function toOutboundKind(type: string | undefined, group: boolean, server: boolean): OverviewOutbound['kind'] {
  if (group || (type !== undefined && GROUP_CONFIG_TYPES.has(type))) return OUTBOUND_KIND.Group;
  if (server) return OUTBOUND_KIND.Server;
  if (type === 'direct') return OUTBOUND_KIND.Direct;
  if (type === 'block' || type === 'reject') return OUTBOUND_KIND.Block;
  if (type === 'dns') return OUTBOUND_KIND.Dns;

  return type === undefined ? OUTBOUND_KIND.Unknown : OUTBOUND_KIND.Server;
}

function toOutboundRate(current: OutboundConnectionStats | null, traffic: OutboundTraffic | null): OutboundRate | null {
  // The daemon can see bytes from connections that opened and closed between panel snapshots.
  if (traffic !== null && traffic.rate > 0 && (current === null || (current.down === 0 && current.up === 0))) {
    return { kind: 'combined', rate: traffic.rate, origin: traffic.origin };
  }

  if (current !== null && current.count > 0) return { kind: 'directional', down: current.down, up: current.up };

  return current !== null || traffic !== null ? { kind: 'idle' } : null;
}

export function toOverviewOutbounds({
  config,
  runtime,
  metadata,
  latencies,
  legacyNorm,
  traffic,
  connections,
  subject,
}: {
  config: OutboundConfig;
  runtime: ProxyRuntime | undefined;
  metadata: OutboundMetadataMap | undefined;
  latencies: ServerLatencies | undefined;
  legacyNorm: boolean;
  traffic: SystemStat['outbounds'];
  connections: ReturnType<typeof toOverviewOutboundConnections> | null;
  subject: (rule: RuleRow) => string;
}): OverviewOutbound[] {
  const proxyTags = new Set(toOutboundTargets(runtime));
  const groups = new Map(runtime?.groups.map((group) => [group.name, group]));
  const nodes = new Map(runtime?.standalone.map((node) => [node.name, node]));
  const volumes = new Map(traffic?.map((volume) => [volume.tag, volume]));

  function toName(tag: string): OutboundName {
    return { tag, label: metadata?.get(tag)?.label };
  }

  function toGroup(group: ProxyGroup): OutboundGroup {
    return {
      ...toName(group.name),
      choice: toGroupChoice(group),
      count: group.nodes.length,
      health: groupHealth(group),
      tolerance: config.tolerances.get(group.name),
    };
  }

  function toServerLatency(node: ProxyNode): OutboundLatency {
    const latency = latencies?.get(node.name);
    const manualNorm = metadata?.get(node.name)?.normMs;
    const reading = toLatencyReading(latency, manualNorm, legacyNorm);

    return {
      server: toName(node.name),
      latency,
      reading,
      automatedNorm: manualNorm === undefined,
    };
  }

  function groupHealth(parent: ProxyGroup): OverviewOutbound['health'] {
    const servers = new Set<string>();
    const seen = new Set<string>();
    const pending = [parent];

    for (const group of pending) {
      if (seen.has(group.name)) continue;
      seen.add(group.name);
      for (const node of group.nodes) {
        const nested = groups.get(node.name);
        if (nested !== undefined) pending.push(nested);
        else if (isLatencyServer(node)) servers.add(node.name);
      }
    }

    if (servers.size === 0) return null;

    const serverTags = [...servers];
    const failedTags = serverTags.filter((tag) => latencies?.get(tag)?.level === LATENCY_LEVEL.NoAnswer);
    const available = serverTags.filter((tag) => {
      const latency = latencies?.get(tag);
      return (
        latency?.current?.delayMS != null &&
        latency.level !== LATENCY_LEVEL.NoMeasurement &&
        latency.level !== LATENCY_LEVEL.NoAnswer
      );
    }).length;

    return { failed: failedTags.length, total: servers.size, available, failedServers: failedTags.map(toName) };
  }

  function toRow(tag: string, final: boolean, rules: readonly RuleRow[]): OverviewOutbound {
    const group = groups.get(tag);
    const nested: OutboundGroup[] = [];
    const visited = new Set<string>([tag]);
    let terminal = group?.now ?? null;

    while (terminal !== null && !visited.has(terminal)) {
      visited.add(terminal);
      const chosen = groups.get(terminal);
      if (chosen === undefined) break;

      nested.push(toGroup(chosen));
      terminal = chosen.now;
    }

    const selected = group === undefined ? tag : terminal;
    const node = selected === null ? undefined : nodes.get(selected);
    const server = node !== undefined && isLatencyServer(node) ? node : null;
    const volume = volumes.get(tag);
    const explicit = config.fallback?.rule?.target === tag;
    const ambiguous = explicit && connections?.ambiguousCatchAll === true;
    // Period counters combine every explicit rule for a tag. Only route.final has a separate counter.
    const sharedVolume = explicit && (config.rules.has(tag) || connections?.byRule.has(tag) === true || ambiguous);
    const total = final && !explicit ? volume?.final : volume;
    const value = sharedVolume ? null : (total ?? (traffic === undefined ? null : NO_TRAFFIC));
    const current = final ? connections?.byFinal.get(tag) : connections?.byRule.get(tag);
    const active = connections === null || ambiguous ? null : (current ?? NO_CONNECTIONS);

    const outer = group === undefined ? null : toGroup(group);
    return {
      name: toName(tag),
      proxyAvailable: proxyTags.has(tag),
      kind: toOutboundKind(
        config.types.get(tag) ?? nodes.get(tag)?.type.toLowerCase(),
        group !== undefined,
        server !== null
      ),
      group: outer,
      nested,
      latency: server === null ? null : toServerLatency(server),
      health: outer?.health ?? null,
      rules: rules.map((rule) => ({
        id: rule.id,
        caption: subject(rule),
        named: rule.name !== null,
        ruleSets: ruleSetReferencesOf(rule),
        mode:
          rule.name === null &&
          rule.group === null &&
          rule.matchers.length === 1 &&
          rule.matchers[0].key === 'clash_mode',
      })),
      final,
      traffic: value,
      rate: toOutboundRate(active, value),
      connections: active?.count ?? null,
    };
  }

  const rows = Array.from(config.rules, ([tag, rules]) => toRow(tag, false, rules));
  if (config.fallback !== null) {
    const { tag, rule } = config.fallback;
    rows.push(toRow(tag, true, rule === null ? [] : [rule]));
  }

  function rank(row: OverviewOutbound): number {
    if (row.final) return ROW_PRIORITY.Final;

    return row.kind === OUTBOUND_KIND.Direct ? ROW_PRIORITY.Direct : ROW_PRIORITY.Ordinary;
  }

  return rows.sort(
    (left, right) => rank(left) - rank(right) || (right.traffic?.bytes ?? 0) - (left.traffic?.bytes ?? 0)
  );
}
