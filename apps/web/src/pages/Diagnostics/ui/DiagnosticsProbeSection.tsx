import { Stethoscope } from 'lucide-react';
import { useTranslation } from 'react-i18next';

import {
  PROBE_ATTRIBUTION_VALUE,
  PROBE_STATUS_VALUE,
  useServiceProbeMutation,
  type ServiceDiagTarget,
} from '@entities/Diag';
import { formatDateTime } from '@shared/lib/format';
import { Button, QueryFailure, SkeletonRows } from '@shared/ui';

import { DIAGNOSTICS_NS } from '../i18n/Diagnostics.namespace.generated';
import { DiagnosticsProbeRow } from './DiagnosticsProbeRow';

function formatCheckedAt(raw: string | null): string | null {
  if (raw === null) return null;
  const timestamp = Date.parse(raw);
  return Number.isNaN(timestamp) ? raw : formatDateTime(new Date(timestamp));
}

export function DiagnosticsProbeSection({
  target,
  probeMutation,
}: {
  target: ServiceDiagTarget;
  probeMutation: ReturnType<typeof useServiceProbeMutation>;
}) {
  const { t } = useTranslation(DIAGNOSTICS_NS);
  const report = probeMutation.data;
  const checkedAt = formatCheckedAt(report?.checkedAt ?? null);
  const isDirectPending = probeMutation.isPending && probeMutation.variables.direct === true;
  const isRoutedPending = probeMutation.isPending && probeMutation.variables.direct !== true;
  const hasReflectorAttribution =
    report?.probes.some((item) => item.attribution === PROBE_ATTRIBUTION_VALUE.IpReflectorOnly) === true ||
    report?.directProbes.some((item) => item.attribution === PROBE_ATTRIBUTION_VALUE.IpReflectorOnly) === true;

  const observedCount = report?.probes.filter((item) => item.status === PROBE_STATUS_VALUE.Observed).length ?? 0;

  return (
    <div className='flex min-w-0 flex-col gap-3 border-t border-border p-4'>
      <div className='flex flex-wrap items-center gap-x-2.5 gap-y-2'>
        <Button
          size='sm'
          className='max-md:min-h-11 pointer-coarse:min-h-11'
          disabled={probeMutation.isPending}
          onClick={() => {
            probeMutation.mutate({ ...target, direct: false });
          }}
        >
          <Stethoscope data-icon='inline-start' />
          {isRoutedPending ? t('service.probes.run.pending') : t('service.probes.run.action')}
        </Button>
        <Button
          size='sm'
          variant='outline'
          className='max-md:min-h-11 pointer-coarse:min-h-11'
          disabled={probeMutation.isPending}
          onClick={() => {
            probeMutation.mutate({ ...target, direct: true });
          }}
        >
          {isDirectPending ? t('service.probes.run.directPending') : t('service.probes.run.directAction')}
        </Button>
        <p className='max-w-prose text-xs text-pretty text-muted-foreground'>{t('service.probes.run.hint')}</p>
      </div>

      {report === undefined && !probeMutation.isPending && !probeMutation.isError && (
        <p className='text-sm text-muted-foreground'>{t('service.probes.idle')}</p>
      )}

      {probeMutation.isPending && <SkeletonRows />}

      {probeMutation.isError && (
        <QueryFailure
          messageKey='source.diag'
          query={{
            error: probeMutation.error,
            isFetching: probeMutation.isPending,
            refetch: () => {
              probeMutation.mutate(probeMutation.variables);
            },
          }}
        />
      )}

      {report !== undefined && (
        <div className='flex flex-col gap-4'>
          <div className='flex flex-wrap items-baseline justify-between gap-2'>
            <div className='flex flex-wrap items-baseline gap-x-3 gap-y-1'>
              <h3 className='text-xs font-semibold tracking-[0.04em] text-muted-foreground uppercase'>
                {t('service.probes.heading')}
              </h3>
              <p role='status' className='text-xs text-muted-foreground'>
                {t('service.probes.summary', { observed: observedCount, total: report.probes.length })}
              </p>
            </div>
            {checkedAt !== null && <span className='text-xs text-muted-foreground'>{checkedAt}</span>}
          </div>

          <ul className='divide-y divide-border'>
            {report.probes.map((probe) => (
              <DiagnosticsProbeRow key={`${probe.scope}:${probe.protocol}`} probe={probe} />
            ))}
          </ul>

          {report.directProbes.length > 0 && (
            <div className='flex flex-col gap-2 border-t border-border pt-3'>
              <h4 className='text-xs font-semibold tracking-[0.04em] text-muted-foreground uppercase'>
                {t('service.probes.directHeading')}
              </h4>
              <ul className='divide-y divide-border'>
                {report.directProbes.map((probe) => (
                  <DiagnosticsProbeRow key={`${probe.scope}:${probe.protocol}`} probe={probe} />
                ))}
              </ul>
            </div>
          )}

          {hasReflectorAttribution && (
            <p className='text-xs text-pretty text-muted-foreground'>{t('service.probes.attributionNote')}</p>
          )}
        </div>
      )}
    </div>
  );
}
