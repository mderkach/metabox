import { useRef } from 'react';
import { useTranslation } from 'react-i18next';

import { SHARED_NS } from '@shared/i18n';
import { cn } from '@shared/lib/utils';
import { Button, Popover, PopoverContent, PopoverTitle, PopoverTrigger } from '@shared/ui';

import { OVERVIEW_NS } from '../i18n/Overview.namespace.generated';
import type { OverviewOutbound, OverviewRulePreview } from '../model/Overview.outbounds';

const PREVIEW_RULES = 3;

export function OverviewOutboundRules({
  row,
  quiet,
}: {
  row: Pick<OverviewOutbound, 'final' | 'rules'>;
  quiet: boolean;
}) {
  const { t } = useTranslation(OVERVIEW_NS);
  const remaining = row.rules.slice(PREVIEW_RULES);
  const triggerRef = useRef<HTMLButtonElement>(null);
  const fallbackRule = row.final ? row.rules.at(0) : undefined;
  const more = t('outbounds.moreRules', { count: remaining.length });
  const label = (rule: OverviewRulePreview) =>
    rule.mode ? t('outbounds.modeRule', { mode: rule.caption }) : rule.caption;

  return (
    <div role='cell' className='col-span-full min-w-0 space-y-1 lg:col-span-1'>
      {row.final ? (
        <>
          <p className='text-sm font-medium'>{t('outbounds.final')}</p>
          <p className='text-xs text-muted-foreground'>
            {t(fallbackRule === undefined ? 'outbounds.defaultRule' : 'outbounds.unconditionalRule')}
          </p>
          {fallbackRule?.named === true && <p className='text-xs wrap-anywhere'>{fallbackRule.caption}</p>}
        </>
      ) : (
        <>
          <ul className='flex min-w-0 flex-wrap items-baseline gap-1'>
            {row.rules.slice(0, PREVIEW_RULES).map((rule) => (
              <li
                key={rule.id}
                className={cn(
                  'max-w-full min-w-0 rounded-xl bg-muted px-2 py-0.5 text-xs wrap-anywhere',
                  !rule.named && 'font-mono',
                  (!rule.named || quiet) && 'text-muted-foreground'
                )}
              >
                {label(rule)}
              </li>
            ))}
            {remaining.length > 0 && (
              <li className='max-w-full'>
                <Popover>
                  <PopoverTrigger
                    ref={triggerRef}
                    aria-label={more}
                    render={
                      <Button
                        type='button'
                        variant='link'
                        size='xs'
                        className='h-auto max-w-full px-1 py-0 text-xs font-normal whitespace-normal pointer-coarse:min-h-11'
                      />
                    }
                  >
                    {t('list.andMore', { ns: SHARED_NS, count: remaining.length })}
                  </PopoverTrigger>
                  <PopoverContent
                    align='start'
                    finalFocus={(interaction) => (interaction === 'keyboard' ? triggerRef.current : false)}
                    className='max-h-(--available-height) max-w-[calc(100vw-2rem)] overflow-y-auto in-data-anchor-hidden:invisible motion-reduce:animate-none!'
                  >
                    <PopoverTitle>{more}</PopoverTitle>
                    <ul className='space-y-1 text-xs wrap-anywhere'>
                      {remaining.map((rule) => (
                        <li key={rule.id} className={cn(!rule.named && 'font-mono')}>
                          {label(rule)}
                        </li>
                      ))}
                    </ul>
                  </PopoverContent>
                </Popover>
              </li>
            )}
          </ul>
          <p className='text-xs text-muted-foreground'>{t('outbounds.ruleCount', { count: row.rules.length })}</p>
        </>
      )}
    </div>
  );
}
