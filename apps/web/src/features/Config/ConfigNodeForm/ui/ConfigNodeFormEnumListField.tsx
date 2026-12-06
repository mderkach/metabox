import { useId } from 'react';
import { Controller, useFormContext } from 'react-hook-form';
import { useTranslation } from 'react-i18next';

import { ConfigFieldHelp, ToggleGroup, ToggleGroupItem } from '@shared/ui';

import { CONFIG_NODE_FORM_NS } from '../i18n/ConfigNodeForm.namespace.generated';
import { packList, unpackList, type ConfigNodeFormModel } from '../model';
import { errorText } from './ConfigNodeForm.error';
import type { NodeFieldProps } from './ConfigNodeForm.field';
import { useNodeFieldMetadata } from './ConfigNodeForm.labels';
import { ConfigNodeFormDeprecatedBadge } from './ConfigNodeFormDeprecatedBadge';
import { ConfigNodeFormRemoveField } from './ConfigNodeFormRemoveField';

/** Set of enum values: each is turned on by its own button. */
export function ConfigNodeFormEnumListField({ field, name }: NodeFieldProps) {
  const { t } = useTranslation(CONFIG_NODE_FORM_NS);
  const metadata = useNodeFieldMetadata(name);
  const { control } = useFormContext<ConfigNodeFormModel>();
  const labelId = useId();
  const errorId = useId();
  const options = field.options ?? [];

  return (
    <Controller
      control={control}
      name={name}
      render={({ field: input, fieldState }) => (
        <div data-legacy-field={metadata.deprecated ? name : undefined} className='flex flex-col gap-1.5'>
          <div className='flex flex-wrap items-center gap-1.5'>
            <span id={labelId} className='text-sm font-medium'>
              {metadata.label}
            </span>
            {metadata.deprecated && <ConfigNodeFormDeprecatedBadge />}
            <ConfigFieldHelp {...metadata} />
          </div>
          <ToggleGroup
            multiple
            spacing={1}
            className='flex-wrap'
            aria-labelledby={labelId}
            aria-describedby={fieldState.invalid ? errorId : undefined}
            value={unpackList(input.value)}
            onValueChange={(next) => {
              // The order is the schema order, not the press order: otherwise
              // the same set would give different file text.
              input.onChange(
                packList(
                  options.filter((option) => next.includes(option)),
                  field.listable === true
                )
              );
            }}
          >
            {options.map((option) => (
              <ToggleGroupItem key={option} value={option} variant='outline' size='sm' className='font-mono text-xs'>
                {option}
              </ToggleGroupItem>
            ))}
          </ToggleGroup>
          {metadata.deprecated && <ConfigNodeFormRemoveField name={name} label={metadata.label} />}
          {fieldState.invalid && (
            <p id={errorId} role='alert' className='text-xs text-destructive'>
              {errorText(t, fieldState.error)}
            </p>
          )}
        </div>
      )}
    />
  );
}
