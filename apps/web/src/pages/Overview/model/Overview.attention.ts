import { isLatencyServer, LATENCY_LEVEL, type ProxyGroup, type ProxyNode, type ServerLatencies } from '@entities/Proxy';

import { GROUP_CHOICE, type OutboundName, type OverviewOutbound, type OverviewRulePreview } from './Overview.outbounds';

export const OVERVIEW_ATTENTION = {
  Failed: 'failed',
  Slow: 'slow',
  Unmeasured: 'unmeasured',
} as const;

export interface OverviewFailedCheck {
  name: string;
  at: string | undefined;
}

export type OverviewAttentionItem = {
  id: string;
  rules: OverviewRulePreview[];
} & (
  | {
      kind: typeof OVERVIEW_ATTENTION.Failed;
      checks: readonly OverviewFailedCheck[];
      group?: { tag: string; name: string; available: number; total: number };
      blocked: boolean;
      selector: string | undefined;
      replacement: string | undefined;
    }
  | {
      kind: typeof OVERVIEW_ATTENTION.Slow;
      server: string;
      delay: number;
      usual: number | null;
      aboveCeiling: boolean;
      group: string | undefined;
      peers: readonly string[];
      tolerance: number | undefined;
      withinTolerance: boolean;
      serverTag: string;
    }
  | {
      kind: typeof OVERVIEW_ATTENTION.Unmeasured;
      server: string;
      serverTag: string;
    }
);

function toMemberServer(node: ProxyNode, groups: ReadonlyMap<string, ProxyGroup>): ProxyNode | undefined {
  let member: ProxyNode | undefined = node;
  const visited = new Set<string>();
  while (member !== undefined) {
    const group = groups.get(member.name);
    if (group === undefined) break;
    if (visited.has(group.name)) return undefined;
    visited.add(group.name);
    member = group.nodes.find((entry) => entry.name === group.now);
  }
  return member;
}

export function toOverviewAttention(
  rows: readonly OverviewOutbound[],
  latencies: ServerLatencies | undefined,
  groups: readonly ProxyGroup[] | undefined
) {
  if (latencies === undefined) return [];

  const byTag = new Map(groups?.map((group) => [group.name, group]));
  const failed = new Map<string, Extract<OverviewAttentionItem, { kind: typeof OVERVIEW_ATTENTION.Failed }>>();
  const slow = new Map<string, OverviewAttentionItem>();
  const unmeasured = new Map<string, OverviewAttentionItem>();

  function toFailedCheck(server: OutboundName): OverviewFailedCheck {
    const at = latencies?.get(server.tag)?.current?.at;
    return {
      name: server.label ?? server.tag,
      at: at !== undefined && Number.isFinite(Date.parse(at)) ? at : undefined,
    };
  }

  function hasReply(tag: string): boolean {
    const reading = latencies?.get(tag);
    return (
      reading?.current?.delayMS != null &&
      reading.level !== LATENCY_LEVEL.NoMeasurement &&
      reading.level !== LATENCY_LEVEL.NoAnswer
    );
  }

  for (const row of rows) {
    const { latency, rules } = row;
    const chain = row.group === null ? [] : [row.group, ...row.nested];
    const group = chain.at(-1);
    const health = group?.health;
    const activeFailed = latency?.reading.level === LATENCY_LEVEL.NoAnswer;
    const allFailed = health != null && health.failed > 0 && health.failed === health.total;
    const runtimeGroup = group === undefined ? undefined : byTag.get(group.tag);
    const blocked =
      (allFailed && (latency !== null || runtimeGroup?.now == null)) ||
      (activeFailed && (group === undefined || group.choice === GROUP_CHOICE.Manual));

    const affected = !blocked && (row.health?.failed ?? 0) > (health?.failed ?? 0) ? row.group : group;
    const affectedHealth = affected?.health;
    const failedServers = affectedHealth?.failedServers ?? (activeFailed ? [latency.server] : []);
    if (failedServers.length > 0) {
      let selector: string | undefined;
      let replacement: string | undefined;
      if (blocked) {
        for (const step of chain.toReversed()) {
          const manual = byTag.get(step.tag);
          if (manual?.selectable !== true) continue;

          selector ??= manual.name;
          const alternate = manual.nodes.find((node) => {
            if (node.name === manual.now) return false;
            const server = toMemberServer(node, byTag);
            return (
              server !== undefined && (server.type === 'Direct' || (isLatencyServer(server) && hasReply(server.name)))
            );
          });
          if (alternate !== undefined) {
            selector = manual.name;
            replacement = alternate.name;
            break;
          }
        }
      }
      const failureKey = JSON.stringify(['failed', affected?.tag ?? row.name.tag, selector]);
      const earlier = failed.get(failureKey);
      if (earlier !== undefined) earlier.rules.push(...rules);
      else {
        failed.set(failureKey, {
          id: failureKey,
          rules: [...rules],
          kind: OVERVIEW_ATTENTION.Failed,
          checks: failedServers.map(toFailedCheck),
          group:
            affected != null && affectedHealth != null
              ? {
                  tag: affected.tag,
                  name: affected.label ?? affected.tag,
                  available: affectedHealth.available,
                  total: affectedHealth.total,
                }
              : undefined,
          blocked,
          selector,
          replacement,
        });
      }
    }

    if (latency === null) continue;

    const { level, usual, meter } = latency.reading;
    const serverTag = latency.server.tag;
    const server = latency.server.label ?? serverTag;
    const delay = meter.delay;
    if (delay !== null && (level === LATENCY_LEVEL.AboveNorm || level === LATENCY_LEVEL.AboveCeiling)) {
      const slowKey = JSON.stringify([serverTag, group?.tag]);
      const current = slow.get(slowKey);
      if (current !== undefined) current.rules.push(...rules);
      else {
        const auto = group?.choice === GROUP_CHOICE.Latency ? runtimeGroup : undefined;
        const others = auto?.nodes.filter((node) => node.name !== auto.now) ?? [];
        const peers = new Set<string>();
        for (const node of others) {
          const peer = toMemberServer(node, byTag);
          if (peer !== undefined && isLatencyServer(peer) && peer.name !== serverTag) peers.add(peer.name);
        }
        const tolerance = auto === undefined ? undefined : group?.tolerance;
        const withinTolerance =
          tolerance !== undefined &&
          peers.size > 0 &&
          peers.size === others.length &&
          [...peers].every((peer) => {
            const peerDelay = latencies.get(peer)?.current?.delayMS;
            return hasReply(peer) && peerDelay != null && delay - peerDelay <= tolerance;
          });
        slow.set(slowKey, {
          id: slowKey,
          kind: OVERVIEW_ATTENTION.Slow,
          rules: [...rules],
          server,
          delay,
          usual,
          aboveCeiling: level === LATENCY_LEVEL.AboveCeiling,
          group: group?.label ?? group?.tag,
          peers: [...peers],
          tolerance,
          withinTolerance,
          serverTag,
        });
      }
    } else if (delay === null && (level === undefined || level === LATENCY_LEVEL.NoMeasurement)) {
      const id = `unmeasured:${serverTag}`;
      const current = unmeasured.get(id);
      if (current !== undefined) current.rules.push(...rules);
      else unmeasured.set(id, { id, kind: OVERVIEW_ATTENTION.Unmeasured, rules: [...rules], server, serverTag });
    }
  }

  const failures = [...failed.values()].sort((a, b) => Number(b.blocked) - Number(a.blocked));
  return [...failures, ...slow.values(), ...unmeasured.values()];
}
