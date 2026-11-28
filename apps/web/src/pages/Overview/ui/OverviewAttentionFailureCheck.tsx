import { useTranslation } from 'react-i18next';

import { SHARED_NS } from '@shared/i18n';
import { formatDateTime } from '@shared/lib/format';
import { Button, Popover, PopoverContent, PopoverTitle, PopoverTrigger } from '@shared/ui';

import { OVERVIEW_NS } from '../i18n/Overview.namespace.generated';
import type { OverviewFailedCheck } from '../model/Overview.attention';

export function OverviewAttentionFailureCheck({
  checks,
  descriptionId,
}: {
  checks: readonly OverviewFailedCheck[];
  descriptionId: string;
}) {
  const { t } = useTranslation(OVERVIEW_NS);

  return (
    <Popover>
      <PopoverTrigger
        aria-describedby={descriptionId}
        render={
          <Button
            type='button'
            variant='outline'
            size='sm'
            className='h-auto min-h-7 max-w-full whitespace-normal max-sm:w-full pointer-coarse:min-h-11'
          />
        }
      >
        {t('attention.showCheck')}
      </PopoverTrigger>
      <PopoverContent
        align='end'
        className='max-h-(--available-height) max-w-[calc(100vw-2rem)] overflow-y-auto in-data-anchor-hidden:invisible motion-reduce:animate-none!'
      >
        <PopoverTitle>{t('attention.checkDetails')}</PopoverTitle>
        <ul className='min-w-0 divide-y divide-border'>
          {checks.map(({ at, name }) => (
            <li key={name} className='grid min-w-0 gap-0.5 py-1.5 wrap-anywhere'>
              <bdi className='font-mono'>{name}</bdi>
              <p className='text-xs text-signal-bad'>{t('delay.timedOut', { ns: SHARED_NS })}</p>
              {at !== undefined && (
                <time dateTime={at} className='text-xs text-muted-foreground'>
                  {formatDateTime(new Date(at))}
                </time>
              )}
            </li>
          ))}
        </ul>
      </PopoverContent>
    </Popover>
  );
}
