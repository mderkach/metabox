import { useId } from 'react';
import { Controller, useFormContext } from 'react-hook-form';
import { useTranslation } from 'react-i18next';

import { useConfigFieldMetadata } from '@entities/Config';
import { SHARED_NS } from '@shared/i18n';
import { Autocomplete, Badge, Button, ConfigFieldHelp, Label } from '@shared/ui';

import { RULE_SET_REMOTE_FORM_NS } from '../i18n/RuleSetRemoteForm.namespace.generated';
import { matchOutbounds } from '../model/RuleSetAdd.search';
import type { RuleSetEditModel } from '../model/RuleSetEdit.schema';
import { RuleSetRemoteFieldError } from './RuleSetRemoteFieldError';

export function RuleSetEditDetourField({
  outbounds,
  onRemove,
}: {
  outbounds: readonly string[];
  onRemove: (label: string) => void;
}) {
  const { t } = useTranslation(RULE_SET_REMOTE_FORM_NS);
  const { control } = useFormContext<RuleSetEditModel>();
  const metadata = useConfigFieldMetadata('rule-set', 'remote', 'download_detour');
  const id = useId();
  const flagId = useId();
  const errorId = useId();

  return (
    <Controller
      control={control}
      name='detour'
      render={({ field, fieldState }) => (
        <div className='flex min-w-0 flex-col gap-1.5'>
          <div className='flex flex-wrap items-center gap-1.5'>
            <Label htmlFor={id}>{metadata.label}</Label>
            <Badge id={flagId} variant='outline' className='border-signal-warn/40 text-signal-warn'>
              {t('configField.deprecated', { ns: SHARED_NS })}
            </Badge>
            <ConfigFieldHelp {...metadata} />
          </div>
          <div className='flex items-start gap-2'>
            <div className='min-w-0 grow'>
              <Autocomplete
                ref={field.ref}
                id={id}
                items={matchOutbounds(outbounds, field.value)}
                value={field.value}
                onValueChange={field.onChange}
                onBlur={field.onBlur}
                placeholder={t('field.detour.placeholder')}
                autoComplete='off'
                spellCheck={false}
                className='font-mono'
                listClassName='font-mono'
                aria-invalid={fieldState.error !== undefined}
                aria-describedby={fieldState.error === undefined ? flagId : flagId + ' ' + errorId}
              />
            </div>
            <Button
              type='button'
              variant='ghost'
              size='sm'
              className='text-destructive max-md:min-h-11'
              aria-label={t('configField.removeNamed', { name: metadata.label, ns: SHARED_NS })}
              onClick={() => {
                onRemove(metadata.label);
              }}
            >
              {t('configField.remove', { ns: SHARED_NS })}
            </Button>
          </div>
          <RuleSetRemoteFieldError id={errorId} message={fieldState.error?.message} />
        </div>
      )}
    />
  );
}
