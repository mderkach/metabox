import { Calculator } from 'lucide-react';
import { useTranslation } from 'react-i18next';

import { DELAY_TONE, LATENCY_LEVEL, toServerDelayLabel } from '@entities/Proxy';
import { ROUTE_NS } from '@entities/Route';
import { SHARED_NS } from '@shared/i18n';
import { cn } from '@shared/lib/utils';

import { OVERVIEW_NS } from '../i18n/Overview.namespace.generated';
import type { OutboundLatency, OverviewOutbound } from '../model/Overview.outbounds';
import { OUTBOUND_DETAIL, OUTBOUND_METRIC, OUTBOUND_VALUE } from './Overview.outboundStyles';
import { OverviewOutboundFailure } from './OverviewOutboundFailure';
import { OverviewOutboundLatencyMeter } from './OverviewOutboundLatencyMeter';

export function OverviewOutboundLatency({
  latency,
  health,
  applicable,
  available,
}: {
  latency: OutboundLatency | null;
  health: OverviewOutbound['health'];
  applicable: boolean;
  available: boolean;
}) {
  const { t } = useTranslation(OVERVIEW_NS);
  const delay = latency?.reading.meter.delay ?? null;
  const usual = latency?.reading.usual ?? null;
  const level = latency?.reading.level;
  const measured = available && delay !== null && level !== LATENCY_LEVEL.NoAnswer;
  const noAnswer = available && level === LATENCY_LEVEL.NoAnswer;
  const failed = available && health !== null && health.failed > 0;
  const aboveNorm = measured && level === LATENCY_LEVEL.AboveNorm;
  const aboveLimit = measured && level === LATENCY_LEVEL.AboveCeiling;
  const computed = t('origin.computed', { ns: ROUTE_NS });
  const failures = failed ? t('outbounds.groupFailures', { failed: health.failed, total: health.total }) : null;
  const missing =
    available && latency !== null
      ? t('delay.noMeasurement', { ns: SHARED_NS })
      : t(applicable ? 'outbounds.unavailable' : 'outbounds.notApplicable');

  if (
    failures !== null &&
    health !== null &&
    health.available > 0 &&
    health.available + health.failed === health.total
  ) {
    return (
      <div role='cell' className={cn(OUTBOUND_METRIC, 'min-h-25 lg:min-h-16 lg:content-center')}>
        <p className='text-muted-foreground lg:sr-only'>{t('outbounds.latency')}</p>
        <OverviewOutboundFailure failures={failures} latency={latency} />
      </div>
    );
  }

  return (
    <div role='cell' className={cn(OUTBOUND_METRIC, applicable && 'min-h-25 lg:min-h-16 lg:content-center')}>
      <p className='text-muted-foreground lg:sr-only'>{t('outbounds.latency')}</p>
      {failures !== null && <p className='text-xs leading-4 font-semibold text-signal-bad'>{failures}</p>}
      {(measured || noAnswer) && latency !== null && (
        <p
          className={cn(
            OUTBOUND_VALUE,
            measured && 'font-mono font-medium tabular-nums',
            failed && measured && 'text-xs',
            level !== LATENCY_LEVEL.WithinNorm && DELAY_TONE[latency.reading.meter.delayState]
          )}
        >
          {failed && measured && (
            <span className='me-1 font-sans text-xs font-normal text-muted-foreground'>
              {t('outbounds.activeReading')}
            </span>
          )}
          <span>{noAnswer ? t('outbounds.noAnswer') : toServerDelayLabel(t, latency.latency)}</span>
        </p>
      )}
      {!measured && !noAnswer && failures === null && (
        <p className={cn(OUTBOUND_VALUE, 'text-xs text-muted-foreground')}>
          <span aria-hidden>—</span>
          <span className='sr-only'>{missing}</span>
        </p>
      )}
      {measured && usual !== null && (
        <>
          {failures === null && (
            <div aria-hidden className='hidden lg:block'>
              <OverviewOutboundLatencyMeter delay={delay} usual={usual} warning={aboveNorm || aboveLimit} />
            </div>
          )}
          <p className={cn(OUTBOUND_DETAIL, 'flex flex-wrap items-baseline gap-x-1')}>
            <span>{t('outbounds.usually', { value: usual })}</span>
            {latency?.automatedNorm === true && (
              <span title={computed} className='inline-flex'>
                <Calculator aria-hidden className='size-3' />
                <span className='sr-only'>{computed}</span>
              </span>
            )}
          </p>
        </>
      )}
      {!failed && (aboveNorm || aboveLimit) && (
        <p className={cn(OUTBOUND_DETAIL, 'text-signal-warn')}>
          {t(aboveNorm ? 'outbounds.aboveNorm' : 'outbounds.aboveCeiling')}
        </p>
      )}
    </div>
  );
}
