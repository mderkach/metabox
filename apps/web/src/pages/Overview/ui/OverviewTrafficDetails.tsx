import { useTranslation } from 'react-i18next';

import { formatRate } from '@shared/lib/format';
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
import { OverviewSection } from './OverviewSection';
import { OverviewTile } from './OverviewTile';

export function OverviewTrafficDetails({
  runtime,
  connectionsTo,
}: {
  runtime: OverviewRuntime;
  connectionsTo: OverviewLinks['connections'];
}) {
  const { t } = useTranslation(OVERVIEW_NS);
  const uplink = runtime.system?.uplink;
  const live = runtime.reachable && runtime.live && runtime.coreGap === null;

  const missing = runtime.coreGap !== null || !runtime.reachable || (!live && !runtime.awaiting);

  return (
    <OverviewSection title={t('traffic.details')}>
      {uplink !== undefined && (
        <p className='text-sm wrap-anywhere text-muted-foreground'>
          {t('traffic.note', {
            link: uplink.name,
            down: formatRate(runtime.uplink.rx),
            up: formatRate(runtime.uplink.tx),
          })}
        </p>
      )}
      <div className='grid items-start gap-4 xl:grid-cols-[minmax(0,2.6fr)_minmax(0,1fr)]'>
        <Card className={cn(CARD_FLUSH, '@container')}>
          <div className='flex flex-col xl:flex-row'>
            <ul aria-label={t('traffic.label')} className='grid min-w-0 grow gap-px bg-border @3xs:grid-cols-2'>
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

            <div className='min-w-0 border-t border-border px-4 py-4 xl:w-1/2 xl:border-t-0 xl:border-l'>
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
                />
              )}
            </div>
          </div>
        </Card>

        <div className='grid min-w-0 gap-4 sm:grid-cols-2 xl:grid-cols-1'>
          <OverviewActivity connectionsTo={connectionsTo} runtime={runtime} />
          <ConnectionSummaryVolume
            totals={runtime.totals}
            placeholder={
              runtime.connectionsGap !== null || runtime.connectionsAwaiting ? (
                <OverviewCoreGap gap={runtime.connectionsGap} />
              ) : undefined
            }
          />
        </div>
      </div>
    </OverviewSection>
  );
}
