import { RefreshCw } from 'lucide-react';
import { useTranslation } from 'react-i18next';

import { SERVICE_OBS_STATUS, type ServiceObservations } from '@entities/Diag';
import { formatDateTime } from '@shared/lib/format';
import { Button } from '@shared/ui';

import { DIAGNOSTICS_NS } from '../i18n/Diagnostics.namespace.generated';
import { DiagnosticsObservationRow } from './DiagnosticsObservationRow';

function formatTimeLabel(raw: string | null): string | null {
  if (raw === null) return null;
  const timestamp = Date.parse(raw);
  return Number.isNaN(timestamp) ? raw : formatDateTime(new Date(timestamp));
}

function observationStatusKey(status: ServiceObservations['status']) {
  switch (status) {
    case SERVICE_OBS_STATUS.Matched:
      return 'service.observations.status.matched' as const;
    case SERVICE_OBS_STATUS.None:
      return 'service.observations.status.none' as const;
    case SERVICE_OBS_STATUS.Ambiguous:
      return 'service.observations.status.ambiguous' as const;
    case SERVICE_OBS_STATUS.NotCounted:
      return 'service.observations.status.not_counted' as const;
    case SERVICE_OBS_STATUS.RuntimeUnavailable:
      return 'service.observations.status.runtime_unavailable' as const;
    case SERVICE_OBS_STATUS.RevisionUnverified:
      return 'service.observations.status.revision_unverified' as const;
  }
}

export function DiagnosticsObservationsPanel({
  observations,
  refreshing = false,
  onRefresh,
}: {
  observations: ServiceObservations | null;
  refreshing?: boolean;
  onRefresh?: () => void;
}) {
  const { t } = useTranslation(DIAGNOSTICS_NS);
  const observedAt = formatTimeLabel(observations?.observedAt ?? null);
  const hasMatches = observations?.status === SERVICE_OBS_STATUS.Matched && observations.matches.length > 0;

  return (
    <div className='flex min-w-0 flex-col gap-2 p-4'>
      <div className='flex flex-wrap items-center justify-between gap-2'>
        <h3 className='text-xs font-semibold tracking-[0.04em] text-muted-foreground uppercase'>
          {t('service.observations.heading')}
        </h3>
        <div className='flex items-center gap-1.5'>
          {observedAt !== null && <span className='text-xs text-muted-foreground'>{observedAt}</span>}
          {onRefresh !== undefined && (
            <Button
              type='button'
              variant='ghost'
              size='icon-xs'
              className='max-md:min-h-11 max-md:min-w-11 pointer-coarse:min-h-11 pointer-coarse:min-w-11'
              disabled={refreshing}
              aria-label={t('service.observations.refresh')}
              onClick={onRefresh}
            >
              <RefreshCw
                aria-hidden='true'
                className={refreshing ? 'animate-spin motion-reduce:animate-none' : undefined}
              />
            </Button>
          )}
        </div>
      </div>

      {observations === null && (
        <p className='text-sm text-muted-foreground'>{t('service.observations.status.none')}</p>
      )}

      {observations !== null && hasMatches && (
        <ul className='divide-y divide-border'>
          {observations.matches.map((item) => (
            <DiagnosticsObservationRow key={item.connectionId} observation={item} />
          ))}
        </ul>
      )}

      {observations !== null && !hasMatches && (
        <div className='flex flex-col gap-1 text-sm'>
          <p className='text-muted-foreground'>{t(observationStatusKey(observations.status))}</p>
          {observations.detail !== null && (
            <p className='font-mono text-xs wrap-anywhere text-muted-foreground'>{observations.detail}</p>
          )}
        </div>
      )}
    </div>
  );
}
