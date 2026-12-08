import { useTranslation } from 'react-i18next';

import { SHARED_NS } from '@shared/i18n';
import { useNarrowScreen } from '@shared/lib/media';
import { CARD_FLUSH, CARD_TITLE, Card } from '@shared/ui';

import { OVERVIEW_NS } from '../i18n/Overview.namespace.generated';
import type { OverviewRuntime } from '../lib';
import { useOverviewReadings } from '../model/Overview.readings';
import { OverviewReadingRow } from './OverviewReadingRow';
import { OverviewReadingsHistory } from './OverviewReadingsHistory';
import { OverviewSection } from './OverviewSection';

export function OverviewReadings({ runtime }: { runtime: OverviewRuntime }) {
  const { t } = useTranslation(OVERVIEW_NS);
  const narrow = useNarrowScreen();
  const { router, core, daemon, note } = useOverviewReadings(runtime);
  const uptimeLabel = t('stat.uptime', { ns: SHARED_NS });

  return (
    <OverviewSection title={t('readings.title')} collapsible={narrow} note={note}>
      <Card className={CARD_FLUSH}>
        <div className='@container'>
          <div className='grid divide-y divide-border @4xl:grid-cols-[1.2fr_1fr_1fr] @4xl:divide-x @4xl:divide-y-0'>
            {router !== undefined && (
              <div className='min-w-0 px-4 py-3'>
                <h3 className={CARD_TITLE}>{t('device.title')}</h3>
                <dl className='mt-1'>
                  <OverviewReadingRow label={t('device.load')} value={router.load} />
                  <OverviewReadingRow label={t('device.memory')} value={router.memory} />
                  <OverviewReadingRow label={t('device.temperature')} value={router.temperature} />
                  <OverviewReadingRow label={uptimeLabel} value={router.uptime} />
                  <OverviewReadingRow
                    label={t('readings.uplink')}
                    value={router.uplink?.name}
                    description={router.uplink?.rates}
                  />
                </dl>
              </div>
            )}
            <div className='min-w-0 px-4 py-3'>
              <h3 className={CARD_TITLE}>{t('readings.core')}</h3>
              <dl className='mt-1'>
                <OverviewReadingRow label={t('readings.coreType')} value={core.type} />
                <OverviewReadingRow label={t('readings.version')} value={core.version} />
                <OverviewReadingRow label={t('readings.residentMemory')} value={core.rss} />
                <OverviewReadingRow label={uptimeLabel} value={core.uptime} />
                <OverviewReadingRow
                  label={t('readings.interception')}
                  value={core.interception}
                  description={core.observation}
                  mono={false}
                />
              </dl>
            </div>
            <div className='min-w-0 px-4 py-3'>
              <h3 className={CARD_TITLE}>{t('process.panel')}</h3>
              <dl className='mt-1'>
                <OverviewReadingRow label={t('readings.version')} value={daemon.version} />
                <OverviewReadingRow label={t('readings.residentMemory')} value={daemon.rss} />
              </dl>
            </div>
          </div>
        </div>
        {(core.pid !== undefined || daemon.goroutines !== undefined) && (
          <details data-slot='panel-disclosure' className='min-w-0 border-t border-border px-4 py-2'>
            <summary className='w-fit cursor-pointer rounded-sm py-1 text-sm text-muted-foreground focus-visible:ring-3 focus-visible:ring-ring/50 focus-visible:outline-none pointer-coarse:min-h-11'>
              {t('readings.technicalDetails')}
            </summary>
            <dl className='py-2'>
              <OverviewReadingRow label={t('readings.pid')} value={core.pid} />
              <OverviewReadingRow label={t('readings.goroutines')} value={daemon.goroutines} />
            </dl>
          </details>
        )}
        <OverviewReadingsHistory coreHeap={core.heap} cores={runtime.system?.load.cores} />
      </Card>
    </OverviewSection>
  );
}
