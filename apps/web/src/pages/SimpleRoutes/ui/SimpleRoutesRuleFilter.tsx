import { useId, type Ref } from 'react';
import { useTranslation } from 'react-i18next';

import { RULE_TARGET } from '@entities/Rule';
import { cn } from '@shared/lib/utils';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@shared/ui';
import { toTargetTone } from '@widgets/Rule/RuleTable';

import { SIMPLE_ROUTES_NS } from '../i18n/SimpleRoutes.namespace.generated';
import type { SimpleRuleNavigation } from '../model/SimpleRoutes.links';

export function SimpleRoutesRuleFilter({
  tags,
  outbound,
  outboundTypes,
  onOutboundChange,
  triggerRef,
}: Pick<SimpleRuleNavigation, 'onOutboundChange'> & {
  tags: readonly string[];
  outbound?: string;
  outboundTypes: ReadonlyMap<string, string>;
  triggerRef: Ref<HTMLButtonElement>;
}) {
  const { t } = useTranslation(SIMPLE_ROUTES_NS);
  const valueId = useId();
  const items = [{ value: '', label: t('list.all') }, ...tags.map((tag) => ({ value: tag, label: tag }))];
  const active = outbound !== undefined;

  return (
    <Select
      items={items}
      value={outbound ?? ''}
      onValueChange={(value: string | null) => {
        onOutboundChange(value === '' ? undefined : (value ?? undefined));
      }}
    >
      <SelectTrigger
        ref={triggerRef}
        aria-label={t('list.filter')}
        aria-describedby={valueId}
        size='sm'
        className={cn(
          'max-w-full max-md:min-h-11 pointer-coarse:min-h-11',
          active
            ? 'border-selected-edge bg-selected text-foreground hover:bg-selected dark:border-selected-edge dark:bg-selected dark:hover:bg-selected'
            : 'border-dashed text-muted-foreground'
        )}
      >
        <SelectValue className='min-w-0'>
          {active ? (
            <>
              <span className='shrink-0 text-muted-foreground'>{t('list.columns.outbound')}</span>
              <span aria-hidden='true' className='shrink-0 text-muted-foreground'>
                ·
              </span>
              <span
                id={valueId}
                className={cn(
                  'min-w-0 truncate font-mono font-medium',
                  toTargetTone(RULE_TARGET.Outbound, outbound, outboundTypes)
                )}
              >
                {outbound}
              </span>
            </>
          ) : (
            <span id={valueId}>{t('list.all')}</span>
          )}
        </SelectValue>
      </SelectTrigger>
      <SelectContent align='start' className='max-w-[calc(100vw-2rem)] min-w-48'>
        <SelectItem value='' className='max-md:min-h-11 pointer-coarse:min-h-11'>
          {t('list.all')}
        </SelectItem>
        {tags.map((tag) => (
          <SelectItem key={tag} value={tag} className='max-md:min-h-11 pointer-coarse:min-h-11 [&>div]:min-w-0'>
            <span
              className={cn(
                'min-w-0 grow truncate font-mono font-medium',
                toTargetTone(RULE_TARGET.Outbound, tag, outboundTypes)
              )}
            >
              {tag}
            </span>
          </SelectItem>
        ))}
      </SelectContent>
    </Select>
  );
}
