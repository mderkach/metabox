import { Trans, useTranslation } from 'react-i18next';

import { formatAge } from '@shared/lib/format';
import { SECONDS_IN_MINUTE } from '@shared/lib/time';

import { OVERVIEW_NS } from '../i18n/Overview.namespace.generated';
import type { OverviewRuntime } from '../lib';
import type { OverviewLinks } from '../model/Overview.links';
import { OverviewSection } from './OverviewSection';
import { OverviewTrafficDetails } from './OverviewTrafficDetails';
import { OverviewTrafficHelp } from './OverviewTrafficHelp';
import { OverviewTrafficShares } from './OverviewTrafficShares';

export function OverviewTraffic({
  runtime,
  connectionsTo,
}: {
  runtime: OverviewRuntime;
  connectionsTo: OverviewLinks['connections'];
}) {
  const { t } = useTranslation(OVERVIEW_NS);
  const uplink = runtime.system?.uplink;
  const seconds = runtime.system?.share.seconds;
  const period =
    seconds !== undefined && seconds >= SECONDS_IN_MINUTE
      ? t('traffic.uplinkSince', { age: formatAge(seconds) })
      : t('traffic.collecting');

  return (
    <OverviewSection
      title={t('traffic.title')}
      note={
        runtime.system !== null && (
          <div className='flex flex-wrap items-baseline gap-x-2'>
            <span>{period}</span>
            {runtime.stopped && <span className='font-medium'>{t('traffic.history')}</span>}
            {uplink !== undefined && (
              <span className='inline-flex min-w-0 items-center gap-1'>
                <span className='min-w-0 wrap-anywhere'>
                  <Trans
                    t={t}
                    i18nKey='traffic.internetConnection'
                    values={{ name: uplink.name }}
                    components={{ iface: <bdi className='font-mono' /> }}
                  />
                </span>
                <OverviewTrafficHelp label={t('traffic.internetHelpLabel')}>
                  {t('traffic.internetHelp')}
                </OverviewTrafficHelp>
              </span>
            )}
          </div>
        )
      }
    >
      <OverviewTrafficDetails
        runtime={runtime}
        connectionsTo={connectionsTo}
        shares={<OverviewTrafficShares embedded system={runtime.system} stopped={runtime.stopped} />}
      />
    </OverviewSection>
  );
}
