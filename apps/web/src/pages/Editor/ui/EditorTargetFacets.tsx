import { useCallback, useMemo } from 'react';
import { useTranslation } from 'react-i18next';

import { isNamedRuleAction, RULE_TARGET } from '@entities/Rule';
import { SHARED_NS } from '@shared/i18n';
import { cn } from '@shared/lib/utils';
import { FacetFilter, type FacetText, type FacetValue } from '@shared/ui';
import { toTargetTone } from '@widgets/Rule/RuleTable';

import { EDITOR_NS } from '../i18n/Editor.namespace.generated';
import type { RuleFilterState } from '../lib/Editor.filter';

/** Outbound facet: an action is named in words, an outbound by its tag in monospace and route color. */
export function EditorTargetFacets({
  filter,
  outboundTypes,
}: {
  filter: RuleFilterState;
  outboundTypes: ReadonlyMap<string, string>;
}) {
  const { t } = useTranslation(EDITOR_NS);
  const { targets, target, outboundOnly, setTarget } = filter;

  const values = useMemo<FacetValue[]>(
    () => targets.map((group) => ({ value: group.target, count: group.count })),
    [targets]
  );
  const targetKinds = useMemo(() => new Map(targets.map(({ target, kind }) => [target, kind])), [targets]);

  const describe = useCallback(
    (value: string): FacetText => {
      const kind = targetKinds.get(value);
      const isAction =
        kind === undefined
          ? !outboundOnly && !outboundTypes.has(value) && isNamedRuleAction(value)
          : kind === RULE_TARGET.Action;

      if (isAction) {
        return {
          label: isNamedRuleAction(value) ? t(`ruleAction.${value}`, { ns: SHARED_NS }) : value,
          detail: null,
          labelClassName: toTargetTone(RULE_TARGET.Action, value, outboundTypes),
        };
      }

      return {
        label: value,
        detail: null,
        labelClassName: cn('font-mono font-medium', toTargetTone(RULE_TARGET.Outbound, value, outboundTypes)),
      };
    },
    [outboundOnly, outboundTypes, t, targetKinds]
  );

  return (
    <FacetFilter
      label={t('targets.label')}
      values={values}
      selected={target}
      describe={describe}
      onSelectedChange={setTarget}
    />
  );
}
