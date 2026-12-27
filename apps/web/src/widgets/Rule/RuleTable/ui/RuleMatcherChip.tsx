import { memo } from 'react';
import { useTranslation } from 'react-i18next';

import { RuleFieldCaption, type RuleMatcher } from '@entities/Rule';
import { SHARED_NS } from '@shared/i18n';

import { RULE_TABLE_NS } from '../i18n/RuleTable.namespace.generated';

/** How many condition values are shown before folding into "and N more". */
const VISIBLE_VALUES = 2;

function RuleMatcherChipProto({ matcher }: { matcher: RuleMatcher }) {
  const { t } = useTranslation(RULE_TABLE_NS);
  const shown = matcher.values.slice(0, VISIBLE_VALUES);
  const hidden = matcher.values.length - shown.length;

  return (
    <span className='inline-flex h-6 shrink-0 items-center gap-1.5 rounded-md border border-transparent bg-muted pr-2 pl-1.5 text-xs forced-colors:border-[CanvasText]'>
      <span className='text-muted-foreground'>
        <RuleFieldCaption field={matcher.key} />
      </span>
      {shown.map((value) => (
        <span key={value} className='font-mono font-medium'>
          {value}
        </span>
      ))}
      {hidden > 0 && (
        <span className='text-muted-foreground'>{t('list.andMore', { ns: SHARED_NS, count: hidden })}</span>
      )}
    </span>
  );
}

export const RuleMatcherChip = memo(RuleMatcherChipProto);
