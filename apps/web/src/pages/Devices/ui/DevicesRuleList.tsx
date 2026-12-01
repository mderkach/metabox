import { useId } from 'react';
import { useTranslation } from 'react-i18next';

import { DEVICE_RULE_MATCH, RULE_TARGET, ruleActionLabel, useRuleTitle } from '@entities/Rule';
import { SHARED_NS } from '@shared/i18n';
import { cn } from '@shared/lib/utils';
import {
  Badge,
  CARD_TITLE,
  EMPTY_INLINE,
  Empty,
  EmptyDescription,
  EmptyHeader,
  EmptyTitle,
  PENDING_REVEAL,
  SkeletonRows,
} from '@shared/ui';

import { DEVICES_NS } from '../i18n/Devices.namespace.generated';
import { toRuleTargetTone, type DeviceRulesDetail } from '../model/Devices.details';

export function DevicesRuleList({
  detail,
  outboundTypes,
}: {
  detail: DeviceRulesDetail;
  outboundTypes: ReadonlyMap<string, string>;
}) {
  const headingId = useId();
  const { t } = useTranslation(DEVICES_NS);
  const { t: tShared } = useTranslation(SHARED_NS);
  const { subject: subjectOf } = useRuleTitle();

  return (
    <section aria-labelledby={headingId} className='flex min-w-0 flex-col gap-2.5'>
      <div className='flex flex-wrap items-baseline justify-between gap-2'>
        <h4 id={headingId} className={CARD_TITLE}>
          {t('details.rules.title')}
        </h4>
        {detail.kind === 'ready' && <p className='text-xs text-muted-foreground'>{t('details.rules.orderHint')}</p>}
      </div>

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
          {t('details.rules.unavailable')}
        </p>
      )}

      {detail.kind === 'empty' && (
        <Empty className={cn('rounded-none border-0 border-t border-solid border-border', EMPTY_INLINE)}>
          <EmptyHeader>
            <EmptyTitle>{t('details.rules.emptyTitle')}</EmptyTitle>
            <EmptyDescription>
              {detail.removedCount > 0
                ? t('details.rules.emptyDraftRemoved', { count: detail.removedCount })
                : t('details.rules.emptyDescription')}
            </EmptyDescription>
          </EmptyHeader>
        </Empty>
      )}

      {detail.kind === 'ready' && (
        <div className='flex flex-col gap-3'>
          {detail.removedCount > 0 && (
            <p className='text-xs text-muted-foreground'>
              {t('details.rules.draftRemovedNote', { count: detail.removedCount })}
            </p>
          )}

          {detail.matched.length > 0 && (
            <ol aria-labelledby={headingId} className='divide-y divide-border/70 border-t border-border/70'>
              {detail.matched.map(({ rule, match, edited }) => {
                const targetLabel = ruleActionLabel(rule, tShared) ?? (rule.target || t('details.unknown'));
                const tone = toRuleTargetTone(rule.targetKind, rule.target, outboundTypes);
                const ruleSubject = subjectOf(rule);

                return (
                  <li key={rule.id} className='flex flex-wrap items-center justify-between gap-x-3 gap-y-1.5 py-2'>
                    <div className='flex min-w-0 items-baseline gap-2'>
                      <span className='shrink-0 font-mono text-xs text-muted-foreground tabular-nums'>
                        #{rule.index}
                      </span>
                      <span className='min-w-0 truncate text-sm font-medium text-foreground' title={ruleSubject}>
                        {ruleSubject}
                      </span>
                    </div>

                    <div className='flex flex-wrap items-center gap-1.5'>
                      <span
                        className={cn(
                          'text-xs font-medium',
                          rule.targetKind === RULE_TARGET.Outbound && 'font-mono',
                          tone
                        )}
                      >
                        {targetLabel}
                      </span>
                      {match === DEVICE_RULE_MATCH.Shared && (
                        <Badge variant='outline'>{t('details.rules.sharedBadge')}</Badge>
                      )}
                      {edited && <Badge variant='secondary'>{t('details.rules.draftBadge')}</Badge>}
                    </div>
                  </li>
                );
              })}
            </ol>
          )}

          {detail.unknown.length > 0 && (
            <div className='flex flex-col gap-1.5 border-t border-border/70 pt-2.5'>
              <p className='text-xs font-medium text-foreground'>{t('details.rules.unknownHeading')}</p>
              <p className='text-xs text-muted-foreground'>{t('details.rules.unknownHint')}</p>
              <ul className='mt-1 flex flex-col gap-1'>
                {detail.unknown.map(({ rule, edited }) => {
                  const targetLabel = ruleActionLabel(rule, tShared) ?? (rule.target || t('details.unknown'));
                  const ruleSubject = subjectOf(rule);

                  return (
                    <li key={rule.id} className='flex flex-wrap items-center justify-between gap-2 text-xs'>
                      <span className='min-w-0 truncate text-foreground' title={ruleSubject}>
                        <span className='mr-1.5 font-mono text-muted-foreground tabular-nums'>#{rule.index}</span>
                        {ruleSubject}
                      </span>
                      <span className='flex items-center gap-1.5'>
                        <span
                          className={cn(
                            'text-muted-foreground',
                            rule.targetKind === RULE_TARGET.Outbound && 'font-mono'
                          )}
                        >
                          {targetLabel}
                        </span>
                        <Badge variant='outline'>{t('details.unknown')}</Badge>
                        {edited && <Badge variant='secondary'>{t('details.rules.draftBadge')}</Badge>}
                      </span>
                    </li>
                  );
                })}
              </ul>
            </div>
          )}
        </div>
      )}
    </section>
  );
}
