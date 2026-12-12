import type { ReactNode } from 'react';

export function AccessStatusRow({ label, children }: { label: string; children: ReactNode }) {
  return (
    <div className='grid grid-cols-1 gap-x-4 gap-y-1 border-t border-border py-2.5 sm:grid-cols-[minmax(0,3fr)_minmax(0,5fr)]'>
      <dt className='text-sm text-muted-foreground'>{label}</dt>
      <dd className='min-w-0 text-sm wrap-anywhere text-foreground'>{children}</dd>
    </div>
  );
}
