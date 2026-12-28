import { useId } from 'react';
import { useFormContext } from 'react-hook-form';
import { useTranslation } from 'react-i18next';

import { Input } from '@shared/ui';

import { CONFIG_NODE_FORM_NS } from '../i18n/ConfigNodeForm.namespace.generated';
import { parseNumber, UNSET, type ConfigNodeFormModel } from '../model';
import { errorText, useNodeFieldError } from './ConfigNodeForm.error';
import type { NodeFieldProps } from './ConfigNodeForm.field';
import { ConfigNodeFormFieldRow } from './ConfigNodeFormFieldRow';

export function ConfigNodeFormNumberField({ name }: NodeFieldProps) {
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
        type='number'
        className='font-mono text-xs'
        aria-invalid={invalid}
        aria-describedby={invalid ? errorId : undefined}
        {...register(name, {
          setValueAs: (value: unknown) => {
            if (typeof value === 'number') return value;

            return typeof value === 'string' ? parseNumber(value) : UNSET;
          },
        })}
      />
    </ConfigNodeFormFieldRow>
  );
}
