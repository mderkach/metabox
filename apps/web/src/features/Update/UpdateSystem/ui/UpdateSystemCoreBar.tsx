import { LoaderCircle } from 'lucide-react';
import { useState } from 'react';
import { useTranslation } from 'react-i18next';

import { APPLY_PHASE, type ApplyTransaction } from '@entities/Daemon';

import { UPDATE_SYSTEM_NS } from '../i18n/UpdateSystem.namespace.generated';
import { UpdateSystemCoreConfirmWindow } from './UpdateSystemCoreConfirmWindow';
import { UpdateSystemCoreFailure } from './UpdateSystemCoreFailure';

export function UpdateSystemCoreBar({
  transaction,
  isConfirming,
  chainedPanel,
  onConfirm,
}: {
  transaction: ApplyTransaction | null;
  isConfirming: boolean;
  chainedPanel: boolean;
  onConfirm: () => void;
}) {
  const { t } = useTranslation(UPDATE_SYSTEM_NS);
  const [dismissed, setDismissed] = useState<string | null>(null);

  if (transaction === null) return null;

  switch (transaction.phase) {
    case APPLY_PHASE.Applying:
      return (
        <section aria-label={t('coreBar.label')} className='flex items-center gap-2.5'>
          <LoaderCircle
            aria-hidden='true'
            className='size-4 shrink-0 animate-spin text-muted-foreground motion-reduce:animate-none'
          />
          <p role='status' className='text-sm'>
            {t('coreBar.applying')}
          </p>
        </section>
      );
    case APPLY_PHASE.AwaitingConfirm:
      return (
        <section aria-label={t('coreBar.label')}>
          <UpdateSystemCoreConfirmWindow
            key={transaction.id}
            transaction={transaction}
            isConfirming={isConfirming}
            chainedPanel={chainedPanel}
            onConfirm={onConfirm}
          />
        </section>
      );
    case APPLY_PHASE.Failed:
    case APPLY_PHASE.RolledBack:
      return transaction.id === dismissed ? null : (
        <section aria-label={t('coreBar.label')}>
          <UpdateSystemCoreFailure
            transaction={transaction}
            onDismiss={() => {
              setDismissed(transaction.id);
            }}
          />
        </section>
      );
    case APPLY_PHASE.Confirmed:
      return null;
  }
}
