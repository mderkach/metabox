import { CircleAlert } from 'lucide-react';
import { memo, useId, useLayoutEffect, useRef, type RefObject } from 'react';
import { useTranslation } from 'react-i18next';

import type { DaemonStatus } from '@entities/Daemon';
import type { DiagCheck } from '@entities/Diag';
import { cn } from '@shared/lib/utils';
import { CARD_FLUSH, Card } from '@shared/ui';

import { OVERVIEW_NS } from '../i18n/Overview.namespace.generated';
import type { OverviewAttentionItem } from '../model/Overview.attention';
import type { OverviewLinks } from '../model/Overview.links';
import { OverviewAttentionRow } from './OverviewAttentionRow';
import { OverviewCacheNotice } from './OverviewCacheNotice';
import { OverviewRoutingFailure } from './OverviewRoutingFailure';

function OverviewAttentionProto({
  items,
  cacheNotice,
  routingFailure,
  diagnosticsTo,
  pageHeading,
  probesPending,
  onTest,
}: {
  items: readonly OverviewAttentionItem[];
  cacheNotice: DaemonStatus['recovery'];
  routingFailure: DiagCheck | undefined;
  diagnosticsTo: OverviewLinks['diagnostics'];
  pageHeading: RefObject<HTMLHeadingElement | null>;
  probesPending: boolean;
  onTest: (tags: readonly string[]) => Promise<void>;
}) {
  const { t } = useTranslation(OVERVIEW_NS);
  const headingId = useId();

  const heading = useRef<HTMLHeadingElement>(null);
  const focused = useRef<HTMLElement | null>(null);
  const count = items.length + Number(cacheNotice !== undefined) + Number(routingFailure !== undefined);

  useLayoutEffect(
    function restoreFocusAfterRowRemoval() {
      const previous = focused.current;
      if (previous === null || previous.isConnected) return;
      focused.current = null;
      if (document.activeElement === document.body) {
        (heading.current ?? pageHeading.current)?.focus();
      }
    },
    [items, cacheNotice, routingFailure, pageHeading]
  );

  if (count === 0) return null;

  return (
    <section
      data-slot='panel-notice'
      aria-labelledby={headingId}
      onFocusCapture={(event) => {
        focused.current = event.target;
      }}
      onBlurCapture={(event) => {
        if (event.relatedTarget !== null && !event.currentTarget.contains(event.relatedTarget)) focused.current = null;
      }}
    >
      <Card className={cn(CARD_FLUSH, 'min-w-0 overflow-hidden border border-signal-warn/40')}>
        <h2
          ref={heading}
          tabIndex={-1}
          id={headingId}
          className='flex items-center gap-2 border-b border-border bg-signal-warn/10 px-4 py-2 text-sm font-semibold'
        >
          <CircleAlert aria-hidden className='size-4 shrink-0 text-signal-warn' />
          {t('attention.title')}
          <span className='font-mono font-normal text-muted-foreground tabular-nums'>{count}</span>
        </h2>
        <ul className='divide-y divide-border'>
          {items.map((item) => (
            <OverviewAttentionRow key={item.id} item={item} probesPending={probesPending} onTest={onTest} />
          ))}
          {cacheNotice !== undefined && <OverviewCacheNotice key={cacheNotice.at} notice={cacheNotice} />}
          {routingFailure !== undefined && (
            <OverviewRoutingFailure failure={routingFailure} diagnosticsTo={diagnosticsTo} />
          )}
        </ul>
      </Card>
    </section>
  );
}

export const OverviewAttention = memo(OverviewAttentionProto);
