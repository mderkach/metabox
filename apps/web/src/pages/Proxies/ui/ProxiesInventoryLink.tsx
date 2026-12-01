import { Link } from '@tanstack/react-router';
import type { ReactNode } from 'react';

import type { PageLink } from '@shared/lib/navigation';
import { cn } from '@shared/lib/utils';

export function ProxiesInventoryLink({
  link,
  ariaLabel,
  className,
  children,
}: {
  link?: (PageLink & { hash?: string }) | undefined;
  ariaLabel?: string;
  className?: string;
  children: ReactNode;
}) {
  if (link === undefined) {
    return <span className={className}>{children}</span>;
  }

  return (
    <Link
      {...link}
      aria-label={ariaLabel}
      className={cn(
        'inline-flex items-center rounded-sm text-foreground underline underline-offset-2 focus-visible:ring-3 focus-visible:ring-ring/50 focus-visible:outline-none pointer-coarse:min-h-11 pointer-coarse:min-w-11 pointer-coarse:justify-center',
        className
      )}
    >
      {children}
    </Link>
  );
}
