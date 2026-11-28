import { Link } from '@tanstack/react-router';
import { CircleX } from 'lucide-react';
import type { RefObject } from 'react';
import { useTranslation } from 'react-i18next';

import { SERVICE_ACTION, SERVICE_STATUS, toConfirmedStatus, useServiceState } from '@entities/Daemon';
import { useDataplane } from '@entities/Dataplane';
import { useServiceAction, useServiceActionPending } from '@features/Daemon/DaemonControl';
import { cn } from '@shared/lib/utils';
import { Button, buttonVariants, CARD_FLUSH, Card } from '@shared/ui';
import { DAEMON_SERVICE_NS } from '@widgets/Daemon/DaemonService';

import { OVERVIEW_NS } from '../i18n/Overview.namespace.generated';
import type { OverviewLinks } from '../model/Overview.links';

export function OverviewStopped({
  logsTo,
  startFocusRef,
}: {
  logsTo: OverviewLinks['logs'];
  startFocusRef?: RefObject<HTMLHeadingElement | null>;
}) {
  const { t } = useTranslation(OVERVIEW_NS);
  const service = useServiceState();
  const interception = useDataplane({ refreshObservation: true });
  const action = useServiceAction();
  const actionPending = useServiceActionPending();
  const status = service.data === undefined ? null : toConfirmedStatus(service.data);
  const failed = status === SERVICE_STATUS.Failed;
  const canStart = failed || status === SERVICE_STATUS.Stopped;
  const error = service.data?.lastError;
  const retained = interception.isSuccess && !interception.isFetching && interception.data.applied;

  async function start(button: HTMLButtonElement) {
    const wasFocused = document.activeElement === button;

    try {
      const result = await action.mutateAsync(SERVICE_ACTION.Start);
      if (
        wasFocused &&
        result.status === SERVICE_STATUS.Running &&
        result.lastErrorCode === undefined &&
        (document.activeElement === button || (document.activeElement === document.body && !button.isConnected))
      ) {
        startFocusRef?.current?.focus({ preventScroll: true });
      }
    } catch {
      // The service action reports the failure through the shared mutation feedback.
    }
  }

  return (
    <section aria-label={t('status.label')}>
      <Card className={cn(CARD_FLUSH, 'border border-signal-bad/45')}>
        <h2 className='flex items-start gap-2 border-b border-signal-bad/30 bg-signal-bad/10 px-4 py-3 text-sm font-semibold'>
          <CircleX aria-hidden className='size-4 shrink-0 text-signal-bad' />
          {t('stopped.title')}
        </h2>
        <div className='grid items-start gap-3 p-4 sm:grid-cols-[minmax(0,1fr)_auto]'>
          <div className='flex min-w-0 flex-col gap-2'>
            <p className='text-sm font-medium'>{t(failed ? 'stopped.failed' : 'stopped.resume')}</p>
            {retained && <p className='text-sm text-pretty text-muted-foreground'>{t('stopped.retained')}</p>}
            {error !== undefined && error !== '' && (
              <details className='text-sm'>
                <summary className='w-fit cursor-pointer rounded-sm py-1 text-muted-foreground focus-visible:ring-3 focus-visible:ring-ring/50 focus-visible:outline-none pointer-coarse:min-h-11'>
                  {t('stopped.error')}
                </summary>
                <pre className='pt-2 font-mono text-xs wrap-anywhere whitespace-pre-wrap'>{error}</pre>
              </details>
            )}
          </div>
          <div className='grid gap-2 sm:col-start-2 sm:flex sm:flex-wrap'>
            {canStart && (
              <Button
                type='button'
                size='sm'
                aria-disabled={actionPending}
                aria-busy={actionPending}
                onClick={(event) => {
                  if (!actionPending) void start(event.currentTarget);
                }}
              >
                {t('action.start', { ns: DAEMON_SERVICE_NS })}
              </Button>
            )}
            <Link to={logsTo} className={buttonVariants({ variant: 'outline', size: 'sm' })}>
              {t('verdict.action.logs')}
            </Link>
          </div>
        </div>
      </Card>
    </section>
  );
}
