import { ChevronDown } from 'lucide-react';
import { useId, useState } from 'react';
import { Controller, useFormContext } from 'react-hook-form';
import { useTranslation } from 'react-i18next';

import { useConfigFieldMetadata } from '@entities/Config';
import { cn } from '@shared/lib/utils';
import { ConfigFieldHelp, Input, Label } from '@shared/ui';

import { RULE_SET_REMOTE_FORM_NS } from '../i18n/RuleSetRemoteForm.namespace.generated';
import { type RuleSetRemoteFormModel } from '../model/RuleSetRemoteForm.schema';
import { RuleSetRemoteFieldError } from './RuleSetRemoteFieldError';
import { RuleSetRemoteHttpClientField } from './RuleSetRemoteHttpClientField';
import { RuleSetRemoteInitialPathField } from './RuleSetRemoteInitialPathField';

const EMPTY_LIST: readonly string[] = [];

export function RuleSetRemoteExtraFields({
  outbounds = EMPTY_LIST,
  httpClients = EMPTY_LIST,
  initiallyOpen = false,
  hasInlineHttpClient = false,
}: {
  outbounds?: readonly string[];
  httpClients?: readonly string[];
  initiallyOpen?: boolean;
  hasInlineHttpClient?: boolean;
}) {
  const { t } = useTranslation(RULE_SET_REMOTE_FORM_NS);
  const { control, formState } = useFormContext<RuleSetRemoteFormModel>();
  const metadata = useConfigFieldMetadata('rule-set', 'remote', 'update_interval');
  const [open, setOpen] = useState(initiallyOpen);
  const intervalId = useId();
  const intervalErrorId = useId();
  const panelId = useId();
  const hasError =
    formState.errors.updateInterval !== undefined ||
    formState.errors.httpClient !== undefined ||
    formState.errors.initialPath !== undefined;
  const expanded = open || hasError;

  return (
    <div className='flex flex-col gap-3'>
      <button
        type='button'
        aria-expanded={expanded}
        aria-controls={panelId}
        onClick={() => {
          setOpen((current) => !current);
        }}
        className='flex w-fit items-center gap-1.5 text-sm text-muted-foreground transition-colors hover:text-foreground focus-visible:ring-3 focus-visible:ring-ring/50 focus-visible:outline-none max-md:min-h-11'
      >
        <ChevronDown className={cn('size-4 transition-transform', expanded && 'rotate-180')} />
        {t('extra.toggle')}
      </button>

      {expanded && (
        <div id={panelId} className='flex flex-col gap-3 border-l border-border pl-3.5'>
          <Controller
            control={control}
            name='updateInterval'
            render={({ field, fieldState }) => (
              <div className='flex flex-col gap-1.5'>
                <div className='flex items-center gap-1'>
                  <Label htmlFor={intervalId}>{metadata.label}</Label>
                  <ConfigFieldHelp
                    {...metadata}
                    description={metadata.description ?? t('field.interval.hint')}
                    descriptionLanguage={metadata.description === undefined ? undefined : metadata.descriptionLanguage}
                  />
                </div>
                <Input
                  ref={field.ref}
                  id={intervalId}
                  value={field.value}
                  onChange={field.onChange}
                  onBlur={field.onBlur}
                  placeholder={t('field.interval.placeholder')}
                  autoComplete='off'
                  className='font-mono'
                  aria-invalid={fieldState.error !== undefined}
                  aria-describedby={fieldState.error === undefined ? undefined : intervalErrorId}
                />
                <RuleSetRemoteFieldError id={intervalErrorId} message={fieldState.error?.message} />
              </div>
            )}
          />
          <RuleSetRemoteHttpClientField
            outbounds={outbounds}
            httpClients={httpClients}
            hasInlineOptions={hasInlineHttpClient}
          />
          <RuleSetRemoteInitialPathField />
        </div>
      )}
    </div>
  );
}
