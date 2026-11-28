import { CircleAlert } from 'lucide-react';
import { memo, useId } from 'react';
import { useTranslation } from 'react-i18next';

import { cn } from '@shared/lib/utils';
import { CARD_FLUSH, Card } from '@shared/ui';

import { OVERVIEW_NS } from '../i18n/Overview.namespace.generated';
import type { OverviewAttentionItem } from '../model/Overview.attention';
import { OverviewAttentionRow } from './OverviewAttentionRow';

function OverviewAttentionProto({
  items,
  probesPending,
  onTest,
}: {
  items: readonly OverviewAttentionItem[];
  probesPending: boolean;
  onTest: (tags: readonly string[]) => Promise<void>;
}) {
  const { t } = useTranslation(OVERVIEW_NS);
  const headingId = useId();

  if (items.length === 0) return null;

  return (
    <section aria-labelledby={headingId}>
      <Card className={cn(CARD_FLUSH, 'min-w-0 overflow-hidden border border-signal-warn/40')}>
        <h2
          id={headingId}
          className='flex items-center gap-2 border-b border-border bg-signal-warn/10 px-4 py-2 text-sm font-semibold'
        >
          <CircleAlert aria-hidden className='size-4 shrink-0 text-signal-warn' />
          {t('attention.title')}
          <span className='font-mono font-normal text-muted-foreground tabular-nums'>{items.length}</span>
        </h2>
        <ul className='divide-y divide-border'>
          {items.map((item) => (
            <OverviewAttentionRow key={item.id} item={item} probesPending={probesPending} onTest={onTest} />
          ))}
        </ul>
      </Card>
    </section>
  );
}

export const OverviewAttention = memo(OverviewAttentionProto);
