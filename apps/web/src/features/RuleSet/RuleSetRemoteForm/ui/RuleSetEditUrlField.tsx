import { useId } from 'react';
import { Controller, useFormContext } from 'react-hook-form';

import { useConfigFieldMetadata } from '@entities/Config';
import { SECRET_MASK } from '@shared/lib/secretMask';
import { ConfigFieldHelp, Field, Label, SecretInput } from '@shared/ui';

import type { RuleSetEditModel } from '../model/RuleSetEdit.schema';
import { RuleSetRemoteFieldError } from './RuleSetRemoteFieldError';

export function RuleSetEditUrlField() {
  const { control } = useFormContext<RuleSetEditModel>();
  const metadata = useConfigFieldMetadata('rule-set', 'remote', 'url');
  const id = useId();
  const errorId = useId();

  return (
    <Controller
      control={control}
      name='url'
      render={({ field, fieldState }) => (
        <Field data-invalid={fieldState.invalid} className='gap-1.5'>
          <div className='flex min-h-6 items-center gap-2'>
            <Label htmlFor={id}>{metadata.label}</Label>
            <ConfigFieldHelp {...metadata} />
          </div>
          <SecretInput
            id={id}
            label={metadata.label}
            mask={SECRET_MASK.UrlCredentials}
            value={field.value ?? ''}
            aria-invalid={fieldState.invalid}
            aria-describedby={fieldState.invalid ? errorId : undefined}
            onBlur={field.onBlur}
            onValueChange={(value) => {
              field.onChange(value === '' ? null : value);
            }}
          />
          <RuleSetRemoteFieldError id={errorId} message={fieldState.error?.message} />
        </Field>
      )}
    />
  );
}
