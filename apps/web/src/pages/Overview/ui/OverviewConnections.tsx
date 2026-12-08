import { useCallback, useMemo } from 'react';
import { useTranslation } from 'react-i18next';

import { deviceLabel, useDeviceIndex } from '@entities/Device';
import type { PageLink } from '@shared/lib/navigation';

import { OVERVIEW_NS } from '../i18n/Overview.namespace.generated';
import type { OverviewRuntime } from '../lib';
import type { OverviewLinks } from '../model/Overview.links';
import { toOverviewOpenConnections } from '../model/Overview.openConnections';
import type { OverviewFallback } from '../model/Overview.outbounds';
import { OverviewOpenDestinations } from './OverviewOpenDestinations';
import { OverviewOpenDevices } from './OverviewOpenDevices';
import { OverviewOpenNowCard } from './OverviewOpenNowCard';
import { OverviewSection } from './OverviewSection';

export function OverviewConnections({
  runtime,
  fallback,
  deviceLink,
}: {
  runtime: Pick<OverviewRuntime, 'connections' | 'connectionsGap'>;
  fallback: OverviewFallback | null | undefined;
  deviceLink: OverviewLinks['device'];
}) {
  const { t } = useTranslation(OVERVIEW_NS);
  const { connections, connectionsGap } = runtime;
  const devices = useDeviceIndex({ poll: true });
  const sourceLabel = useCallback((ip: string) => deviceLabel(ip, devices), [devices]);
  const knownDeviceLink = useCallback(
    (ip: string): PageLink | undefined => (devices.has(ip) ? deviceLink(ip) : undefined),
    [devices, deviceLink]
  );
  const summary = useMemo(
    () => (connections === null ? null : toOverviewOpenConnections(connections, fallback)),
    [connections, fallback]
  );
  const gap = summary === null ? connectionsGap : undefined;
  let destinationsEmpty = t('openNow.noConnections');
  if (connections !== null && connections.length > 0) {
    destinationsEmpty = fallback === undefined ? t('openNow.rulesUnavailable') : t('openNow.noDefaultConnections');
  }

  return (
    <OverviewSection
      title={t('openNow.title')}
      note={summary !== null && summary.devices.length > 0 ? t('openNow.computed') : undefined}
    >
      <div className='grid gap-4 lg:grid-cols-[minmax(0,3fr)_minmax(0,2fr)] min-[110rem]:grid-cols-1'>
        <OverviewOpenNowCard title={t('openNow.destinations')} gap={gap} empty={destinationsEmpty}>
          {summary !== null && summary.destinations.length > 0 ? (
            <OverviewOpenDestinations
              rows={summary.destinations}
              sourceLabel={sourceLabel}
              deviceLink={knownDeviceLink}
            />
          ) : null}
        </OverviewOpenNowCard>
        <OverviewOpenNowCard title={t('openNow.devices')} gap={gap} empty={t('openNow.noConnections')}>
          {summary !== null && summary.devices.length > 0 ? (
            <OverviewOpenDevices
              rows={summary.devices}
              more={summary.moreDevices}
              sourceLabel={sourceLabel}
              deviceLink={knownDeviceLink}
            />
          ) : null}
        </OverviewOpenNowCard>
      </div>
    </OverviewSection>
  );
}
