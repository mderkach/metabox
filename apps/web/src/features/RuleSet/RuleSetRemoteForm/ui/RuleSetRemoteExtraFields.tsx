import { ChevronDown } from 'lucide-react';
import { useId, useState } from 'react';
import { Controller, useFormContext } from 'react-hook-form';
import { useTranslation } from 'react-i18next';

import { useConfigFieldMetadata } from '@entities/Config';
import { cn } from '@shared/lib/utils';
import { Button, ConfigFieldHelp, Input, Label } from '@shared/ui';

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
  revealRequest = 0,
}: {
  outbounds?: readonly string[];
  httpClients?: readonly string[];
  initiallyOpen?: boolean;
  hasInlineHttpClient?: boolean;
  revealRequest?: number;
}) {
  const { t } = useTranslation(RULE_SET_REMOTE_FORM_NS);
  const { control, formState } = useFormContext<RuleSetRemoteFormModel>();
  const metadata = useConfigFieldMetadata('rule-set', 'remote', 'update_interval');
  const [open, setOpen] = useState(initiallyOpen);
  const [handledReveal, setHandledReveal] = useState(0);

  if (revealRequest > 0 && revealRequest !== handledReveal) {
    setHandledReveal(revealRequest);
    if (!open) {
      setOpen(true);
    }
  }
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
      <Button
        type='button'
        variant='ghost'
        size='sm'
        aria-expanded={expanded}
        aria-controls={panelId}
        onClick={() => {
          setOpen((current) => !current);
        }}
        className='-mx-1 h-auto min-h-7 w-fit max-w-full py-1 text-left wrap-anywhere whitespace-normal text-muted-foreground hover:text-foreground max-md:min-h-11'
      >
        <ChevronDown
          aria-hidden
          className={cn('size-4 shrink-0 transition-transform motion-reduce:transition-none', expanded && 'rotate-180')}
        />
        {t('extra.toggle')}
      </Button>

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
