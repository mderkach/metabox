import { Fragment } from 'react';
import { useTranslation } from 'react-i18next';

import { RuleFieldCaption } from '@entities/Rule/@x/connection';
import { SHARED_NS } from '@shared/i18n';

import { toRuleTextParts } from '../model/Connection.rule';

export function ConnectionRuleText({ rule }: { rule: string }) {
  const { t } = useTranslation(SHARED_NS);

  if (rule === '') return <>{t('rule.unconditional')}</>;

  return (
    <>
      {toRuleTextParts(rule).map((part, index) => (
        <Fragment key={index}>
          {index > 0 && ', '}
          {part.key === null ? (
            part.text
          ) : (
            <span>
              <RuleFieldCaption field={part.key} /> {part.text}
            </span>
          )}
        </Fragment>
      ))}
    </>
  );
}
