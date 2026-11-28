import { isLatencyServer, LATENCY_LEVEL, type ProxyGroup, type ServerLatencies } from '@entities/Proxy';

import type { OverviewOutbound } from './Overview.outbounds';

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
  ruleCount: number;
} & (
  | {
      kind: typeof OVERVIEW_ATTENTION.Failed;
      checks: readonly OverviewFailedCheck[];
      group?: { name: string; available: number; total: number };
    }
  | {
      kind: typeof OVERVIEW_ATTENTION.Slow;
      server: string;
      delay: number;
      usual: number | null;
      aboveCeiling: boolean;
      group: string | undefined;
      peers: readonly string[];
      serverTag: string;
    }
  | {
      kind: typeof OVERVIEW_ATTENTION.Unmeasured;
      server: string;
      serverTag: string;
    }
);

export function toOverviewAttention(
  rows: readonly OverviewOutbound[],
  latencies: ServerLatencies | undefined,
  groups: readonly ProxyGroup[] | undefined
) {
  if (latencies === undefined) return [];

  const failed = new Map<string, OverviewAttentionItem>();
  const slow = new Map<string, Extract<OverviewAttentionItem, { kind: typeof OVERVIEW_ATTENTION.Slow }>>();
  const unmeasured = new Map<string, OverviewAttentionItem>();

  function toFailedCheck(server: string): OverviewFailedCheck {
    const at = latencies?.get(server)?.current?.at;
    return { name: server, at: at !== undefined && Number.isFinite(Date.parse(at)) ? at : undefined };
  }

  for (const row of rows) {
    const { latency, health, ruleCount } = row;
    const name = row.name.label ?? row.name.tag;
    const failureKey = `failed:${row.name.tag}`;
    const earlier = failed.get(failureKey);
    if (earlier !== undefined) {
      earlier.ruleCount += ruleCount;
    } else if (health !== null && health.failedServers.length > 0) {
      failed.set(failureKey, {
        id: failureKey,
        ruleCount,
        kind: OVERVIEW_ATTENTION.Failed,
        checks: health.failedServers.map(toFailedCheck),
        group: { name, available: health.available, total: health.total },
      });
    } else if (latency?.reading.level === LATENCY_LEVEL.NoAnswer) {
      failed.set(failureKey, {
        id: failureKey,
        ruleCount,
        kind: OVERVIEW_ATTENTION.Failed,
        checks: [toFailedCheck(latency.server.tag)],
      });
    }

    if (latency === null) continue;

    const { level, usual, meter } = latency.reading;
    const serverTag = latency.server.tag;
    const server = latency.server.label ?? serverTag;
    const delay = meter.delay;

    const unmeasuredKey = `unmeasured:${serverTag}`;

    if (delay !== null && (level === LATENCY_LEVEL.AboveNorm || level === LATENCY_LEVEL.AboveCeiling)) {
      const group = row.nested.at(-1) ?? row.group;
      const slowKey = JSON.stringify([serverTag, group?.tag]);
      const current = slow.get(slowKey);
      if (current !== undefined) {
        current.ruleCount += ruleCount;
      } else {
        slow.set(slowKey, {
          id: slowKey,
          kind: OVERVIEW_ATTENTION.Slow,
          ruleCount,
          server,
          delay,
          usual,
          aboveCeiling: level === LATENCY_LEVEL.AboveCeiling,
          group: group?.label ?? group?.tag,
          peers:
            groups
              ?.find((entry) => entry.name === group?.tag)
              ?.nodes.filter((node) => node.name !== serverTag && isLatencyServer(node))
              .map((node) => node.name) ?? [],
          serverTag,
        });
      }
    } else if (delay === null && (level === undefined || level === LATENCY_LEVEL.NoMeasurement)) {
      const current = unmeasured.get(unmeasuredKey);
      if (current !== undefined) {
        current.ruleCount += ruleCount;
      } else {
        unmeasured.set(unmeasuredKey, {
          id: unmeasuredKey,
          kind: OVERVIEW_ATTENTION.Unmeasured,
          ruleCount,
          server,
          serverTag,
        });
      }
    }
  }

  return [...failed.values(), ...slow.values(), ...unmeasured.values()];
}
