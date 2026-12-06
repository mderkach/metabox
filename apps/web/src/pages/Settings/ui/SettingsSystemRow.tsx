import { cn } from '@shared/lib/utils';
import { PENDING_REVEAL, Skeleton } from '@shared/ui';

export function SettingsSystemRow({ label, value }: { label: string; value: string | null }) {
  return (
    <div className='grid grid-cols-[minmax(0,3fr)_minmax(0,5fr)] gap-4 border-t border-border py-2 first:border-t-0'>
      <dt className='min-w-0 wrap-anywhere text-muted-foreground'>{label}</dt>
      <dd className='min-w-0 font-mono text-xs wrap-anywhere'>
        {value ?? <Skeleton aria-hidden='true' className={cn('h-4 w-24', PENDING_REVEAL)} />}
      </dd>
    </div>
  );
}
