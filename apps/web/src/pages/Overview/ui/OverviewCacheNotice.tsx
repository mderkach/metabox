import { useId } from 'react';
import { Trans, useTranslation } from 'react-i18next';

import type { DaemonStatus } from '@entities/Daemon';
import { useDismissRecovery } from '@features/Daemon/DaemonControl';
import { Button } from '@shared/ui';

import { OVERVIEW_NS } from '../i18n/Overview.namespace.generated';

export function OverviewCacheNotice({ notice }: { notice: NonNullable<DaemonStatus['recovery']> }) {
  const { t } = useTranslation(OVERVIEW_NS);
  const titleId = useId();
  const dismiss = useDismissRecovery();

  return (
    <li className='grid min-w-0 items-center gap-2.5 border-s border-s-signal-warn bg-signal-warn/5 px-4 py-2.5 sm:grid-cols-[minmax(0,1fr)_auto]'>
      <div className='min-w-0 space-y-1 wrap-anywhere'>
        <h3 id={titleId} className='text-sm font-semibold'>
          <Trans
            t={t}
            i18nKey='cacheNotice.title'
            values={{ tag: notice.tag }}
            components={{ name: <bdi className='font-mono' /> }}
          />
        </h3>
        <p className='max-w-sm text-xs text-muted-foreground'>
          {t('cacheNotice.reason')} <bdi className='font-mono whitespace-pre-wrap'>{notice.reason}</bdi>
        </p>
        {dismiss.isError && (
          <p role='alert' className='text-xs text-signal-bad'>
            {t('cacheNotice.failed')}
          </p>
        )}
      </div>
      <Button
        type='button'
        variant='outline'
        size='sm'
        className='max-sm:w-full pointer-coarse:min-h-11'
        aria-describedby={titleId}
        aria-busy={dismiss.isPending}
        disabled={dismiss.isPending}
        focusableWhenDisabled
        onClick={() => {
          dismiss.mutate();
        }}
      >
        {t('cacheNotice.dismiss')}
      </Button>
    </li>
  );
}
