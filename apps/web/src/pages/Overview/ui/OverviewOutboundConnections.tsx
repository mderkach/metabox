import { Calculator } from 'lucide-react';
import { useTranslation } from 'react-i18next';

import { ROUTE_NS, ROUTE_ORIGIN } from '@entities/Route';
import { formatAge, formatBytes } from '@shared/lib/format';
import { cn } from '@shared/lib/utils';

import { OVERVIEW_NS } from '../i18n/Overview.namespace.generated';
import type { OverviewOutbound } from '../model/Overview.outbounds';
import { OUTBOUND_DETAIL, OUTBOUND_METRIC, OUTBOUND_VALUE } from './Overview.outboundStyles';

export function OverviewOutboundConnections({
  connections,
  traffic,
  periodSeconds,
}: Pick<OverviewOutbound, 'connections' | 'traffic'> & { periodSeconds: number | undefined }) {
  const { t } = useTranslation(OVERVIEW_NS);
  const hasVolume = traffic !== null && traffic.bytes > 0;
  const countMissing = connections === null;
  const noOpenConnections = connections === 0 && hasVolume;
  const computed = t('origin.computed', { ns: ROUTE_NS });

  return (
    <div role='cell' className={cn(OUTBOUND_METRIC, 'min-h-25 lg:min-h-20 lg:content-center lg:text-right')}>
      <p className='text-muted-foreground lg:sr-only'>{t('outbounds.connections')}</p>
      <p className={cn(OUTBOUND_VALUE, 'font-medium')}>
        {countMissing || noOpenConnections ? (
          <>
            <span aria-hidden className='text-muted-foreground'>
              —
            </span>
            {countMissing && <span className='sr-only'>{t('outbounds.unavailable')}</span>}
          </>
        ) : (
          <data className='font-mono tabular-nums' value={connections}>
            {connections}
          </data>
        )}
      </p>
      {noOpenConnections && <p className={OUTBOUND_DETAIL}>{t('outbounds.noOpenConnections')}</p>}
      {hasVolume ? (
        <>
          <p className={OUTBOUND_DETAIL}>
            <span className='sr-only'>{t('outbounds.volume')}</span>
            <data className='font-mono tabular-nums' value={traffic.bytes}>
              {formatBytes(traffic.bytes)}
            </data>
          </p>
          <p className={cn(OUTBOUND_DETAIL, 'flex flex-wrap items-baseline gap-x-1 lg:justify-end')}>
            {periodSeconds !== undefined && <span>{t('outbounds.period', { age: formatAge(periodSeconds) })}</span>}
            {traffic.origin === ROUTE_ORIGIN.Computed && (
              <span className='inline-flex self-center' title={computed}>
                <Calculator aria-hidden className='size-3' />
                <span className='sr-only'>{computed}</span>
              </span>
            )}
          </p>
        </>
      ) : (
        !countMissing && (
          <p className={OUTBOUND_DETAIL}>
            <span aria-hidden>—</span>
            <span className='sr-only'>
              {t(traffic === null ? 'outbounds.volumeUnavailable' : 'outbounds.noPeriodTraffic')}
            </span>
          </p>
        )
      )}
    </div>
  );
}
