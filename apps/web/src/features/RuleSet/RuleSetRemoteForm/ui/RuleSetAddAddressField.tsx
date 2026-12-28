import { useId } from 'react';
import { useFormContext, useFormState } from 'react-hook-form';
import { useTranslation } from 'react-i18next';

import { useConfigFieldMetadata } from '@entities/Config';
import { type RuleSetCatalog } from '@entities/RuleSet';
import { ConfigFieldHelp, Input, Label } from '@shared/ui';

import { RULE_SET_REMOTE_FORM_NS } from '../i18n/RuleSetRemoteForm.namespace.generated';
import { CUSTOM_PROVIDER } from '../model/RuleSetAdd.constants';
import { useSelectedList } from '../model/RuleSetAdd.selection';
import { type RuleSetRemoteFormModel } from '../model/RuleSetRemoteForm.schema';
import { RuleSetAddCategoryNotice } from './RuleSetAddCategoryNotice';
import { RuleSetAddMirrorField } from './RuleSetAddMirrorField';
import { RuleSetRemoteFieldError } from './RuleSetRemoteFieldError';

/**
 * Address and mirror. Shown in full: it shows exactly what will go into the
 * config, and hand editing switches the form to "own source", since the panel
 * may not guess a provider from a foreign address.
 */
export function RuleSetAddAddressField({ catalog }: { catalog: RuleSetCatalog }) {
  const { t } = useTranslation(RULE_SET_REMOTE_FORM_NS);
  const { control, register, setValue } = useFormContext<RuleSetRemoteFormModel>();
  const { errors } = useFormState({ control, name: 'url', exact: true });
  const error = errors.url;
  const list = useSelectedList(catalog);
  const metadata = useConfigFieldMetadata('rule-set', 'remote', 'url');
  const id = useId();
  const errorId = useId();

  return (
    <div className='flex flex-col gap-1.5'>
      <div className='flex items-center gap-1'>
        <Label htmlFor={id}>{metadata.label}</Label>
        <ConfigFieldHelp {...metadata} />
      </div>

      <Input
        id={id}
        placeholder={t('field.url.placeholder')}
        autoComplete='off'
        spellCheck={false}
        className='font-mono text-xs'
        aria-invalid={error !== undefined}
        aria-describedby={error === undefined ? undefined : errorId}
        {...register('url', {
          onChange: () => {
            setValue('providerId', CUSTOM_PROVIDER);
            setValue('mirrorId', '');
          },
        })}
      />
      <RuleSetRemoteFieldError id={errorId} message={error?.message} />

      {list !== null && list.mirrors.length > 1 && <RuleSetAddMirrorField list={list} />}

      <RuleSetAddCategoryNotice list={list} />
    </div>
  );
}
