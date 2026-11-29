import { Link } from '@tanstack/react-router';
import { useTranslation } from 'react-i18next';

import type { DiagCheck } from '@entities/Diag';
import { buttonVariants } from '@shared/ui';

import { OVERVIEW_NS } from '../i18n/Overview.namespace.generated';
import type { OverviewLinks } from '../model/Overview.links';

export function OverviewRoutingFailure({
  failure,
  diagnosticsTo,
}: {
  failure: DiagCheck;
  diagnosticsTo: OverviewLinks['diagnostics'];
}) {
  const { t } = useTranslation(OVERVIEW_NS);
  const { reason } = failure;
  const known =
    reason === 'fwmark_rule_missing' || reason === 'local_route_missing' || reason === 'dnsmasq_forwarding_missing';

  return (
    <li className='grid min-w-0 items-center gap-2.5 border-s border-s-signal-bad bg-signal-bad/5 px-4 py-2.5 sm:grid-cols-[minmax(0,1fr)_auto]'>
      <div className='min-w-0 space-y-1 wrap-anywhere'>
        <h3 className='text-sm font-semibold'>{t('routingFailure.title')}</h3>
        {reason !== null && (
          <p className='text-xs text-muted-foreground'>{known ? t(`routingFailure.${reason}`) : reason}</p>
        )}
        {failure.detail !== null && <p className='font-mono text-xs wrap-anywhere'>{failure.detail}</p>}
      </div>
      <Link
        to={diagnosticsTo}
        className={buttonVariants({
          variant: 'outline',
          size: 'sm',
          className: 'max-sm:w-full pointer-coarse:min-h-11',
        })}
      >
        {t('routingFailure.open')}
      </Link>
    </li>
  );
}
