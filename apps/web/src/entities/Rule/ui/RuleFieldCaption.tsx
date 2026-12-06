import { useTranslation } from 'react-i18next';

import { useConfigFieldMetadata } from '@entities/Config/@x/rule';
import { SHARED_NS } from '@shared/i18n';
import { ConfigFieldHelp } from '@shared/ui';

import { isNamedRuleMatcher } from '../model/Rule.constants';

export function RuleFieldCaption({ field, action, label }: { field: string; action?: string; label?: string }) {
  const { t } = useTranslation(SHARED_NS);
  const metadata = useConfigFieldMetadata('rule', action, field);
  const name = label ?? (action === undefined && isNamedRuleMatcher(field) ? t(`matcher.${field}`) : metadata.label);

  return (
    <span className='inline-flex min-w-0 items-center gap-0.5'>
      <span className='wrap-anywhere'>{name}</span>
      <ConfigFieldHelp {...metadata} label={name} compact />
    </span>
  );
}
