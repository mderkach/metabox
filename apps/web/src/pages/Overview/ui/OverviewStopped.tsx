import { Link } from '@tanstack/react-router';
import { CircleX } from 'lucide-react';
import { useId } from 'react';
import { useTranslation } from 'react-i18next';

import { ConfigApplyCheck } from '@features/Config/ConfigApply';
import { cn } from '@shared/lib/utils';
import { Button, buttonVariants, CARD_FLUSH, Card } from '@shared/ui';

import { OVERVIEW_NS } from '../i18n/Overview.namespace.generated';
import type { OverviewRecovery } from '../lib/Overview.recovery';
import type { OverviewLinks } from '../model/Overview.links';

export function OverviewStopped({ logsTo, recovery }: { logsTo: OverviewLinks['logs']; recovery: OverviewRecovery }) {
  const { t } = useTranslation(OVERVIEW_NS);
  const titleId = useId();
  const { version, cause, check, network } = recovery;

  return (
    <section data-slot='panel-notice' aria-labelledby={titleId}>
      <Card className={cn(CARD_FLUSH, 'border border-signal-bad/45')}>
        <h2
          id={titleId}
          className='flex items-start gap-2 border-b border-signal-bad/30 bg-signal-bad/10 px-4 py-3 text-sm font-semibold'
        >
          <CircleX aria-hidden className='size-4 shrink-0 text-signal-bad' />
          {t('stopped.title')}
        </h2>
        <div className='grid items-start gap-3 p-4 lg:grid-cols-[minmax(0,1fr)_auto]'>
          <div className='flex min-w-0 flex-col gap-2'>
            <p className='text-sm font-medium'>{t(cause.label)}</p>
            {network !== null && <p className='text-sm text-pretty text-muted-foreground'>{t(network)}</p>}
            {version !== null && (
              <p className='text-sm tabular-nums'>{t('stopped.version', { version: version.id })}</p>
            )}
            {cause.error !== undefined && cause.error !== '' && (
              <details data-slot='panel-disclosure' className='text-sm'>
                <summary className='w-fit cursor-pointer rounded-sm py-1 text-muted-foreground focus-visible:ring-3 focus-visible:ring-ring/50 focus-visible:outline-none pointer-coarse:min-h-11'>
                  {t('stopped.error')}
                </summary>
                <pre className='pt-2 font-mono text-xs wrap-anywhere whitespace-pre-wrap'>{cause.error}</pre>
              </details>
            )}
            {check && (
              <div className='wrap-anywhere'>
                <ConfigApplyCheck check={check} />
              </div>
            )}
          </div>
          <div className='grid gap-2 sm:flex sm:flex-wrap'>
            {version?.canRestore === true && (
              <Button
                type='button'
                size='sm'
                className='aria-disabled:opacity-50'
                aria-busy={recovery.busy}
                disabled={recovery.busy}
                focusableWhenDisabled
                onClick={(event) => {
                  recovery.restore(event.currentTarget);
                }}
              >
                {t('stopped.restore', { version: version.id })}
              </Button>
            )}
            <Link to={logsTo} className={buttonVariants({ variant: 'outline', size: 'sm' })}>
              {t('stopped.logs')}
            </Link>
          </div>
        </div>
      </Card>
    </section>
  );
}
