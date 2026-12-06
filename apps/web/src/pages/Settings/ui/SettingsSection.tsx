import type { ReactNode } from 'react';

import { cn } from '@shared/lib/utils';
import { SECTION_HEADING } from '@shared/ui';

export function SettingsSection({
  title,
  children,
  className,
}: {
  title: string;
  children: ReactNode;
  className?: string;
}) {
  return (
    <section className={cn('flex min-w-0 flex-col gap-3', className)}>
      <h2 className={cn(SECTION_HEADING, 'text-foreground')}>{title}</h2>
      {children}
    </section>
  );
}
