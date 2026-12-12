import { useId } from 'react';
import { Controller, useFormContext } from 'react-hook-form';
import { useTranslation } from 'react-i18next';

import { useConfigFieldMetadata } from '@entities/Config';
import { ConfigFieldHelp, Input, Label } from '@shared/ui';

import { RULE_SET_REMOTE_FORM_NS } from '../i18n/RuleSetRemoteForm.namespace.generated';
import type { RuleSetRemoteFormModel } from '../model/RuleSetRemoteForm.schema';
import { RuleSetRemoteFieldError } from './RuleSetRemoteFieldError';

export function RuleSetRemoteInitialPathField() {
  const { t } = useTranslation(RULE_SET_REMOTE_FORM_NS);
  const { control } = useFormContext<RuleSetRemoteFormModel>();
  const metadata = useConfigFieldMetadata('rule-set', 'remote', 'initial_path');
  const id = useId();
  const errorId = useId();

  return (
    <Controller
      control={control}
      name='initialPath'
      render={({ field, fieldState }) => (
        <div className='flex min-w-0 flex-col gap-1.5'>
          <div className='flex items-center gap-1'>
            <Label htmlFor={id}>{metadata.label}</Label>
            <ConfigFieldHelp {...metadata} />
          </div>
          <Input
            ref={field.ref}
            id={id}
            value={field.value}
            onChange={field.onChange}
            onBlur={field.onBlur}
            placeholder={t('field.initialPath.placeholder')}
            autoComplete='off'
            spellCheck={false}
            className='font-mono'
            aria-invalid={fieldState.error !== undefined}
            aria-describedby={fieldState.error === undefined ? undefined : errorId}
          />
          <RuleSetRemoteFieldError id={errorId} message={fieldState.error?.message} />
        </div>
      )}
    />
  );
}
