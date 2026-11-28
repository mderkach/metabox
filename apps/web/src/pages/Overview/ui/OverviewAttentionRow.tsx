import { useId } from 'react';
import { Trans, useTranslation } from 'react-i18next';

import { SHARED_NS } from '@shared/i18n';
import { cn } from '@shared/lib/utils';
import { Button } from '@shared/ui';

import { OVERVIEW_NS } from '../i18n/Overview.namespace.generated';
import { OVERVIEW_ATTENTION, type OverviewAttentionItem } from '../model/Overview.attention';
import { OverviewAttentionFailureCheck } from './OverviewAttentionFailureCheck';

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
  const { kind, ruleCount } = item;
  const markup = { name: <bdi className='font-mono' /> };

  if (kind === OVERVIEW_ATTENTION.Failed) {
    const examples = item.checks.slice(0, MAX_VISIBLE_SERVERS).map((check) => check.name);
    const names = new Intl.ListFormat(i18n.resolvedLanguage).format(examples);
    const hidden = item.checks.length - examples.length;
    const group = item.group;
    const allFailed = group !== undefined && item.checks.length === group.total;
    const partialGroup = group?.available === 0 ? 'attention.groupUnchecked' : 'attention.groupReplies';

    return (
      <li className='grid min-w-0 items-center gap-2.5 border-s border-s-signal-bad bg-signal-bad/5 px-4 py-2.5 sm:grid-cols-[minmax(0,1fr)_auto]'>
        <div className='min-w-0 space-y-1 wrap-anywhere'>
          <h3 id={titleId} className='text-sm font-semibold'>
            <Trans
              t={t}
              i18nKey='attention.failedTitle'
              count={item.checks.length}
              values={{ servers: names }}
              components={markup}
            />
            {hidden > 0 && (
              <span className='ms-2 text-xs font-normal text-muted-foreground'>
                {t('list.andMore', { ns: SHARED_NS, count: hidden })}
              </span>
            )}
          </h3>
          {group !== undefined && (
            <p className='text-xs text-muted-foreground'>
              <Trans
                t={t}
                i18nKey={allFailed ? 'attention.groupFailed' : partialGroup}
                values={{ group: group.name, available: group.available, total: group.total }}
                components={markup}
              />
            </p>
          )}
          {ruleCount > 0 && (
            <p className='text-xs text-muted-foreground'>{t('attention.rules', { count: ruleCount })}</p>
          )}
        </div>
        <OverviewAttentionFailureCheck checks={item.checks} descriptionId={titleId} />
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
        {ruleCount > 0 && <p className='text-xs text-muted-foreground'>{t('attention.rules', { count: ruleCount })}</p>}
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
        {peers.length > 0 ? t('attention.checkPeers', { group }) : t('attention.checkServer')}
      </Button>
    </li>
  );
}
