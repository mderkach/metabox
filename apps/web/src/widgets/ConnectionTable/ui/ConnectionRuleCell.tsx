import { useTranslation } from 'react-i18next';

import { ConnectionRuleText, toRuleTextParts } from '@entities/Connection';
import { isNamedRuleMatcher } from '@entities/Rule';
import { SHARED_NS } from '@shared/i18n';

import type { ConnectionCellProps } from './ConnectionColumns';

export function ConnectionRuleCell({ connection }: ConnectionCellProps) {
  const { t } = useTranslation(SHARED_NS);
  const title =
    connection.rule === ''
      ? t('rule.unconditional')
      : toRuleTextParts(connection.rule)
          .map((part) => {
            if (part.key === null) return part.text;
            const label = isNamedRuleMatcher(part.key) ? t(`matcher.${part.key}`) : part.key;

            return `${label} ${part.text}`.trim();
          })
          .join(', ');

  return (
    <span className='block truncate text-xs' title={title}>
      <ConnectionRuleText rule={connection.rule} />
    </span>
  );
}
