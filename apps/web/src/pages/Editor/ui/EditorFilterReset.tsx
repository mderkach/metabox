import { X } from 'lucide-react';
import { useTranslation } from 'react-i18next';

import { Button } from '@shared/ui';

import { EDITOR_NS } from '../i18n/Editor.namespace.generated';
import type { RuleFilterState } from '../lib/Editor.filter';

/** One-step toolbar reset when any facet or rule-set filter is active. */
export function EditorFilterReset({ filter, onReset }: { filter: RuleFilterState; onReset: () => void }) {
  const { t } = useTranslation(EDITOR_NS);
  const hasFilters =
    filter.query !== '' || filter.target.length > 0 || filter.device.length > 0 || filter.ruleSet !== null;

  if (!hasFilters) {
    return null;
  }

  return (
    <Button
      type='button'
      variant='ghost'
      size='sm'
      className='text-muted-foreground max-md:h-11 pointer-coarse:h-11'
      onClick={() => {
        filter.reset();
        onReset();
      }}
    >
      <X aria-hidden='true' />
      {t('filter.resetAll')}
    </Button>
  );
}
