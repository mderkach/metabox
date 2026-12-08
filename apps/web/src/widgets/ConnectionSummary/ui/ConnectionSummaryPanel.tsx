import { Link } from '@tanstack/react-router';
import { ArrowUpRight } from 'lucide-react';
import type { ReactNode } from 'react';

import type { StaticPagePath } from '@shared/lib/navigation';
import { CARD_TITLE, Card, CardContent, CardHeader } from '@shared/ui';

export function ConnectionSummaryPanel({
  title,
  href,
  embedded = false,
  children,
}: {
  title: string;
  href?: StaticPagePath;
  embedded?: boolean;
  children: ReactNode;
}) {
  const heading =
    href === undefined ? (
      <h3 className={CARD_TITLE}>{title}</h3>
    ) : (
      <h3>
        <Link
          to={href}
          className='flex w-fit items-center gap-1 transition-colors hover:text-primary focus-visible:ring-3 focus-visible:ring-ring/50 focus-visible:outline-none pointer-coarse:min-h-11'
        >
          <span className={CARD_TITLE}>{title}</span>
          <ArrowUpRight className='size-3.5 text-muted-foreground' aria-hidden='true' />
        </Link>
      </h3>
    );

  if (embedded) {
    return (
      <div className='flex flex-col gap-3 px-4 py-3'>
        {heading}
        {children}
      </div>
    );
  }

  return (
    <Card className='gap-3'>
      <CardHeader>{heading}</CardHeader>
      <CardContent>{children}</CardContent>
    </Card>
  );
}
