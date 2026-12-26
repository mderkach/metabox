import { CircleAlert } from 'lucide-react';
import { useTranslation } from 'react-i18next';

import { APPLY_PHASE, type ApplyTransaction } from '@entities/Daemon';
import { Button } from '@shared/ui';

import { UPDATE_SYSTEM_NS } from '../i18n/UpdateSystem.namespace.generated';

export function UpdateSystemCoreFailure({
  transaction,
  onDismiss,
}: {
  transaction: ApplyTransaction;
  onDismiss: () => void;
}) {
  const { t } = useTranslation(UPDATE_SYSTEM_NS);
  const headline = transaction.phase === APPLY_PHASE.RolledBack ? t('coreBar.rolledBack') : t('coreBar.failed');

  return (
    <div className='flex flex-wrap items-center gap-x-2.5 gap-y-2'>
      <div className='flex min-w-0 flex-1 items-start gap-2.5'>
        <CircleAlert aria-hidden='true' className='mt-0.5 size-4 shrink-0 text-destructive' />
        <div className='min-w-0 text-sm'>
          <p role='status' className='font-medium text-foreground'>
            {headline}
          </p>
          {transaction.reason !== undefined && transaction.reason !== '' && (
            <p className='mt-0.5 font-mono text-xs wrap-anywhere text-muted-foreground'>{transaction.reason}</p>
          )}
        </div>
      </div>
      <Button variant='ghost' size='sm' className='ms-auto shrink-0' onClick={onDismiss}>
        {t('coreBar.dismiss')}
      </Button>
    </div>
  );
}
