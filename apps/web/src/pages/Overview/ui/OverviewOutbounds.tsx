import type { ComponentProps, RefObject } from 'react';
import { useTranslation } from 'react-i18next';

import { usePanelAsSheet } from '@shared/lib/media';
import { cn } from '@shared/lib/utils';
import {
  CARD_FLUSH,
  Card,
  Empty,
  EMPTY_INLINE,
  EmptyDescription,
  EmptyHeader,
  MissingReading,
  QueryFailure,
  TABLE_HEADER,
} from '@shared/ui';

import { OVERVIEW_NS } from '../i18n/Overview.namespace.generated';
import { CORE_GAP, type CoreGap } from '../lib/Overview.lib';
import type { OverviewLinks } from '../model/Overview.links';
import { outboundRowKey, type OverviewOutbound } from '../model/Overview.outbounds';
import { OUTBOUND_LEADING_COLUMNS, OUTBOUND_ROW_GRID } from './Overview.outboundStyles';
import { OverviewCoreGap } from './OverviewCoreGap';
import { OverviewOutboundRow } from './OverviewOutboundRow';
import { OverviewSection } from './OverviewSection';

export function OverviewOutbounds({
  readingsRef,
  rows,
  links,
  simpleAvailable,
  history,
  periodSeconds,
  reachable,
  gap,
  waiting,
  failure,
  latencyAvailable,
}: {
  readingsRef: RefObject<HTMLDivElement | null>;
  rows: readonly OverviewOutbound[];
  links: Pick<OverviewLinks, 'rules' | 'ruleSet' | 'proxy'>;
  simpleAvailable: boolean;
  history: ReadonlyMap<string, number[]>;
  periodSeconds: number | undefined;
  reachable: boolean;
  gap: CoreGap | null;
  waiting: boolean;
  failure: ComponentProps<typeof QueryFailure>['query'] | undefined;
  latencyAvailable: boolean;
}) {
  const { t } = useTranslation(OVERVIEW_NS);
  const stacked = usePanelAsSheet();
  const leadingColumns = stacked ? OUTBOUND_LEADING_COLUMNS.Stacked : OUTBOUND_LEADING_COLUMNS.Wide;

  const showRows = reachable && gap === null && failure === undefined && !waiting;

  return (
    <OverviewSection title={t('outbounds.title')}>
      <Card ref={readingsRef} tabIndex={-1} className={cn(CARD_FLUSH, '@container')}>
        {showRows && rows.length > 0 ? (
          <div role='table' aria-label={t('outbounds.title')}>
            <div role='row' className={cn(OUTBOUND_ROW_GRID, TABLE_HEADER, stacked ? 'sr-only' : 'py-2.5 leading-5')}>
              {leadingColumns.map((column) => (
                <div key={column} role='columnheader'>
                  {t(`outbounds.${column}`)}
                </div>
              ))}
              <div role='columnheader'>{t('outbounds.latency')}</div>
              <div role='columnheader'>{t('outbounds.rate')}</div>
              <div role='columnheader' className='text-right'>
                {t('outbounds.connections')}
              </div>
            </div>
            {rows.map((row) => (
              <OverviewOutboundRow
                key={outboundRowKey(row)}
                history={history.get(outboundRowKey(row))}
                row={row}
                links={links}
                simpleAvailable={simpleAvailable}
                periodSeconds={periodSeconds}
                latencyAvailable={latencyAvailable}
                leadingColumns={leadingColumns}
              />
            ))}
          </div>
        ) : (
          <div className='px-4 py-3'>
            {!reachable && (
              <Empty className={EMPTY_INLINE}>
                <EmptyHeader>
                  <EmptyDescription>
                    <MissingReading reason={t('outbounds.offline')} />
                  </EmptyDescription>
                </EmptyHeader>
              </Empty>
            )}
            {reachable && gap === CORE_GAP.Stopped && (
              <p className='text-sm text-muted-foreground'>
                <MissingReading reason={t('outbounds.coreStopped')} />
              </p>
            )}
            {reachable && gap === CORE_GAP.Silent && <OverviewCoreGap gap={gap} />}
            {reachable && gap === null && failure !== undefined && (
              <QueryFailure messageKey='source.config' query={failure} />
            )}
            {reachable && gap === null && failure === undefined && waiting && <OverviewCoreGap gap={null} />}
            {showRows && rows.length === 0 && (
              <Empty className={EMPTY_INLINE}>
                <EmptyHeader>
                  <EmptyDescription>
                    <MissingReading reason={t('outbounds.empty')} />
                  </EmptyDescription>
                </EmptyHeader>
              </Empty>
            )}
          </div>
        )}
      </Card>
    </OverviewSection>
  );
}
