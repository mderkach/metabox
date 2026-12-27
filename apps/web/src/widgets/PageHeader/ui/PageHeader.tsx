import type { ReactNode, Ref } from 'react';

import { cn } from '@shared/lib/utils';

/**
 * Screen header holding document-level state (`children`) and document actions (`actions`, not list actions).
 * Named as a View Transition element so it dissolves in place on section changes instead of sliding.
 */
export function PageHeader({
  title,
  headingRef,
  children,
  actions,
  className,
}: {
  title: string;
  headingRef?: Ref<HTMLHeadingElement>;
  children?: ReactNode;
  actions?: ReactNode;
  className?: string;
}) {
  return (
    <header
      className={cn(
        'flex min-h-14 shrink-0 flex-wrap items-baseline gap-x-3 gap-y-1 border-b border-border px-4 py-3 [view-transition-name:page-header] sm:px-6',
        className
      )}
    >
      <h1 ref={headingRef} tabIndex={headingRef === undefined ? undefined : -1} className='text-2xl font-semibold'>
        {title}
      </h1>
      {children}
      {actions !== undefined && (
        <>
          <span className='grow' />
          {actions}
        </>
      )}
    </header>
  );
}
