import { Link } from '@tanstack/react-router';
import type { PointerEvent } from 'react';

import type { PageLink } from '@shared/lib/navigation';
import { cn } from '@shared/lib/utils';

function showClippedName(event: PointerEvent<HTMLSpanElement>) {
  const name = event.currentTarget;
  if (name.scrollWidth > name.clientWidth) name.title = name.textContent;
  else name.removeAttribute('title');
}

export function OverviewOutboundName({
  tag,
  label,
  stacked = false,
  className,
  link,
  linkLabel,
}: {
  tag: string;
  label?: string | undefined;
  stacked?: boolean;
  className?: string;
  link?: PageLink | undefined;
  linkLabel?: string;
}) {
  const name = (
    <span className={cn('flex min-w-0', stacked ? 'flex-col' : 'items-baseline gap-1.5', className)}>
      {label !== undefined && (
        <span className='min-w-0 truncate font-sans font-medium' onPointerEnter={showClippedName}>
          {label}
        </span>
      )}
      <span
        className={cn(
          'min-w-0 truncate font-mono',
          (stacked || label !== undefined) && 'text-xs text-muted-foreground'
        )}
        onPointerEnter={showClippedName}
      >
        {tag}
      </span>
    </span>
  );

  return link === undefined ? (
    name
  ) : (
    <Link
      {...link}
      aria-label={linkLabel}
      className='block max-w-full min-w-0 rounded-sm underline-offset-2 hover:underline focus-visible:ring-3 focus-visible:ring-ring/50 focus-visible:outline-none pointer-coarse:inline-flex pointer-coarse:min-h-11 pointer-coarse:items-center'
    >
      {name}
    </Link>
  );
}
