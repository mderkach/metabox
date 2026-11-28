import { useId, type Ref } from 'react';
import { useTranslation } from 'react-i18next';

import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@shared/ui';

import { SIMPLE_ROUTES_NS } from '../i18n/SimpleRoutes.namespace.generated';
import type { SimpleRuleNavigation } from '../model/SimpleRoutes.links';

export function SimpleRoutesRuleFilter({
  tags,
  outbound,
  onOutboundChange,
  triggerRef,
}: Pick<SimpleRuleNavigation, 'onOutboundChange'> & {
  tags: readonly string[];
  outbound?: string;
  triggerRef: Ref<HTMLButtonElement>;
}) {
  const { t } = useTranslation(SIMPLE_ROUTES_NS);
  const labelId = useId();
  const valueId = useId();
  const items = [{ value: '', label: t('list.all') }, ...tags.map((tag) => ({ value: tag, label: tag }))];

  return (
    <Select
      items={items}
      value={outbound ?? ''}
      onValueChange={(value: string | null) => {
        onOutboundChange(value === '' ? undefined : (value ?? undefined));
      }}
    >
      <span id={labelId} className='sr-only'>
        {t('list.filter')}
      </span>
      <SelectTrigger
        ref={triggerRef}
        aria-labelledby={`${labelId} ${valueId}`}
        size='sm'
        className='max-w-full max-md:min-h-11 pointer-coarse:min-h-11'
      >
        <SelectValue id={valueId} />
      </SelectTrigger>
      <SelectContent>
        {items.map(({ value, label }) => (
          <SelectItem key={value} value={value}>
            {label}
          </SelectItem>
        ))}
      </SelectContent>
    </Select>
  );
}
