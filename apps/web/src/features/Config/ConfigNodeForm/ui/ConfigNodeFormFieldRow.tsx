import { type ReactNode } from 'react';

import { ConfigFieldHelp, Field, Label } from '@shared/ui';

import { useNodeFieldMetadata } from './ConfigNodeForm.labels';
import { ConfigNodeFormDeprecatedBadge } from './ConfigNodeFormDeprecatedBadge';
import { ConfigNodeFormRemoveField } from './ConfigNodeFormRemoveField';

/** Label, field and field error: a frame shared by value widgets. */
export function ConfigNodeFormFieldRow({
  id,
  name,
  errorId,
  error,
  children,
  aside = null,
}: {
  id: string;
  name: string;
  errorId: string;
  error: string | null;
  children: ReactNode;
  aside?: ReactNode;
}) {
  const metadata = useNodeFieldMetadata(name);
  const deprecatedId = metadata.deprecated ? id + '-deprecated' : undefined;

  return (
    <Field
      data-invalid={error !== null}
      data-node-field={name}
      data-legacy-field={metadata.deprecated ? name : undefined}
      aria-describedby={deprecatedId}
      className='gap-1.5'
    >
      <div className='flex min-h-6 items-center gap-1'>
        <div className='flex min-w-0 flex-wrap items-center gap-1.5'>
          <Label htmlFor={id} className='min-w-0'>
            {metadata.label}
          </Label>
          {metadata.deprecated && <ConfigNodeFormDeprecatedBadge id={deprecatedId} />}
        </div>
        <ConfigFieldHelp {...metadata} />
        {aside}
      </div>
      {metadata.deprecated ? (
        <div className='flex items-start gap-2'>
          <div className='flex min-w-0 grow flex-col gap-1.5'>{children}</div>
          <ConfigNodeFormRemoveField name={name} label={metadata.label} />
        </div>
      ) : (
        children
      )}
      {error !== null && (
        <p id={errorId} role='alert' className='text-xs text-destructive'>
          {error}
        </p>
      )}
    </Field>
  );
}
