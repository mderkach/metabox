import { ArrowRight } from 'lucide-react';
import { memo, useRef, useState } from 'react';
import { useTranslation } from 'react-i18next';

import { RuleFieldCaption, ruleActionLabel, type RuleRow as RuleRowModel } from '@entities/Rule';
import { SHARED_NS } from '@shared/i18n';
import { ROW_FOCUS } from '@shared/lib/rowFocus';
import { cn } from '@shared/lib/utils';
import { Badge, Tooltip, TooltipContent, TooltipTrigger } from '@shared/ui';

import { RULE_TABLE_NS } from '../i18n/RuleTable.namespace.generated';
import { isTruncated } from '../lib/RuleTable.truncation';
import { type RuleHitCell } from '../model';
import { RULE_COLUMN } from './RuleColumns';
import { RuleGroupChips } from './RuleGroupChips';
import { RuleHitValue } from './RuleHitValue';
import { RuleMatcherChip } from './RuleMatcherChip';
import { toTargetTone } from './RuleTargetTone';

/**
 * The select button takes the whole row while staying inside its cell:
 * a screen reader parses the row by cells, while with a mouse the rule is selected anywhere in
 * it, and the number is too small a target.
 */
const SELECT_CLASS =
  'rounded-sm after:absolute after:inset-0 focus-visible:ring-3 focus-visible:ring-ring/50 focus-visible:outline-none';

function RuleRowProto({
  rule,
  title,
  rowIndex,
  selected,
  expandedId,
  edited,
  hits,
  outboundTypes,
  onSelect,
}: {
  rule: RuleRowModel;
  /** The rule name, or its label derived from the content: the row name for a screen reader. */
  title: string;
  rowIndex: number;
  selected: boolean;
  /** ID of the inline expansion region controlled by this row when open. */
  expandedId?: string;
  /** The rule is absent from the applied config: it is new or changed in the draft. */
  edited: boolean;
  /** `undefined` means there is no column. */
  hits: RuleHitCell | undefined;
  /** Outbound type by tag: the outbound is colored by it. */
  outboundTypes: ReadonlyMap<string, string>;
  onSelect: (id: string) => void;
}) {
  const { t, i18n } = useTranslation(RULE_TABLE_NS);
  const { t: tShared } = useTranslation(SHARED_NS);
  const actionName = ruleActionLabel(rule, tShared);
  const label = t('row.label', { title, index: rule.index });
  const targetRef = useRef<HTMLSpanElement>(null);
  const [hint, setHint] = useState(false);

  return (
    <div
      role='row'
      aria-rowindex={rowIndex}
      className={cn(
        RULE_COLUMN.Row,
        'border-b border-border transition-colors motion-reduce:transition-none',
        !selected && 'hover:bg-row-hover',
        selected && 'bg-selected before:absolute before:inset-y-0 before:left-0 before:w-0.5 before:bg-selected-edge'
      )}
    >
      <span role='cell' className={cn(RULE_COLUMN.Index, 'font-mono text-xs text-muted-foreground')}>
        {/* The button covers the row, and the `title` of a truncated outbound under it would not
            show. The full outbound is the button's own tooltip and only on
            truncation: for a screen reader it is already named in the button name. The tooltip follows
            the cursor horizontally, because its anchor is the button, and
            it spans the whole row. */}
        <Tooltip
          open={hint}
          trackCursorAxis='x'
          onOpenChange={(open) => {
            setHint(open && isTruncated(targetRef.current));
          }}
        >
          <TooltipTrigger
            type='button'
            {...ROW_FOCUS}
            data-rule-id={rule.id}
            aria-expanded={expandedId !== undefined ? selected : undefined}
            aria-controls={selected ? expandedId : undefined}
            // The button spans the row, so its name is the row name. The number
            // alone is not enough: it overlaps the content, and the rule sounds like
            // "Rule 4", without its name, condition and outbound.
            aria-label={edited ? `${label}, ${t('row.edited')}` : label}
            onClick={() => {
              onSelect(rule.id);
            }}
            className={SELECT_CLASS}
          >
            {rule.index}
          </TooltipTrigger>
          <TooltipContent>{rule.target}</TooltipContent>
        </Tooltip>
        {edited && (
          <span
            aria-hidden='true'
            className='absolute top-1/2 left-1.5 size-1.5 -translate-y-1/2 rounded-full bg-primary'
          />
        )}
      </span>

      <span role='cell' className={RULE_COLUMN.Conditions}>
        {rule.name !== null && <span className='w-full truncate text-sm font-medium'>{rule.name}</span>}

        {rule.isCatchAll &&
          (rule.recognized ? (
            <span className='text-sm text-muted-foreground'>{t('row.unconditional')}</span>
          ) : (
            <span className='text-sm text-muted-foreground'>{t('row.unknown')}</span>
          ))}

        {!rule.recognized && (
          <Badge variant='outline' className='shrink-0'>
            {t('rule.uncovered', { ns: SHARED_NS })}
          </Badge>
        )}

        {rule.invert && rule.group === null && (
          <span className='shrink-0 text-xs text-muted-foreground'>{t('group.invert')}</span>
        )}

        {rule.matchers.map((matcher) => (
          <RuleMatcherChip key={matcher.key} matcher={matcher} />
        ))}

        {rule.group !== null && <RuleGroupChips group={rule.group} />}
      </span>

      <span role='cell' className={RULE_COLUMN.TargetGroup}>
        <ArrowRight className={cn(RULE_COLUMN.Arrow, 'text-muted-foreground')} />

        <span ref={targetRef} className={cn(RULE_COLUMN.Target, 'flex min-w-0 flex-col font-mono text-sm font-medium')}>
          <span
            className={cn(
              'truncate',
              actionName !== null && 'font-sans',
              toTargetTone(rule.targetKind, rule.target, outboundTypes)
            )}
          >
            {actionName ?? rule.target}
          </span>
          {rule.targetDetail !== null && (
            <span className='flex flex-wrap items-center gap-x-2 font-sans text-xs font-normal text-muted-foreground'>
              {rule.targetDetail.map((option) => (
                <span key={option.key} className='inline-flex min-w-0 items-center gap-1'>
                  <RuleFieldCaption field={option.key} action={rule.target} />
                  <span className='font-mono wrap-anywhere'>{option.values.join(', ')}</span>
                </span>
              ))}
            </span>
          )}
        </span>
      </span>

      {hits !== undefined && (
        <span role='cell' className={cn(RULE_COLUMN.Hits, 'font-mono text-xs text-muted-foreground tabular-nums')}>
          <RuleHitValue hits={hits} language={i18n.language} />
        </span>
      )}
    </div>
  );
}

export const RuleRow = memo(RuleRowProto);
