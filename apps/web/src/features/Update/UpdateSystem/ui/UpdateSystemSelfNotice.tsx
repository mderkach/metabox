import { CheckCircle2, CircleAlert, TriangleAlert } from 'lucide-react';
import { useTranslation } from 'react-i18next';

import type { PanelUpdateOutcome } from '@entities/Update';
import { Alert, AlertDescription, AlertTitle, Button } from '@shared/ui';

import { useDismissPanelUpdateNotice } from '../api/UpdateSystem.api';
import { UPDATE_SYSTEM_NS } from '../i18n/UpdateSystem.namespace.generated';
import { normalizeVersion } from '../lib/UpdateSystem.format';

/**
 * Persistent notice written by the detached `procd` helper (`update.json`):
 * stays visible across reloads until the operator dismisses it or starts another update.
 */
export function UpdateSystemSelfNotice({ outcome }: { outcome: PanelUpdateOutcome }) {
  const { t } = useTranslation(UPDATE_SYSTEM_NS);
  const dismiss = useDismissPanelUpdateNotice();

  if (outcome.phase === 'applying') {
    return null;
  }

  const isError = outcome.phase === 'rollback_failed';
  const isRolledBack = outcome.phase === 'rolled_back';
  const isConfirmed = outcome.phase === 'confirmed';
  const targetVersion = normalizeVersion(outcome.targetVersion);

  let title: string;
  if (isConfirmed) {
    title = t('selfNotice.confirmedTitle', { version: targetVersion });
  } else if (isRolledBack) {
    title = t('selfNotice.rolledBackTitle', { version: targetVersion });
  } else {
    title = t('selfNotice.rollbackFailedTitle');
  }

  return (
    <Alert role='note' variant={isError ? 'destructive' : 'default'} className='bg-muted/40'>
      {isConfirmed && <CheckCircle2 aria-hidden='true' className='text-signal-ok' />}
      {isRolledBack && <TriangleAlert aria-hidden='true' className='text-signal-warn' />}
      {isError && <CircleAlert aria-hidden='true' />}
      <div className='col-start-2 flex flex-wrap items-start justify-between gap-2'>
        <div className='flex min-w-0 flex-1 flex-col gap-1'>
          <AlertTitle className='wrap-anywhere'>{title}</AlertTitle>
          <AlertDescription className='flex flex-col gap-1 [&_p:not(:last-child)]:mb-0'>
            {isRolledBack && outcome.previousVersion !== undefined && outcome.previousVersion !== '' && (
              <p className='wrap-anywhere'>
                {t('selfNotice.restored', { version: normalizeVersion(outcome.previousVersion) })}
              </p>
            )}
            {outcome.reason !== undefined && outcome.reason !== '' && (
              <p className='font-mono text-xs wrap-anywhere'>{outcome.reason}</p>
            )}
          </AlertDescription>
        </div>
        <Button
          variant='ghost'
          size='sm'
          disabled={dismiss.isPending}
          className='shrink-0'
          onClick={() => {
            dismiss.mutate();
          }}
        >
          {t('selfNotice.dismiss')}
        </Button>
      </div>
    </Alert>
  );
}
