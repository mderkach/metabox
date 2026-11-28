import { cn } from '@shared/lib/utils';

export function OverviewReadingRow({
  label,
  value,
  description,
  mono = true,
}: {
  label: string;
  value?: string;
  description?: string;
  mono?: boolean;
}) {
  if (value === undefined) return null;

  return (
    <div className='grid grid-cols-[minmax(0,2fr)_minmax(0,3fr)] gap-x-3 border-t border-border py-2 text-sm first:border-t-0'>
      <dt className='wrap-anywhere text-muted-foreground'>{label}</dt>
      <dd className='min-w-0 text-end wrap-anywhere'>
        <span className={cn(mono && 'font-mono text-xs')}>{value}</span>
        {description !== undefined && <p className='mt-0.5 text-xs text-muted-foreground'>{description}</p>}
      </dd>
    </div>
  );
}
