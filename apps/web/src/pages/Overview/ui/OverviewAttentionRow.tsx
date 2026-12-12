import { useId } from 'react';
import { Trans, useTranslation } from 'react-i18next';

import { SHARED_NS } from '@shared/i18n';
import { formatList } from '@shared/lib/format';
import { cn } from '@shared/lib/utils';
import { Button } from '@shared/ui';

import { OVERVIEW_NS } from '../i18n/Overview.namespace.generated';
import { OVERVIEW_ATTENTION, type OverviewAttentionItem } from '../model/Overview.attention';
import { OverviewAttentionFailureAction } from './OverviewAttentionFailureAction';
import { OverviewAttentionRules } from './OverviewAttentionRules';

const MAX_VISIBLE_SERVERS = 4;

export function OverviewAttentionRow({
  item,
  probesPending,
  onTest,
}: {
  item: OverviewAttentionItem;
  probesPending: boolean;
  onTest: (tags: readonly string[]) => Promise<void>;
}) {
  const { t, i18n } = useTranslation(OVERVIEW_NS);
  const titleId = useId();
  const { kind } = item;
  const markup = { name: <bdi className='font-mono' /> };

  if (kind === OVERVIEW_ATTENTION.Failed) {
    const examples = item.checks.slice(0, MAX_VISIBLE_SERVERS).map((check) => check.name);
    const hidden = item.checks.length - examples.length;
    const names = hidden > 0 ? examples.join(', ') : formatList(examples, i18n.resolvedLanguage);
    const group = item.group;
    const allFailed = group !== undefined && item.checks.length === group.total;
    const manualOutage = allFailed && item.selector === group.tag;
    const outageKey = manualOutage ? 'attention.manualGroupFailed' : 'attention.groupFailed';
    const partialGroup = group?.available === 0 ? 'attention.groupUnchecked' : 'attention.groupReplies';

    return (
      <li className='grid min-w-0 items-center gap-2.5 border-s border-s-signal-bad bg-signal-bad/5 px-4 py-2.5 sm:grid-cols-[minmax(0,1fr)_fit-content(45%)]'>
        <div className='min-w-0 space-y-1 wrap-anywhere'>
          <h3 id={titleId} className='text-sm font-semibold'>
            <Trans
              t={t}
              i18nKey={hidden > 0 ? 'attention.failedMore' : 'attention.failedTitle'}
              count={item.checks.length}
              values={{ servers: names, more: t('list.andMore', { ns: SHARED_NS, count: hidden }) }}
              components={{ ...markup, more: <span className='text-xs font-normal text-muted-foreground' /> }}
            />
          </h3>
          {group !== undefined && (
            <p className='text-xs text-muted-foreground'>
              <Trans
                t={t}
                i18nKey={allFailed ? outageKey : partialGroup}
                values={{ group: group.name, available: group.available, total: group.total }}
                components={markup}
              />
            </p>
          )}
          {item.selector !== undefined && !manualOutage && (
            <p className='text-xs text-muted-foreground'>
              <Trans t={t} i18nKey='attention.manualChoice' values={{ group: item.selector }} components={markup} />
            </p>
          )}
          <OverviewAttentionRules rules={item.rules} blocked={item.blocked} />
        </div>
        <OverviewAttentionFailureAction
          item={item}
          descriptionId={titleId}
          probesPending={probesPending}
          onTest={onTest}
        />
      </li>
    );
  }

  const peers = kind === OVERVIEW_ATTENTION.Slow ? item.peers : [];
  const group = kind === OVERVIEW_ATTENTION.Slow ? item.group : undefined;
  let key: 'attention.unmeasuredTitle' | 'attention.ceilingTitle' | 'attention.slowTitle' = 'attention.unmeasuredTitle';
  if (kind === OVERVIEW_ATTENTION.Slow) {
    key = item.aboveCeiling ? 'attention.ceilingTitle' : 'attention.slowTitle';
  }

  return (
    <li
      className={cn(
        'grid min-w-0 items-center gap-2.5 border-s px-4 py-2.5 sm:grid-cols-[minmax(0,1fr)_fit-content(45%)]',
        kind === OVERVIEW_ATTENTION.Slow ? 'border-s-signal-warn bg-signal-warn/5' : 'border-s-border'
      )}
    >
      <div className='min-w-0 space-y-1 wrap-anywhere'>
        <h3 id={titleId} className='text-sm font-semibold'>
          <Trans t={t} i18nKey={key} values={{ server: item.server }} components={markup} />
        </h3>
        {kind === OVERVIEW_ATTENTION.Slow && (
          <p className='text-xs text-muted-foreground'>
            {group !== undefined && (
              <>
                <Trans t={t} i18nKey='attention.selectedBy' values={{ group }} components={markup} />{' '}
              </>
            )}
            {item.usual === null
              ? t('attention.slowWithoutNorm', { delay: item.delay })
              : t('attention.slowWithNorm', { delay: item.delay, usual: item.usual })}
          </p>
        )}
        {kind === OVERVIEW_ATTENTION.Slow && item.tolerance !== undefined && peers.length > 0 && (
          <p className='max-w-sm text-xs text-muted-foreground'>
            {t(item.withinTolerance ? 'attention.withinTolerance' : 'attention.tolerance', {
              tolerance: item.tolerance,
            })}
          </p>
        )}
        {kind === OVERVIEW_ATTENTION.Unmeasured && (
          <p className='text-xs text-muted-foreground'>{t('attention.delayUnknown')}</p>
        )}
        <OverviewAttentionRules rules={item.rules} />
      </div>
      <Button
        type='button'
        variant='outline'
        size='sm'
        aria-disabled={probesPending}
        aria-describedby={titleId}
        className='h-auto min-h-7 max-w-full wrap-anywhere whitespace-normal aria-disabled:opacity-50 max-sm:w-full pointer-coarse:min-h-11'
        onClick={() => {
          if (!probesPending) void onTest(peers.length > 0 ? peers : [item.serverTag]);
        }}
      >
        {peers.length > 0 ? t('attention.checkPeers', { group }) : t('attention.checkServer', { server: item.server })}
      </Button>
    </li>
  );
}
