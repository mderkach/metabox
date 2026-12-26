import { ArrowUpCircle, CheckCircle2 } from 'lucide-react';
import { useTranslation } from 'react-i18next';

import { cn } from '@shared/lib/utils';
import { PENDING_REVEAL, Skeleton } from '@shared/ui';

import { UPDATE_SYSTEM_NS } from '../i18n/UpdateSystem.namespace.generated';
import { normalizeVersion } from '../lib/UpdateSystem.format';

export function UpdateSystemVersionCell({
  value,
  pending,
  updatable,
  checked,
}: {
  value: string | undefined;
  pending: boolean;
  updatable: boolean;
  checked: boolean;
}) {
  const { t } = useTranslation(UPDATE_SYSTEM_NS);

  if (pending) {
    return <Skeleton aria-hidden='true' className={cn('h-4 w-24', PENDING_REVEAL)} />;
  }

  if (value === undefined || value === '') {
    return <span className='font-mono text-xs text-muted-foreground'>—</span>;
  }

  return (
    <span className='inline-flex items-center gap-1.5 font-mono text-xs'>
      <span className={cn('min-w-0 wrap-anywhere', updatable && 'font-medium text-primary')}>
        {normalizeVersion(value)}
      </span>
      {updatable && (
        <span className='inline-flex shrink-0 items-center font-sans text-xs text-primary'>
          <ArrowUpCircle aria-hidden='true' className='size-3.5 shrink-0' />
          <span className='sr-only'>{t('status.updateAvailable')}</span>
        </span>
      )}
      {!updatable && checked && (
        <span className='inline-flex shrink-0 items-center font-sans text-xs text-signal-ok'>
          <CheckCircle2 aria-hidden='true' className='size-3.5 shrink-0' />
          <span className='sr-only'>{t('status.upToDate')}</span>
        </span>
      )}
    </span>
  );
}
