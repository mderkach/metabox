import { useId } from 'react';
import { useFormContext, useFormState } from 'react-hook-form';
import { useTranslation } from 'react-i18next';

import { cn } from '@shared/lib/utils';
import { Input } from '@shared/ui';

import { AUTH_PASSWORD_NS } from '../i18n/AuthPassword.namespace.generated';
import { PASSWORD_LIMIT, type AuthPasswordModel } from '../model';
import { FIELD_ERROR_KEY } from './AuthPassword.error';

export function AuthPasswordField({
  name,
  label,
  hint,
  autoComplete,
}: {
  name: keyof AuthPasswordModel;
  label: string;
  hint?: string;
  autoComplete: string;
}) {
  const { t } = useTranslation(AUTH_PASSWORD_NS);
  const { control, register } = useFormContext<AuthPasswordModel>();
  const { errors } = useFormState({ control, name, exact: true });
  const inputId = useId();
  const noteId = useId();
  const message = errors[name]?.message;
  const errorKey = message === undefined ? undefined : FIELD_ERROR_KEY[message];
  const error = errorKey === undefined ? null : t(errorKey, { min: PASSWORD_LIMIT.Min, max: PASSWORD_LIMIT.Max });
  const note = error ?? hint ?? null;

  return (
    <div className='flex flex-col gap-1.5'>
      <label htmlFor={inputId} className='text-sm font-medium'>
        {label}
      </label>
      <Input
        id={inputId}
        type='password'
        autoComplete={autoComplete}
        aria-invalid={error !== null}
        aria-describedby={note === null ? undefined : noteId}
        {...register(name)}
      />
      {note !== null && (
        <p
          id={noteId}
          role={error === null ? undefined : 'alert'}
          className={cn('text-xs', error === null ? 'text-muted-foreground' : 'text-destructive')}
        >
          {note}
        </p>
      )}
    </div>
  );
}
