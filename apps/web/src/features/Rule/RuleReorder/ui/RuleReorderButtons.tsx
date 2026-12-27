import { useTranslation } from 'react-i18next';

import { showQueryError } from '@shared/api';
import { ReorderButtons } from '@shared/ui';

import { RULE_REORDER_NS } from '../i18n/RuleReorder.namespace.generated';
import { moveRouteRule, type RuleMovePolicy } from '../model/RuleReorder.move';

/**
 * Moves a rule by one position in the full `route.rules` array (not just filtered rows) as one
 * atomic store edit. Shifts focus to the sibling button when hitting an edge so focus does not drop to `body`.
 */
export function RuleReorderButtons({
  text,
  index,
  total,
  onMoved,
  allowMove,
}: {
  text: string | null;
  /** Rule number, from one. */
  index: number;
  /** `route.rules` length, not the selected list's. */
  total: number;
  /** The number the rule moved to. */
  onMoved?: (index: number) => void;
  /** A restricted view may refuse crossing an imported or overlapping rule. */
  allowMove?: RuleMovePolicy;
}) {
  const { t } = useTranslation(RULE_REORDER_NS);
  function move(target: number) {
    const result = moveRouteRule(text, index, target, allowMove);
    if (result === 'failed') showQueryError({ showError: true, errorMessageKey: 'toast.rule.reorder.failed' }, null);
    if (result !== 'moved') return false;
    onMoved?.(target);
    return true;
  }

  return (
    <ReorderButtons
      index={index}
      first={1}
      last={total}
      upLabel={t('up', { index })}
      downLabel={t('down', { index })}
      onMove={move}
    />
  );
}
