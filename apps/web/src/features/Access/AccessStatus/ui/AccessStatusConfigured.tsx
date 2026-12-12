import { RotateCw, TriangleAlert } from 'lucide-react';
import { Trans, useTranslation } from 'react-i18next';

import type { PanelAccessConfigured, PanelDriftField } from '@entities/Access';
import { cn } from '@shared/lib/utils';
import { Button } from '@shared/ui';

import { ACCESS_STATUS_NS } from '../i18n/AccessStatus.namespace.generated';
import { AccessStatusRow } from './AccessStatusRow';

export function AccessStatusConfigured({
  configured,
  drift,
  isFetching,
  onRetry,
}: {
  configured: PanelAccessConfigured;
  drift: PanelDriftField[];
  isFetching: boolean;
  onRetry: () => void;
}) {
  const { t } = useTranslation(ACCESS_STATUS_NS);

  const showRows = configured.status === 'available' || configured.status === 'invalid';
  const driftLabels = drift.map((field) => t(`configured.driftField.${field}`));

  let listenerSummary:
    | { key: 'configured.addressValue'; values: { address: string; port: number } }
    | { key: 'configured.addressOnlyValue'; values: { address: string } }
    | { key: 'configured.interfacesValue'; values: { interfaces: string; port: number } }
    | { key: 'configured.interfacesOnlyValue'; values: { interfaces: string } }
    | null = null;
  if (configured.listenMode === 'address' && configured.listenAddress !== undefined) {
    listenerSummary =
      configured.listenPort !== undefined
        ? { key: 'configured.addressValue', values: { address: configured.listenAddress, port: configured.listenPort } }
        : { key: 'configured.addressOnlyValue', values: { address: configured.listenAddress } };
  } else if (configured.listenMode === 'interfaces' && configured.listenInterfaces.length > 0) {
    const interfaces = configured.listenInterfaces.join(', ');
    listenerSummary =
      configured.listenPort !== undefined
        ? { key: 'configured.interfacesValue', values: { interfaces, port: configured.listenPort } }
        : { key: 'configured.interfacesOnlyValue', values: { interfaces } };
  }

  let httpsSummaryKey: 'configured.httpsOff' | 'configured.httpsCustom' | 'configured.httpsDaemonCa' | null = null;
  if (configured.httpsEnabled !== undefined) {
    if (!configured.httpsEnabled) {
      httpsSummaryKey = 'configured.httpsOff';
    } else if (configured.tlsSource === 'custom') {
      httpsSummaryKey = 'configured.httpsCustom';
    } else {
      httpsSummaryKey = 'configured.httpsDaemonCa';
    }
  }

  return (
    <section aria-labelledby='access-status-configured-heading' className='space-y-2.5'>
      <h4 id='access-status-configured-heading' className='text-xs font-semibold text-muted-foreground'>
        {t('configured.heading')}
      </h4>

      {drift.length > 0 && (
        <div
          role='status'
          className='flex items-start gap-2 rounded-lg border border-signal-warn/40 bg-signal-warn/10 p-3 text-xs text-pretty text-signal-warn'
        >
          <TriangleAlert className='mt-0.5 size-3.5 shrink-0' aria-hidden='true' />
          <span className='wrap-anywhere'>{t('configured.driftBanner', { fields: driftLabels.join(', ') })}</span>
        </div>
      )}

      {configured.status === 'invalid' && configured.invalidFields.length > 0 && (
        <div
          role='status'
          className='flex items-start gap-2 rounded-lg border border-signal-warn/40 bg-signal-warn/10 p-3 text-xs text-pretty text-signal-warn'
        >
          <TriangleAlert className='mt-0.5 size-3.5 shrink-0' aria-hidden='true' />
          <span className='wrap-anywhere'>
            {t('configured.invalidWarning', { fields: configured.invalidFields.join(', ') })}
          </span>
        </div>
      )}

      {showRows && (
        <dl className='m-0'>
          {listenerSummary !== null && (
            <AccessStatusRow label={t('configured.listeners')}>
              <span className='text-pretty'>
                <Trans
                  t={t}
                  i18nKey={listenerSummary.key}
                  values={listenerSummary.values}
                  components={{ code: <code className='font-mono text-xs' /> }}
                />
              </span>
            </AccessStatusRow>
          )}
          {httpsSummaryKey !== null && (
            <AccessStatusRow label={t('configured.https')}>
              <span className='text-pretty'>{t(httpsSummaryKey)}</span>
            </AccessStatusRow>
          )}
        </dl>
      )}

      {configured.status === 'unavailable' && (
        <p className='border-t border-border pt-2.5 text-xs text-pretty wrap-anywhere text-muted-foreground'>
          {t('configured.unavailable')}
        </p>
      )}

      {configured.status === 'read_failed' && (
        <div className='space-y-2.5 border-t border-border pt-2.5'>
          <div
            role='status'
            className='flex items-start gap-2 rounded-lg border border-signal-warn/40 bg-signal-warn/10 p-3 text-xs text-pretty text-signal-warn'
          >
            <TriangleAlert className='mt-0.5 size-3.5 shrink-0' aria-hidden='true' />
            <span>{t('configured.readFailed')}</span>
          </div>
          <Button
            variant='outline'
            size='sm'
            className='pointer-coarse:min-h-11'
            disabled={isFetching}
            onClick={onRetry}
          >
            <RotateCw data-icon='inline-start' className={cn(isFetching && 'animate-spin')} />
            {isFetching ? t('configured.retrying') : t('configured.retry')}
          </Button>
        </div>
      )}

      <p className='border-t border-border pt-2.5 text-xs text-pretty wrap-anywhere text-muted-foreground'>
        {configured.status === 'unavailable' ? t('configured.editNoteFlags') : t('configured.editNoteOpenwrt')}
      </p>
    </section>
  );
}
