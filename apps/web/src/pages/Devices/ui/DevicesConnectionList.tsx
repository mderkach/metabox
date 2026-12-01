import { Link } from '@tanstack/react-router';
import { ArrowUpRight } from 'lucide-react';
import { useId } from 'react';
import { useTranslation } from 'react-i18next';

import { toRuleText } from '@entities/Connection';
import { isNamedRuleMatcher } from '@entities/Rule';
import { SHARED_NS } from '@shared/i18n';
import { formatBytes } from '@shared/lib/format';
import type { PageLink } from '@shared/lib/navigation';
import { cn } from '@shared/lib/utils';
import {
  CARD_TITLE,
  EMPTY_INLINE,
  Empty,
  EmptyDescription,
  EmptyHeader,
  EmptyTitle,
  PENDING_REVEAL,
  SkeletonRows,
  TABLE_HEADER,
} from '@shared/ui';

import { DEVICES_NS } from '../i18n/Devices.namespace.generated';
import { toRouteKindTone, type DeviceConnectionItem, type DeviceConnectionsDetail } from '../model/Devices.details';

function formatConnectionRule(
  item: DeviceConnectionItem,
  t: ReturnType<typeof useTranslation<typeof DEVICES_NS>>['t'],
  tShared: ReturnType<typeof useTranslation<typeof SHARED_NS>>['t']
): { text: string; unknown: boolean } {
  switch (item.rule.kind) {
    case 'rule':
      return {
        text: toRuleText(item.rule.raw, (key) => (isNamedRuleMatcher(key) ? tShared(`matcher.${key}`) : null)),
        unknown: false,
      };
    case 'unconditional':
      return { text: tShared('rule.unconditional'), unknown: false };
    case 'final':
      return { text: t('details.connections.finalRule'), unknown: false };
    case 'unknown':
      return { text: t('details.unknown'), unknown: true };
  }
}

