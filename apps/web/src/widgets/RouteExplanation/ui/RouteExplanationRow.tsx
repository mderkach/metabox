import type { ReactNode } from 'react';

/** A label and a value in plain words; `raw` is the sing-box text, kept as a tooltip. */
export function RouteExplanationRow({ label, value, raw }: { label: string; value: ReactNode; raw?: string }) {
  return (
    <div className='flex justify-between gap-4 border-t border-border py-1.5 first:border-t-0'>
      <dt className='text-muted-foreground'>{label}</dt>
      <dd className='min-w-0 text-xs wrap-anywhere' title={raw}>
        {value}
      </dd>
    </div>
  );
}
