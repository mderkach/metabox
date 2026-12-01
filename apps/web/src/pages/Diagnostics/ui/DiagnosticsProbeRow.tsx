import { Check, CircleHelp, X } from 'lucide-react';
import { useTranslation } from 'react-i18next';

import {
  isProbeMethod,
  isProbeProtocol,
  isProbeReason,
  isProbeScope,
  PROBE_STATUS_VALUE,
  type ProbeStatus,
  type ServiceProbeResult,
} from '@entities/Diag';
import { cn } from '@shared/lib/utils';

import { DIAGNOSTICS_NS } from '../i18n/Diagnostics.namespace.generated';

const PROBE_TONE = {
  observed: 'text-signal-ok',
  unknown: 'text-signal-warn',
  unavailable: 'text-signal-bad',
} as const satisfies Record<ProbeStatus, string>;

function ProbeStatusIcon({ status }: { status: ProbeStatus }) {
  switch (status) {
    case PROBE_STATUS_VALUE.Observed:
      return <Check aria-hidden='true' className='size-4 shrink-0' />;
    case PROBE_STATUS_VALUE.Unknown:
      return <CircleHelp aria-hidden='true' className='size-4 shrink-0' />;
    case PROBE_STATUS_VALUE.Unavailable:
      return <X aria-hidden='true' className='size-4 shrink-0' />;
  }
}

export function DiagnosticsProbeRow({ probe }: { probe: ServiceProbeResult }) {
  const { t } = useTranslation(DIAGNOSTICS_NS);
  const protocolLabel = isProbeProtocol(probe.protocol)
    ? t(`service.probes.protocol.${probe.protocol}`)
    : probe.protocol;
  const scopeLabel = isProbeScope(probe.scope) ? t(`service.probes.scope.${probe.scope}`) : probe.scope;
  const methodLabel = isProbeMethod(probe.method) ? t(`service.probes.method.${probe.method}`) : probe.method;
  const sourceLabel = probe.source === 'router' ? t('service.probes.sourceRouter') : probe.source;
  let reasonText: string | null = null;
  if (probe.reason !== null) {
    reasonText = isProbeReason(probe.reason) ? t(`service.probes.reason.${probe.reason}`) : probe.reason;
  }

  return (
    <li className='flex flex-col gap-1.5 py-2.5 text-sm wrap-anywhere first:pt-0 last:pb-0'>
      <div className='flex flex-wrap items-baseline justify-between gap-x-3 gap-y-1'>
        <div className='flex flex-wrap items-baseline gap-x-2 gap-y-1'>
          <span className='font-medium'>{protocolLabel}</span>
          <span className='text-xs text-muted-foreground'>{scopeLabel}</span>
        </div>
        <span className={cn('inline-flex items-center gap-1.5 text-xs font-medium', PROBE_TONE[probe.status])}>
          <ProbeStatusIcon status={probe.status} />
          {t(`service.probes.status.${probe.status}`)}
          {probe.delayMs !== null && (
            <span className='font-mono text-muted-foreground tabular-nums'>{t('delay', { value: probe.delayMs })}</span>
          )}
        </span>
      </div>

      {probe.observed !== null && (
        <p className='text-xs text-muted-foreground'>
          {t('service.probes.meta.observed')}:{' '}
          <code className='font-mono font-medium text-foreground'>{probe.observed}</code>
        </p>
      )}

      {probe.status !== PROBE_STATUS_VALUE.Observed && (
        <div className='flex flex-col gap-0.5 text-xs'>
          <p className='text-foreground'>{reasonText ?? t('service.probes.reason.generic')}</p>
          {probe.detail !== null && <p className='font-mono text-muted-foreground'>{probe.detail}</p>}
        </div>
      )}

      <div className='flex flex-wrap gap-x-3 gap-y-0.5 text-xs text-muted-foreground'>
        <span>
          {t('service.probes.meta.source')}: {sourceLabel}
        </span>
        <span>
          {t('service.probes.meta.method')}: {methodLabel}
        </span>
        {probe.path !== null && (
          <span>
            {t('service.probes.meta.path')}: <code className='font-mono'>{probe.path}</code>
          </span>
        )}
        {probe.target !== null && (
          <span>
            {t('service.probes.meta.target')}: <code className='font-mono'>{probe.target}</code>
          </span>
        )}
      </div>
    </li>
  );
}
