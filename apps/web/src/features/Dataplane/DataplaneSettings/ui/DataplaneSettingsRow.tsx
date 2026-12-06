import type { ReactNode } from 'react';

export function DataplaneSettingsRow({ label, children }: { label: string; children: ReactNode }) {
  return (
    <div className='grid grid-cols-[minmax(0,3fr)_minmax(0,5fr)] items-start gap-3 border-t border-border py-3 first:border-t-0'>
      <dt className='min-w-0 wrap-anywhere text-muted-foreground'>{label}</dt>
      <dd className='min-w-0 wrap-anywhere'>{children}</dd>
    </div>
  );
}
