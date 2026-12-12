import { Download, TriangleAlert } from 'lucide-react';
import { Trans, useTranslation } from 'react-i18next';

import type { PanelAccessObserved } from '@entities/Access';
import { cn } from '@shared/lib/utils';

import { ACCESS_STATUS_NS } from '../i18n/AccessStatus.namespace.generated';
import { formatExpiry } from '../lib/AccessStatus.format';
import { AccessStatusRow } from './AccessStatusRow';

export function AccessStatusObserved({ observed }: { observed: PanelAccessObserved }) {
  const { t, i18n } = useTranslation(ACCESS_STATUS_NS);
  const { listeners, restrictions, tls } = observed;

  let tlsSummaryKey: 'observed.httpsDaemonCa' | 'observed.httpsCustom' | 'observed.httpsOff' = 'observed.httpsOff';
  if (tls.source === 'daemon_ca') {
    tlsSummaryKey = 'observed.httpsDaemonCa';
  } else if (tls.source === 'custom') {
    tlsSummaryKey = 'observed.httpsCustom';
  }

  return (
    <section aria-labelledby='access-status-observed-heading' className='space-y-2'>
      <h4 id='access-status-observed-heading' className='text-xs font-semibold text-muted-foreground'>
        {t('observed.heading')}
      </h4>
      <dl className='m-0'>
        <AccessStatusRow label={t('observed.listeners')}>
          <div className='space-y-1.5'>
            {listeners.bound.length > 0 ? (
              <ul className='m-0 list-none space-y-1 p-0'>
                {listeners.bound.map((addr) => (
                  <li key={addr} className='font-mono text-xs wrap-anywhere'>
                    {addr}
                  </li>
                ))}
              </ul>
            ) : (
              <span className='text-muted-foreground'>{t('observed.listenersEmpty')}</span>
            )}
            {listeners.failed.length > 0 && (
              <p className='text-xs text-pretty wrap-anywhere text-signal-warn'>
                {t('observed.failedListeners', { addresses: listeners.failed.join(', ') })}
              </p>
            )}
            {listeners.wildcard && (
              <p
                role='status'
                className='flex items-start gap-2 rounded-lg border border-signal-warn/40 bg-signal-warn/10 p-2.5 text-xs text-pretty text-signal-warn'
              >
                <TriangleAlert className='mt-0.5 size-3.5 shrink-0' aria-hidden='true' />
                <span>{t('observed.wildcardWarning')}</span>
              </p>
            )}
          </div>
        </AccessStatusRow>

        <AccessStatusRow label={t('observed.restrictions')}>
          <div className='space-y-1 text-pretty'>
            <p className='wrap-anywhere'>
              {restrictions.allowedOriginHost !== undefined ? (
                <Trans
                  t={t}
                  i18nKey='observed.hostPolicyWithAllowed'
                  values={{ host: restrictions.allowedOriginHost }}
                  components={{ code: <code className='font-mono text-xs' /> }}
                />
              ) : (
                t('observed.hostPolicy')
              )}
            </p>
            <p className='wrap-anywhere'>
              {restrictions.allowedOrigin !== undefined ? (
                <Trans
                  t={t}
                  i18nKey='observed.originPolicyWithAllowed'
                  values={{ origin: restrictions.allowedOrigin }}
                  components={{ code: <code className='font-mono text-xs' /> }}
                />
              ) : (
                t('observed.originPolicy')
              )}
            </p>
          </div>
        </AccessStatusRow>

        <AccessStatusRow label={t('observed.https')}>
          <div className='space-y-2'>
            <p className={cn('font-medium', tls.enabled && 'text-signal-ok')}>{t(tlsSummaryKey)}</p>
            {!tls.enabled && (
              <p className='text-xs text-pretty text-muted-foreground'>{t('observed.httpsOffWarning')}</p>
            )}
            {tls.enabled && tls.redirectHttp && (
              <p className='text-xs text-pretty text-muted-foreground'>{t('observed.redirectHttp')}</p>
            )}
            {tls.enabled && tls.hosts.length > 0 && (
              <div className='space-y-0.5'>
                <p className='text-xs text-muted-foreground'>{t('observed.coveredNames')}</p>
                <p className='font-mono text-xs wrap-anywhere'>{tls.hosts.join(', ')}</p>
              </div>
            )}
            {tls.enabled && tls.expiresAt !== undefined && (
              <div className='space-y-0.5'>
                <p className='text-xs text-muted-foreground'>{t('observed.leafExpires')}</p>
                <p className='text-xs tabular-nums'>{formatExpiry(tls.expiresAt, i18n.language)}</p>
              </div>
            )}
            {tls.source === 'daemon_ca' && tls.caSha256 !== undefined && (
              <div className='space-y-0.5'>
                <p className='text-xs text-muted-foreground'>{t('observed.caFingerprint')}</p>
                <p className='font-mono text-xs wrap-anywhere select-all'>{tls.caSha256}</p>
              </div>
            )}
            {tls.source === 'daemon_ca' && tls.caExpiresAt !== undefined && (
              <div className='space-y-0.5'>
                <p className='text-xs text-muted-foreground'>{t('observed.caExpires')}</p>
                <p className='text-xs tabular-nums'>{formatExpiry(tls.caExpiresAt, i18n.language)}</p>
              </div>
            )}
            {tls.source === 'daemon_ca' && tls.caUrl !== undefined && (
              <a
                href={tls.caUrl}
                download
                className='inline-flex items-center gap-1.5 rounded-lg border border-border bg-background px-3 py-1.5 text-xs font-medium text-foreground transition-colors hover:bg-accent hover:text-accent-foreground focus-visible:border-ring focus-visible:ring-3 focus-visible:ring-ring/50 focus-visible:outline-none pointer-coarse:min-h-11'
              >
                <Download className='size-3.5 shrink-0' aria-hidden='true' />
                <span className='text-pretty'>
                  <Trans
                    t={t}
                    i18nKey='observed.downloadCa'
                    components={{ file: <span className='whitespace-nowrap' /> }}
                  />
                </span>
              </a>
            )}
          </div>
        </AccessStatusRow>
      </dl>
    </section>
  );
}
