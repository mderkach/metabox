import { useId, useMemo } from 'react';
import { Controller, useFormContext } from 'react-hook-form';
import { useTranslation } from 'react-i18next';

import { useConfigFieldMetadata } from '@entities/Config';
import { Autocomplete, ConfigFieldHelp, Label } from '@shared/ui';

import { RULE_SET_REMOTE_FORM_NS } from '../i18n/RuleSetRemoteForm.namespace.generated';
import { matchOutbounds } from '../model/RuleSetAdd.search';
import type { RuleSetRemoteFormModel } from '../model/RuleSetRemoteForm.schema';
import { RuleSetRemoteFieldError } from './RuleSetRemoteFieldError';

export function RuleSetRemoteHttpClientField({
  outbounds,
  httpClients,
  hasInlineOptions = false,
}: {
  outbounds: readonly string[];
  httpClients: readonly string[];
  hasInlineOptions?: boolean;
}) {
  const { t } = useTranslation(RULE_SET_REMOTE_FORM_NS);
  const { control } = useFormContext<RuleSetRemoteFormModel>();
  const metadata = useConfigFieldMetadata('rule-set', 'remote', 'http_client');
  const id = useId();
  const errorId = useId();

  const suggestions = useMemo(() => [...new Set([...httpClients, ...outbounds])], [httpClients, outbounds]);

  return (
    <Controller
      control={control}
      name='httpClient'
      render={({ field, fieldState }) => (
        <div data-rule-set-field='http_client' className='flex min-w-0 flex-col gap-1.5'>
          <div className='flex items-center gap-1'>
            <Label htmlFor={id}>{metadata.label}</Label>
            <ConfigFieldHelp {...metadata} />
          </div>
          <Autocomplete
            ref={field.ref}
            id={id}
            items={matchOutbounds(suggestions, field.value)}
            value={field.value}
            onValueChange={field.onChange}
            onBlur={field.onBlur}
            placeholder={t('field.httpClient.placeholder')}
            autoComplete='off'
            spellCheck={false}
            className='font-mono'
            listClassName='font-mono'
            aria-invalid={fieldState.error !== undefined}
            aria-describedby={fieldState.error === undefined ? undefined : errorId}
          />
          {hasInlineOptions && <p className='text-xs text-muted-foreground'>{t('field.httpClient.inlineNotice')}</p>}
          <RuleSetRemoteFieldError id={errorId} message={fieldState.error?.message} />
        </div>
      )}
    />
  );
}
