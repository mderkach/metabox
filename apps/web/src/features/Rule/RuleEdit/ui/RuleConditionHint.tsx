import type { ParseKeys } from 'i18next';
import type { ComponentType } from 'react';
import { useTranslation } from 'react-i18next';

import { RULE_EDIT_NS } from '../i18n/RuleEdit.namespace.generated';

/** What a condition field says under itself: the input hint or the error in its place, then the field's own helper. */
export function RuleConditionHint({
  id,
  domain,
  error,
  helper: Helper,
}: {
  id: string;
  domain: boolean;
  error: ParseKeys<typeof RULE_EDIT_NS> | undefined;
  helper: ComponentType | undefined;
}) {
  const { t } = useTranslation(RULE_EDIT_NS);

  return (
    <>
      {error === undefined ? (
        <p key='hint' id={id} className='text-xs text-muted-foreground'>
          {t(domain ? 'field.conditions.domainHint' : 'field.conditions.hint')}
        </p>
      ) : (
        <p key='error' id={id} role='alert' className='text-xs text-destructive'>
          {t(error)}
        </p>
      )}
      {Helper !== undefined && <Helper />}
    </>
  );
}
