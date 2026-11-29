import { LATENCY_LEVEL } from '@entities/Proxy';
import { cn } from '@shared/lib/utils';

import type { OverviewLinks } from '../model/Overview.links';
import { OUTBOUND_KIND, type OverviewOutbound } from '../model/Overview.outbounds';
import { OUTBOUND_ROW_GRID, type OUTBOUND_LEADING_COLUMNS } from './Overview.outboundStyles';
import { OverviewOutboundConnections } from './OverviewOutboundConnections';
import { OverviewOutboundIdentity } from './OverviewOutboundIdentity';
import { OverviewOutboundLatency } from './OverviewOutboundLatency';
import { OverviewOutboundRate } from './OverviewOutboundRate';
import { OverviewOutboundRules } from './OverviewOutboundRules';

export function OverviewOutboundRow({
  row,
  links,
  simpleAvailable,
  periodSeconds,
  history,
  latencyAvailable,
  leadingColumns,
}: {
  row: OverviewOutbound;
  links: Pick<OverviewLinks, 'rules' | 'ruleSet' | 'proxy'>;
  simpleAvailable: boolean;
  periodSeconds: number | undefined;
  history: number[] | undefined;
  latencyAvailable: boolean;
  leadingColumns: (typeof OUTBOUND_LEADING_COLUMNS)[keyof typeof OUTBOUND_LEADING_COLUMNS];
}) {
  const { traffic } = row;
  const idle = !row.final && traffic?.bytes === 0 && row.rate?.kind === 'idle';
  const latencyApplies = row.kind === OUTBOUND_KIND.Group || row.kind === OUTBOUND_KIND.Server;
  const level = row.latency?.reading.level;
  const failed = latencyAvailable && (level === LATENCY_LEVEL.NoAnswer || (row.health?.failed ?? 0) > 0);
  const slow = latencyAvailable && (level === LATENCY_LEVEL.AboveNorm || level === LATENCY_LEVEL.AboveCeiling);

  return (
    <div
      role='row'
      className={cn(
        OUTBOUND_ROW_GRID,
        'grid-cols-1 items-start border-t border-border wrap-anywhere lg:items-center max-lg:@min-[16rem]:grid-cols-2 max-lg:@min-[20rem]:grid-cols-3',
        row.final && 'last:rounded-b-2xl',
        failed && 'bg-signal-bad/8',
        !failed && slow && 'bg-signal-warn/8',
        !failed && !slow && row.final && 'bg-table-head'
      )}
    >
      {leadingColumns.map((column) =>
        column === 'rules' ? (
          <OverviewOutboundRules key={column} row={row} quiet={idle} links={links} simpleAvailable={simpleAvailable} />
        ) : (
          <OverviewOutboundIdentity key={column} row={row} quiet={idle} proxyLink={links.proxy} />
        )
      )}
      <OverviewOutboundLatency
        latency={row.latency}
        health={row.health}
        applicable={latencyApplies}
        available={latencyAvailable}
      />
      <OverviewOutboundRate row={row} history={failed ? undefined : history} />
      <OverviewOutboundConnections connections={row.connections} traffic={traffic} periodSeconds={periodSeconds} />
    </div>
  );
}
