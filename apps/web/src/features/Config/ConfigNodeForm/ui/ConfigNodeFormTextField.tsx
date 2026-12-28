import { useId } from 'react';
import { useFormContext } from 'react-hook-form';
import { useTranslation } from 'react-i18next';

import { Input } from '@shared/ui';

import { CONFIG_NODE_FORM_NS } from '../i18n/ConfigNodeForm.namespace.generated';
import { isUnset, UNSET, type ConfigNodeFormModel } from '../model';
import { errorText, useNodeFieldError } from './ConfigNodeForm.error';
import type { NodeFieldProps } from './ConfigNodeForm.field';
import { ConfigNodeFormFieldRow } from './ConfigNodeFormFieldRow';

export function ConfigNodeFormTextField({ name, placeholder }: NodeFieldProps & { placeholder?: string }) {
  const { t } = useTranslation(CONFIG_NODE_FORM_NS);
  const { register } = useFormContext<ConfigNodeFormModel>();
  const error = useNodeFieldError(name);
  const invalid = error !== undefined;
  const id = useId();
  const errorId = useId();

  return (
    <ConfigNodeFormFieldRow id={id} name={name} errorId={errorId} error={errorText(t, error)}>
      <Input
        id={id}
        placeholder={placeholder}
        autoComplete='off'
        spellCheck={false}
        className='font-mono text-xs'
        aria-invalid={invalid}
        aria-describedby={invalid ? errorId : undefined}
        {...register(name, {
          setValueAs: (value: unknown) => {
            if (isUnset(value) || value === '') return UNSET;

            return typeof value === 'string' || typeof value === 'number' ? String(value) : UNSET;
          },
        })}
      />
    </ConfigNodeFormFieldRow>
  );
}