export function DevicesConnectionList({
  deviceIp,
  deviceLabel,
  detail,
  connectionLink,
}: {
  deviceIp: string;
  deviceLabel: string;
  detail: DeviceConnectionsDetail;
  connectionLink: (source: string) => PageLink;
}) {
  const headingId = useId();
  const { t } = useTranslation(DEVICES_NS);
  const { t: tShared } = useTranslation(SHARED_NS);

  return (
    <section aria-labelledby={headingId} className='flex min-w-0 flex-col gap-2.5'>
      <div className='flex flex-wrap items-center justify-between gap-2'>
        <div className='flex flex-wrap items-baseline gap-2'>
          <h4 id={headingId} className={CARD_TITLE}>
            {t('details.connections.title')}
          </h4>
          {detail.kind === 'ready' && (
            <span className='text-xs text-muted-foreground tabular-nums'>
              {t('details.connections.count', { count: detail.totalCount })}
            </span>
          )}
        </div>

        {deviceIp !== '' && (
          <Link
            {...connectionLink(deviceIp)}
            aria-label={t('details.connections.viewAllOf', { device: deviceLabel })}
            className='ml-auto inline-flex min-h-8 items-center gap-1 rounded-md text-xs font-medium text-primary underline-offset-4 hover:underline focus-visible:ring-3 focus-visible:ring-ring/50 focus-visible:outline-none pointer-coarse:min-h-11'
          >
            {detail.kind === 'ready'
              ? `${t('details.connections.viewAll')} · ${String(detail.totalCount)}`
              : t('details.connections.viewAll')}
            <ArrowUpRight className='size-3.5' aria-hidden='true' />
          </Link>
        )}
      </div>

      {detail.kind === 'noAddress' && (
        <Empty className={cn('rounded-none border-0 border-t border-solid border-border', EMPTY_INLINE)}>
          <EmptyHeader>
            <EmptyTitle>{t('details.connections.noAddressTitle')}</EmptyTitle>
            <EmptyDescription>{t('details.connections.noAddressDescription')}</EmptyDescription>
          </EmptyHeader>
        </Empty>
      )}

      {detail.kind === 'loading' && (
        <div className={PENDING_REVEAL}>
          <SkeletonRows rows={2} className='p-0' />
        </div>
      )}

      {detail.kind === 'unavailable' && (
        <p
          role='status'
          className='rounded-lg border border-destructive/30 bg-destructive/5 px-3 py-2 text-sm text-destructive'
        >
          {t('details.connections.unavailable')}
        </p>
      )}

      {detail.kind === 'empty' && (
        <Empty className={cn('rounded-none border-0 border-t border-solid border-border', EMPTY_INLINE)}>
          <EmptyHeader>
            <EmptyTitle>{t('details.connections.emptyTitle')}</EmptyTitle>
            <EmptyDescription>{t('details.connections.emptyDescription')}</EmptyDescription>
          </EmptyHeader>
        </Empty>
      )}

      {detail.kind === 'ready' && (
        <div className='flex flex-col gap-2'>
          <div className='overflow-hidden rounded-lg border border-border bg-card'>
            <div
              aria-hidden='true'
              className={cn(
                'hidden gap-x-4 border-b border-border bg-table-head px-3.5 py-2 sm:grid sm:grid-cols-[minmax(0,1.3fr)_minmax(0,1fr)_minmax(0,1.2fr)]',
                TABLE_HEADER
              )}
            >
              <span>{t('details.connections.columns.destination')}</span>
              <span>{t('details.connections.columns.rule')}</span>
              <span>{t('details.connections.columns.target')}</span>
            </div>

            <ul aria-labelledby={headingId} className='divide-y divide-border'>
              {detail.items.map((item) => {
                const rule = formatConnectionRule(item, t, tShared);
                const routeTone = toRouteKindTone(item.kind);

                return (
                  <li
                    key={item.id}
                    className='grid grid-cols-1 gap-x-4 gap-y-1 px-3.5 py-2.5 sm:grid-cols-[minmax(0,1.3fr)_minmax(0,1fr)_minmax(0,1.2fr)] sm:items-center'
                  >
                    <div className='flex min-w-0 flex-wrap items-baseline justify-between gap-x-2 sm:flex-col'>
                      <span
                        className='min-w-0 font-mono text-xs font-medium wrap-anywhere text-foreground'
                        title={item.destination}
                      >
                        {item.destination}
                      </span>
                      <span className='shrink-0 font-mono text-xs text-muted-foreground tabular-nums'>
                        {formatBytes(item.volume)}
                      </span>
                    </div>

                    <div className='min-w-0 text-xs'>
                      <span aria-hidden='true' className='text-muted-foreground sm:hidden'>
                        {t('details.connections.ruleLabel')}:{' '}
                      </span>
                      <span
                        className={cn(
                          'wrap-anywhere',
                          rule.unknown ? 'text-muted-foreground italic' : 'text-foreground'
                        )}
                      >
                        {rule.text}
                      </span>
                    </div>

                    <div className='flex min-w-0 flex-wrap items-baseline gap-x-2 gap-y-0.5 text-xs sm:flex-col sm:items-start'>
                      <span
                        className={cn(
                          item.outbound.kind === 'unknown'
                            ? 'text-muted-foreground italic'
                            : cn('font-mono font-medium', routeTone)
                        )}
                      >
                        {item.outbound.kind === 'outbound' && item.outbound.tag}
                        {item.outbound.kind === 'action' && item.outbound.action}
                        {item.outbound.kind === 'unknown' && t('details.unknown')}
                      </span>

                      {item.server.kind !== 'none' && (
                        <span
                          className={cn(
                            'min-w-0 wrap-anywhere',
                            item.server.kind === 'unknown'
                              ? 'text-muted-foreground italic'
                              : 'font-mono text-muted-foreground'
                          )}
                        >
                          {item.server.kind === 'server' && item.server.name}
                          {item.server.kind === 'direct' && t('details.connections.directServer')}
                          {item.server.kind === 'unknown' && t('details.unknown')}
                        </span>
                      )}
                    </div>
                  </li>
                );
              })}
            </ul>
          </div>

          {detail.hiddenCount > 0 && (
            <p className='text-xs text-muted-foreground'>
              {t('details.connections.more', { shown: detail.items.length, total: detail.totalCount })}
            </p>
          )}
        </div>
      )}
    </section>
  );
}
