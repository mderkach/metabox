import { Check } from 'lucide-react';

import { cn } from '@shared/lib/utils';

export function ProxyCompactNodeName({
  tag,
  label,
  selected,
}: {
  tag: string;
  label?: string | undefined;
  selected: boolean;
}) {
  return (
    <span className='flex min-w-0 items-center gap-2'>
      {selected ? (
        <Check aria-hidden='true' className='size-3.5 shrink-0 text-primary' />
      ) : (
        <span aria-hidden='true' className='size-3.5 shrink-0' />
      )}
      <span className='flex min-w-0 items-baseline gap-x-1.5 overflow-hidden'>
        {label !== undefined && (
          <span title={label} className='max-w-full shrink-0 truncate'>
            {label}
          </span>
        )}
        <span title={tag} className={cn('min-w-0 truncate font-mono', label !== undefined && 'text-muted-foreground')}>
          {tag}
        </span>
      </span>
    </span>
  );
}
