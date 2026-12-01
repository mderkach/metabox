import { useTranslation } from 'react-i18next';

import type { ServiceObservation } from '@entities/Diag';
import { formatDateTime } from '@shared/lib/format';

import { DIAGNOSTICS_NS } from '../i18n/Diagnostics.namespace.generated';

function formatObservedTime(raw: string): string {
  const timestamp = Date.parse(raw);
  return Number.isNaN(timestamp) ? raw : formatDateTime(new Date(timestamp));
}

export function DiagnosticsObservationRow({ observation }: { observation: ServiceObservation }) {
  const { t } = useTranslation(DIAGNOSTICS_NS);
  const device =
    observation.deviceName !== null ? `${observation.deviceName} (${observation.sourceIp})` : observation.sourceIp;
  const pathText =
    observation.observedOutbound ?? (observation.chain.length > 0 ? observation.chain.join(' → ') : null);

  return (
    <li className='flex flex-col gap-1 py-2 text-xs wrap-anywhere first:pt-0 last:pb-0'>
      <div className='flex flex-wrap items-baseline justify-between gap-x-3 gap-y-1'>
        <span className='font-medium text-foreground'>
          {device || t('service.observations.unknownDevice')} · <span className='font-mono'>{observation.host}</span> (
          {observation.network})
        </span>
        <time dateTime={observation.startedAt} className='text-muted-foreground tabular-nums'>
          {formatObservedTime(observation.startedAt)}
        </time>
      </div>
      <div className='flex flex-wrap gap-x-4 gap-y-1 text-muted-foreground'>
        <span>
          {t('service.observations.rule')}: <code className='font-mono text-foreground'>{observation.rule}</code>
        </span>
        <span>
          {t('service.observations.observedOutbound')}:{' '}
          <code className='font-mono text-foreground'>{pathText ?? t('service.observations.unavailableValue')}</code>
        </span>
      </div>
    </li>
  );
}
