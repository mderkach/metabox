import { XIcon } from 'lucide-react';
import { useTranslation } from 'react-i18next';

import { SHARED_NS } from '../i18n';
import { cn } from '../lib/utils';
import { Badge } from './shadcn/badge';

export function TokenInputChips({
  tokens,
  label,
  isValid,
  tokenLabel,
  onRemove,
}: {
  tokens: readonly string[];
  label: string;
  isValid?: (token: string) => boolean;
  tokenLabel?: (token: string) => string | undefined;
  onRemove: (index: number) => void;
}) {
  const { t } = useTranslation(SHARED_NS);

  if (tokens.length === 0) return null;

  return (
    // oxlint-disable-next-line jsx-a11y/no-redundant-roles -- `display: contents` drops the implicit list role in Safari
    <ul role='list' aria-label={t('tokenInput.values', { label })} className='contents'>
      {tokens.map((token, index) => {
        const invalid = isValid?.(token) === false;
        const name = tokenLabel?.(token);

        return (
          <li key={`${String(index)}:${token}`} className='max-w-full min-w-0'>
            <Badge
              variant='secondary'
              aria-invalid={invalid || undefined}
              className='h-6 max-w-full gap-0.5 pr-0.5 font-mono pointer-coarse:min-h-11'
            >
              {name !== undefined && (
                <>
                  <span className='mr-0.5 min-w-0 truncate font-sans' title={name}>
                    {name}
                  </span>{' '}
                </>
              )}
              <span className={cn('min-w-0 truncate', name !== undefined && 'text-muted-foreground')} title={token}>
                {token}
              </span>
              {invalid && <span className='sr-only'>{t('tokenInput.invalid')}</span>}
              <button
                type='button'
                aria-label={t('tokenInput.remove', { value: token })}
                className='inline-flex size-5 shrink-0 items-center justify-center rounded-full text-muted-foreground transition-colors hover:bg-foreground/10 hover:text-foreground focus-visible:ring-3 focus-visible:ring-ring/50 focus-visible:outline-none pointer-coarse:size-11'
                onClick={() => {
                  onRemove(index);
                }}
              >
                <XIcon className='size-3' aria-hidden='true' />
              </button>
            </Badge>
          </li>
        );
      })}
    </ul>
  );
}
