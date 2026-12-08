import { Link } from '@tanstack/react-router';
import { useRef } from 'react';
import { useTranslation } from 'react-i18next';

import { SHARED_NS } from '@shared/i18n';
import { cn } from '@shared/lib/utils';
import { Button, Popover, PopoverContent, PopoverTitle, PopoverTrigger } from '@shared/ui';

import { OVERVIEW_NS } from '../i18n/Overview.namespace.generated';
import type { OverviewLinks } from '../model/Overview.links';
import type { OverviewOutbound } from '../model/Overview.outbounds';
import { OverviewRuleLabel } from './OverviewRuleLabel';

const PREVIEW_RULES = 3;

export function OverviewOutboundRules({
  row,
  quiet,
  links,
  simpleAvailable,
}: {
  row: Pick<OverviewOutbound, 'final' | 'name' | 'rules'>;
  quiet: boolean;
  links: Pick<OverviewLinks, 'rules' | 'ruleSet'>;
  simpleAvailable: boolean;
}) {
  const { t } = useTranslation(OVERVIEW_NS);
  const remaining = row.rules.slice(PREVIEW_RULES);
  const triggerRef = useRef<HTMLButtonElement>(null);
  const fallbackRule = row.final ? row.rules.at(0) : undefined;
  const more = t('outbounds.moreRules', { count: remaining.length });
  const total = t('outbounds.ruleCount', { count: row.rules.length });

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
                  'max-w-full min-w-0 rounded-md border border-border bg-muted px-2 py-0.5 text-xs wrap-anywhere',
                  !rule.named && 'font-mono',
                  (!rule.named || quiet) && 'text-muted-foreground'
                )}
              >
                <OverviewRuleLabel rule={rule} ruleSetLink={links.ruleSet} />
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
                          <OverviewRuleLabel rule={rule} ruleSetLink={links.ruleSet} />
                        </li>
                      ))}
                    </ul>
                  </PopoverContent>
                </Popover>
              </li>
            )}
          </ul>
          <p className='text-xs text-muted-foreground'>
            <Link
              {...links.rules(row.name.tag, simpleAvailable)}
              aria-label={t('links.rules', { total, outbound: row.name.label ?? row.name.tag })}
              className='inline-flex items-center rounded-sm underline-offset-2 hover:underline focus-visible:ring-3 focus-visible:ring-ring/50 focus-visible:outline-none pointer-coarse:min-h-11'
            >
              {total}
            </Link>
          </p>
        </>
      )}
    </div>
  );
}
