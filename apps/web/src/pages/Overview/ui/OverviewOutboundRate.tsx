import { useRef } from 'react';
import { useTranslation } from 'react-i18next';

import { ROUTE_NS, ROUTE_ORIGIN } from '@entities/Route';
import { toAreaGeometry, toSparkCeiling } from '@shared/lib/chart';
import { formatRate } from '@shared/lib/format';
import { cn } from '@shared/lib/utils';
import { Button, Popover, PopoverContent, PopoverTrigger } from '@shared/ui';

import { OVERVIEW_NS } from '../i18n/Overview.namespace.generated';
import { OUTBOUND_KIND, toOutboundRateTotal, type OverviewOutbound } from '../model/Overview.outbounds';
import { OUTBOUND_METRIC } from './Overview.outboundStyles';

const WIDTH = 120;
const HEIGHT = 30;
const BASELINE_INSET = 1;

export function OverviewOutboundRate({
  row,
  history,
}: {
  row: Pick<OverviewOutbound, 'rate' | 'name' | 'kind' | 'final'>;
  history: number[] | undefined;
}) {
  const { t } = useTranslation(OVERVIEW_NS);
  const triggerRef = useRef<HTMLButtonElement>(null);
  const { rate, name, kind, final } = row;
  const label = t('outbounds.rateDetails', { name: final ? t('outbounds.final') : (name.label ?? name.tag) });
  const total = toOutboundRateTotal(rate);
  const peak = Math.max(0, ...(history ?? []));
  const chart =
    history === undefined ? null : toAreaGeometry(history, toSparkCeiling(peak), WIDTH, HEIGHT - BASELINE_INSET);
  const tone = kind === OUTBOUND_KIND.Direct ? 'text-route-direct' : 'text-route-proxy';
  const computed = rate?.kind === 'directional' || (rate?.kind === 'combined' && rate.origin === ROUTE_ORIGIN.Computed);
  const hasRate = rate !== null && rate.kind !== 'idle';

  return (
    <div role='cell' className={OUTBOUND_METRIC}>
      <p className='text-muted-foreground lg:sr-only'>{t('outbounds.rate')}</p>
      {hasRate ? (
        <Popover>
          <PopoverTrigger
            openOnHover
            ref={triggerRef}
            aria-label={`${label}, ${formatRate(total)}`}
            render={
              <Button
                type='button'
                variant='ghost'
                size='sm'
                className='h-auto min-h-6 w-full min-w-0 items-start justify-start px-0 py-0 text-start leading-5 whitespace-normal pointer-coarse:min-h-11'
              />
            }
          >
            {chart !== null && (
              <svg
                aria-hidden
                viewBox={`0 0 ${WIDTH} ${HEIGHT}`}
                preserveAspectRatio='none'
                className={cn('hidden size-full h-7.5 shrink-0 lg:block', tone)}
              >
                <polyline
                  points={chart.line}
                  fill='none'
                  strokeWidth={1.25}
                  strokeLinejoin='round'
                  vectorEffect='non-scaling-stroke'
                  className='stroke-current'
                />
              </svg>
            )}
            <span className={cn('min-w-0 font-mono wrap-anywhere tabular-nums', chart !== null && 'lg:sr-only')}>
              {formatRate(total)}
            </span>
          </PopoverTrigger>
          <PopoverContent
            align='start'
            finalFocus={(interaction) => (interaction === 'keyboard' ? triggerRef.current : false)}
            aria-label={label}
            className='max-h-(--available-height) max-w-[calc(100vw-2rem)] overflow-y-auto in-data-anchor-hidden:invisible motion-reduce:animate-none!'
          >
            <dl className='grid grid-cols-[minmax(0,1fr)_minmax(0,1fr)] gap-x-3 gap-y-1 text-xs wrap-anywhere'>
              {rate.kind === 'directional' ? (
                <>
                  <dt>{t('outbounds.download')}</dt>
                  <dd className='text-end font-mono tabular-nums'>{formatRate(rate.down)}</dd>
                  <dt>{t('outbounds.upload')}</dt>
                  <dd className='text-end font-mono tabular-nums'>{formatRate(rate.up)}</dd>
                </>
              ) : (
                <>
                  <dt>{t('outbounds.combinedRate')}</dt>
                  <dd className='text-end font-mono tabular-nums'>{formatRate(rate.rate)}</dd>
                </>
              )}
            </dl>
            {computed && <p className='text-xs text-muted-foreground'>{t('origin.computed', { ns: ROUTE_NS })}</p>}
          </PopoverContent>
        </Popover>
      ) : (
        <p className='min-h-6 leading-5 text-muted-foreground pointer-coarse:min-h-11'>
          <span aria-hidden>—</span>
          <span className='sr-only'>{t(rate === null ? 'outbounds.unavailable' : 'outbounds.noTraffic')}</span>
        </p>
      )}
    </div>
  );
}
