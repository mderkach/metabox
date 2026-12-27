import { useTranslation } from 'react-i18next';

import type { SystemStat } from '@entities/Daemon';
import { ROUTE_ORIGIN, RouteOriginBadge } from '@entities/Route';
import { formatBytes } from '@shared/lib/format';
import { Card, SkeletonRows } from '@shared/ui';

import { OVERVIEW_NS } from '../i18n/Overview.namespace.generated';
import { toTrafficShares } from '../model/Overview.traffic';
import { OverviewBlockedConnections } from './OverviewBlockedConnections';
import { OverviewTrafficHelp } from './OverviewTrafficHelp';

export function OverviewTrafficShares({
  system,
  stopped,
  embedded = false,
}: {
  system: SystemStat | null;
  stopped: boolean;
  embedded?: boolean;
}) {
  const { t } = useTranslation(OVERVIEW_NS);

  if (system === null) {
    if (embedded) {
      return (
        <div className='flex flex-col gap-3 px-4 py-3'>
          <p className='text-sm text-muted-foreground'>{t('traffic.waiting')}</p>
          <SkeletonRows rows={2} className='p-0' />
        </div>
      );
    }

    return (
      <Card className='gap-3 px-4 py-3'>
        <p className='text-sm text-muted-foreground'>{t('traffic.waiting')}</p>
        <SkeletonRows rows={2} className='p-0' />
      </Card>
    );
  }

  const { proxy, direct, bypass, total, proxyRatio, proxyPercent, directPercent } = toTrafficShares(system.share);

  const content = (
    <>
      {stopped && <p className='text-sm'>{t('traffic.resumeAfterStart')}</p>}
      <div className='flex flex-wrap items-baseline justify-between gap-x-3 gap-y-1'>
        <h3 className='text-sm leading-5 font-semibold'>{t('traffic.shares')}</h3>
        <p className='font-mono text-xs text-muted-foreground tabular-nums'>
          {t('traffic.total', { volume: formatBytes(total) })}
        </p>
      </div>
      <div aria-hidden className='flex h-2 gap-0.5 overflow-hidden rounded-full bg-meter-track'>
        {total > 0 && (
          <>
            <span className='bg-route-proxy forced-colors:bg-[Highlight]' style={{ flexGrow: proxyRatio }} />
            <span className='bg-route-direct forced-colors:bg-[CanvasText]' style={{ flexGrow: 1 - proxyRatio }} />
          </>
        )}
      </div>
      <dl className='flex flex-col gap-1.5'>
        <div className='grid grid-cols-[minmax(0,1fr)_auto] items-baseline gap-x-3'>
          <dt className='flex min-w-0 items-center gap-1.5 text-xs'>
            <span aria-hidden className='size-2 shrink-0 rounded-full bg-route-proxy forced-colors:bg-[Highlight]' />
            <span className='min-w-0 truncate'>{t('traffic.proxy')}</span>
          </dt>
          <dd className='flex items-baseline gap-x-1 font-mono text-xs whitespace-nowrap text-muted-foreground tabular-nums'>
            <data value={proxy}>{formatBytes(proxy)}</data>
            <span aria-hidden='true'>·</span>
            <span>{t('traffic.percent', { percent: proxyPercent })}</span>
          </dd>
        </div>
        <div className='grid grid-cols-[minmax(0,1fr)_auto] items-baseline gap-x-3'>
          <dt className='flex min-w-0 flex-wrap items-center gap-x-1 text-xs'>
            <span className='inline-flex items-center gap-1.5'>
              <span
                aria-hidden
                className='size-2 shrink-0 rounded-full bg-route-direct forced-colors:bg-[CanvasText]'
              />
              {t('traffic.direct')}
            </span>
            <OverviewTrafficHelp
              label={t('traffic.directLabel')}
              mark={<RouteOriginBadge origin={ROUTE_ORIGIN.Computed} />}
            >
              {t('traffic.directHelp', { volume: formatBytes(bypass) })}
            </OverviewTrafficHelp>
          </dt>
          <dd className='flex items-baseline gap-x-1 font-mono text-xs whitespace-nowrap text-muted-foreground tabular-nums'>
            <data value={direct}>{formatBytes(direct)}</data>
            <span aria-hidden='true'>·</span>
            <span>{t('traffic.percent', { percent: directPercent })}</span>
          </dd>
        </div>
      </dl>
      <div className='border-t border-border pt-2'>
        <OverviewBlockedConnections blocked={system.blocked} />
      </div>
    </>
  );

  if (embedded) {
    return (
      <div role='group' aria-label={t('traffic.shares')} className='@container flex flex-col gap-3 px-4 py-3'>
        {content}
      </div>
    );
  }

  return (
    <Card role='group' aria-label={t('traffic.shares')} className='@container h-full gap-3 px-4 py-3'>
      {content}
    </Card>
  );
}
