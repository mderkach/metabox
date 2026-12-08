import { useTranslation } from 'react-i18next';

import { SCHEMA_VERSION, useConfigPath, useTrafficHistory } from '@entities/Daemon';
import { formatBytes } from '@shared/lib/format';

import { OVERVIEW_NS } from '../i18n/Overview.namespace.generated';
import { formatCelsius, formatLoad, toTemperatureTone } from '../lib/Overview.temperature';
import { OverviewReadingRow } from './OverviewReadingRow';
import { OverviewTrend } from './OverviewTrend';

/** The daemon does not report throttling thresholds. The 100 °C scale shows headroom, not just variation. */
const TEMPERATURE_CAPACITY = 100;
const MIN_TREND_POINTS = 2;

export function OverviewReadingsHistory({ coreHeap, cores }: { coreHeap?: string; cores?: number }) {
  const { t } = useTranslation(OVERVIEW_NS);
  const history = useTrafficHistory();
  const configPath = useConfigPath();
  const points = history.data?.device ?? [];
  const stepSeconds = history.data?.deviceStepSeconds ?? 0;
  const latestCelsius = points.at(-1)?.celsius ?? 0;

  return (
    <>
      {points.length >= MIN_TREND_POINTS && (
        <div className='grid gap-x-6 gap-y-4 border-t border-border px-4 py-3 md:grid-cols-2 xl:grid-cols-3 2xl:grid-cols-5'>
          <OverviewTrend
            samples={points.map((point) => point.load)}
            stepSeconds={stepSeconds}
            capacity={cores}
            format={formatLoad}
            label={t('device.loadHistory')}
            title={t('readings.historyLoad')}
          />
          <OverviewTrend
            samples={points.map((point) => point.memory)}
            stepSeconds={stepSeconds}
            format={formatBytes}
            label={t('device.memoryHistory')}
            title={t('readings.historyRouterMemory')}
          />
          {points.some((point) => point.celsius !== 0) && (
            <OverviewTrend
              samples={points.map((point) => point.celsius)}
              stepSeconds={stepSeconds}
              capacity={TEMPERATURE_CAPACITY}
              format={formatCelsius}
              label={t('device.temperatureHistory')}
              title={t('readings.historyTemperature')}
              tone={toTemperatureTone(latestCelsius)}
            />
          )}
          <OverviewTrend
            samples={points.map((point) => point.singbox)}
            stepSeconds={stepSeconds}
            format={formatBytes}
            label={t('process.singboxHistory')}
            title={t('readings.historyCoreMemory')}
          />
          <OverviewTrend
            samples={points.map((point) => point.daemon)}
            stepSeconds={stepSeconds}
            format={formatBytes}
            label={t('process.daemonHistory')}
            title={t('readings.historyDaemonMemory')}
          />
        </div>
      )}
      <details data-slot='panel-disclosure' className='min-w-0 border-t border-border px-4 py-2'>
        <summary className='w-fit cursor-pointer rounded-sm py-1 text-sm text-muted-foreground focus-visible:ring-3 focus-visible:ring-ring/50 focus-visible:outline-none pointer-coarse:min-h-11'>
          {t('readings.history')}
        </summary>
        <dl className='py-2'>
          <OverviewReadingRow label={t('process.schema')} value={SCHEMA_VERSION} />
          <OverviewReadingRow label={t('process.config')} value={configPath} />
          <OverviewReadingRow label={t('process.goMemory')} value={coreHeap} />
        </dl>
      </details>
    </>
  );
}
