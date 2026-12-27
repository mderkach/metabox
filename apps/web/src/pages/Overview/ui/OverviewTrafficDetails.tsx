import type { ReactNode } from 'react';
import { useTranslation } from 'react-i18next';

import { cn } from '@shared/lib/utils';
import { CARD_FLUSH, Card, MissingReading } from '@shared/ui';
import { ConnectionSummaryVolume } from '@widgets/ConnectionSummary';
import { DaemonTraffic } from '@widgets/Daemon/DaemonTraffic';

import { OVERVIEW_NS } from '../i18n/Overview.namespace.generated';
import type { OverviewRuntime } from '../lib';
import type { OverviewLinks } from '../model/Overview.links';
import { toRate, toRateContext } from './Overview.trafficText';
import { OverviewActivity } from './OverviewActivity';
import { OverviewCoreGap } from './OverviewCoreGap';
import { OverviewTile } from './OverviewTile';

export function OverviewTrafficDetails({
  runtime,
  connectionsTo,
  shares,
}: {
  runtime: OverviewRuntime;
  connectionsTo: OverviewLinks['connections'];
  shares?: ReactNode;
}) {
  const { t } = useTranslation(OVERVIEW_NS);
  const live = runtime.reachable && runtime.live && runtime.coreGap === null;

  const missing = runtime.coreGap !== null || !runtime.reachable || (!live && !runtime.awaiting);

  return (
    <div className='grid items-stretch gap-4 xl:grid-cols-[minmax(0,2.4fr)_minmax(0,1fr)] 2xl:grid-cols-[minmax(0,2fr)_minmax(0,1fr)_minmax(0,1.25fr)]'>
      <Card className={cn(CARD_FLUSH, '@container h-full')}>
        <div className='flex h-full flex-col'>
          <ul
            aria-label={t('traffic.label')}
            className='grid min-w-0 shrink-0 content-stretch gap-px bg-border @3xs:grid-cols-2'
          >
            <OverviewTile
              label={t('traffic.down')}
              value={toRate(runtime.awaiting, runtime.now.down)}
              absent={missing}
              tone={runtime.coreGap === null ? 'text-series-down' : undefined}
              context={toRateContext(t, runtime.awaiting, runtime.coreGap, runtime.peakDown)}
            />
            <OverviewTile
              label={t('traffic.up')}
              value={toRate(runtime.awaiting, runtime.now.up)}
              absent={missing}
              tone={runtime.coreGap === null ? 'text-series-up' : undefined}
              context={toRateContext(t, runtime.awaiting, runtime.coreGap, runtime.peakUp)}
            />
          </ul>

          <div className='flex min-w-0 flex-1 flex-col justify-center border-t border-border px-4 py-4'>
            {!runtime.trafficChartAvailable ? (
              <p className='text-sm text-muted-foreground'>
                <MissingReading reason={t('traffic.noData')} />
              </p>
            ) : (
              <DaemonTraffic
                samples={runtime.traffic}
                sampledAt={runtime.trafficAt}
                peakDown={runtime.peakDown}
                peakUp={runtime.peakUp}
                className='h-44 flex-1 xl:min-h-56 2xl:min-h-44'
              />
            )}
          </div>
        </div>
      </Card>

      <div className='grid min-w-0 gap-4 sm:grid-cols-2 xl:grid-cols-1 2xl:contents'>
        <div className='*:h-full'>
          <OverviewActivity connectionsTo={connectionsTo} runtime={runtime} />
        </div>
        <Card className={cn(CARD_FLUSH, 'flex h-full flex-col divide-y divide-border')}>
          {shares}
          <ConnectionSummaryVolume
            embedded
            totals={runtime.totals}
            placeholder={
              runtime.connectionsGap !== null || runtime.connectionsAwaiting ? (
                <OverviewCoreGap gap={runtime.connectionsGap} />
              ) : undefined
            }
          />
        </Card>
      </div>
    </div>
  );
}
