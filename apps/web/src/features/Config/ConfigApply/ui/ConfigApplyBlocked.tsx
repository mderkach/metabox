import { useTranslation } from 'react-i18next';

import { SHARED_NS } from '@shared/i18n';
import { cn } from '@shared/lib/utils';
import { Button } from '@shared/ui';

import { CONFIG_APPLY_NS } from '../i18n/ConfigApply.namespace.generated';
import { APPLY_BLOCK, type ApplyBlock } from '../lib/ConfigApply.lib';

const BLOCKED_TEXT = {
  [APPLY_BLOCK.Unreachable]: 'blocked.unreachable',
  [APPLY_BLOCK.NotLoaded]: 'blocked.notLoaded',
  [APPLY_BLOCK.LoadFailed]: 'blocked.loadFailed',
} as const satisfies Record<Exclude<ApplyBlock, { line: number }>['kind'], string>;

const BLOCKED_LINE_TEXT = {
  [APPLY_BLOCK.Unparsed]: 'blocked.unparsed',
  [APPLY_BLOCK.MaskedPlaceholder]: 'blocked.maskedPlaceholder',
} as const satisfies Record<Extract<ApplyBlock, { line: number }>['kind'], string>;

/** What stands in the way of Apply, in one line next to the disabled button; a failed read gets a retry. */
export function ConfigApplyBlocked({
  blocked,
  className,
  onRetry,
}: {
  blocked: ApplyBlock;
  className?: string;
  onRetry?: () => void;
}) {
  const { t } = useTranslation(CONFIG_APPLY_NS);

  return (
    <p role='status' className={cn('text-xs text-muted-foreground', className)}>
      {'line' in blocked ? t(BLOCKED_LINE_TEXT[blocked.kind], { line: blocked.line }) : t(BLOCKED_TEXT[blocked.kind])}
      {blocked.kind === APPLY_BLOCK.LoadFailed && onRetry !== undefined && (
        <Button variant='link' size='xs' className='ml-1 px-1' onClick={onRetry}>
          {t('source.retry', { ns: SHARED_NS })}
        </Button>
      )}
    </p>
  );
}
