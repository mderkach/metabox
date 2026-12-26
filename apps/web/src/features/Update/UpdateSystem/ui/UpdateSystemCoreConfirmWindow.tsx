import { Timer } from 'lucide-react';
import { Trans, useTranslation } from 'react-i18next';

import type { ApplyTransaction } from '@entities/Daemon';
import { NS_IN_SECOND } from '@shared/lib/time';
import { useCountdown } from '@shared/lib/useCountdown';
import { Button } from '@shared/ui';

import { UPDATE_SYSTEM_NS } from '../i18n/UpdateSystem.namespace.generated';

/**
 * The remainder is owned by the daemon's monotonic clock; the browser only
 * ticks between polls and resyncs on each response.
 */
export function UpdateSystemCoreConfirmWindow({
  transaction,
  isConfirming,
  chainedPanel,
  onConfirm,
}: {
  transaction: ApplyTransaction;
  isConfirming: boolean;
  chainedPanel: boolean;
  onConfirm: () => void;
}) {
  const { t } = useTranslation(UPDATE_SYSTEM_NS);
  const remaining = useCountdown(Math.ceil(transaction.window / NS_IN_SECOND));

  return (
    <div className='flex min-h-7 flex-wrap items-center gap-x-2.5 gap-y-2'>
      <div className='flex min-w-0 flex-1 items-start gap-2.5'>
        <Timer aria-hidden='true' className='mt-0.5 size-4 shrink-0 text-muted-foreground' />
        <p className='min-w-0 text-sm'>
          <span role='status'>{t(chainedPanel ? 'coreBar.promptChained' : 'coreBar.prompt')}</span>{' '}
          {remaining > 0 ? (
            <Trans
              t={t}
              i18nKey='coreBar.left'
              values={{ seconds: remaining }}
              components={{ time: <data value={remaining} className='tabular-nums' /> }}
            />
          ) : (
            t('coreBar.rollback')
          )}
        </p>
      </div>
      <Button size='sm' className='ms-auto shrink-0' disabled={isConfirming} onClick={onConfirm}>
        {t(isConfirming ? 'coreBar.confirming' : 'coreBar.confirm')}
      </Button>
    </div>
  );
}
