import { Eraser } from 'lucide-react';
import { useId } from 'react';
import { useTranslation } from 'react-i18next';

import { LOG_SOURCE } from '@entities/Log';
import { cn } from '@shared/lib/utils';
import { Button, DESTRUCTIVE_OUTLINE } from '@shared/ui';

import { useClearLog } from '../api';
import { LOG_CLEAR_NS } from '../i18n/LogClear.namespace.generated';

/**
 * Clear with a hint of what exactly is cleared. With `logread` the logd ring
 * stays and lines only hide in the panel, so the action is named and toned as
 * hiding, not as an irreversible clear.
 */
export function LogClearButton({ source }: { source: string | null }) {
  const { t } = useTranslation(LOG_CLEAR_NS);
  const clear = useClearLog();
  const hintId = useId();
  const file = source === LOG_SOURCE.File;

  return (
    <div className='flex min-w-0 flex-wrap items-center gap-x-3 gap-y-1'>
      {/* On a phone the hiding needs no explanation in the toolbar: the button names it,
          and the hint stays the button description. Clearing a file keeps it visible. */}
      <p
        id={hintId}
        className={cn('max-w-help-text text-xs text-pretty text-muted-foreground', !file && 'max-md:sr-only')}
      >
        {file ? t('hint.file') : t('hint.logread')}
      </p>
      <Button
        variant='outline'
        size='sm'
        className={file ? DESTRUCTIVE_OUTLINE : undefined}
        aria-describedby={hintId}
        disabled={clear.isPending}
        onClick={() => {
          clear.mutate();
        }}
      >
        <Eraser data-icon='inline-start' />
        {clear.isPending ? t('pending') : t(file ? 'action' : 'actionHide')}
      </Button>
    </div>
  );
}
