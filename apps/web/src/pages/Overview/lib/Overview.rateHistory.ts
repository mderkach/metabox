import { useState } from 'react';

import type { SystemStat } from '@entities/Daemon';

import { outboundRowKey, toOutboundRateTotal, type OverviewOutbound } from '../model/Overview.outbounds';

const HISTORY_POINTS = 24;

interface RateHistory {
  frame: SystemStat | null;
  byRow: ReadonlyMap<string, number[]>;
}

/** Samples belong to this screen and to the current core process. */
export function useOverviewRateHistory(frame: SystemStat | null, rows: readonly OverviewOutbound[]) {
  const [history, setHistory] = useState<RateHistory>(() => ({ frame: null, byRow: new Map() }));

  const sameFrame = frame === history.frame;
  const hasNewRow = rows.some((row) => row.rate !== null && !history.byRow.has(outboundRowKey(row)));
  if (sameFrame && (frame === null || !hasNewRow)) return history.byRow;

  const previous = history.frame?.singbox?.pid === frame?.singbox?.pid ? history.byRow : undefined;
  const byRow = new Map<string, number[]>();

  if (frame !== null) {
    for (const row of rows) {
      if (row.rate === null) continue;
      const rate = toOutboundRateTotal(row.rate);
      const key = outboundRowKey(row);
      const samples = previous?.get(key);
      byRow.set(key, sameFrame && samples !== undefined ? samples : [...(samples ?? []), rate].slice(-HISTORY_POINTS));
    }
  }

  setHistory({ frame, byRow });

  return byRow;
}
