import { useId } from 'react';
import { Controller, useFormContext, useWatch } from 'react-hook-form';
import { useTranslation } from 'react-i18next';

import { useConfigFieldMetadata } from '@entities/Config';
import { defaultFormatOf } from '@entities/RuleSet';
import { ConfigFieldHelp, Label, Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@shared/ui';

import { RULE_SET_REMOTE_FORM_NS } from '../i18n/RuleSetRemoteForm.namespace.generated';
import { RULE_SET_FORMAT_OPTIONS } from '../model/RuleSetAdd.constants';
import { type RuleSetRemoteFormModel } from '../model/RuleSetRemoteForm.schema';
import { RuleSetRemoteFieldError } from './RuleSetRemoteFieldError';

/**
 * File format. The field appears only when it cannot be derived from the
 * address: for `.srs` and `.json` core derives the format itself, and a written
 * value would be an edit the user did not make.
 */
export function RuleSetRemoteFormatField({ showOverride = false }: { showOverride?: boolean }) {
  const { t } = useTranslation(RULE_SET_REMOTE_FORM_NS);
  const { control } = useFormContext<RuleSetRemoteFormModel>();
  const url = useWatch({ control, name: 'url' });
  const metadata = useConfigFieldMetadata('rule-set', 'remote', 'format');
  const id = useId();
  const errorId = useId();

  if (url.trim() === '' || (!showOverride && defaultFormatOf(url.trim()) !== '')) {
    return null;
  }

  return (
    <Controller
      control={control}
      name='format'
      render={({ field, fieldState }) => (
        <div className='flex flex-col gap-1.5'>
          <div className='flex items-center gap-1'>
            <Label htmlFor={id}>{metadata.label}</Label>
            <ConfigFieldHelp
              {...metadata}
              description={metadata.description ?? t('field.format.hint')}
              descriptionLanguage={metadata.description === undefined ? undefined : metadata.descriptionLanguage}
            />
          </div>
          <Select
            items={RULE_SET_FORMAT_OPTIONS.map((format) => ({ value: format, label: t(`format.${format}`) }))}
            value={field.value}
            onValueChange={field.onChange}
            // Opening the list moves focus off the trigger: the field is touched
            // when the list closes, so a required format is not flagged mid-choice.
            onOpenChange={(open) => {
              if (!open) field.onBlur();
            }}
          >
            <SelectTrigger
              ref={field.ref}
              id={id}
              aria-describedby={fieldState.error === undefined ? undefined : errorId}
            >
              <SelectValue placeholder={t('field.format.placeholder')} />
            </SelectTrigger>
            <SelectContent>
              {RULE_SET_FORMAT_OPTIONS.map((format) => (
                <SelectItem key={format} value={format}>
                  {t(`format.${format}`)}
                </SelectItem>
              ))}
            </SelectContent>
          </Select>
          <RuleSetRemoteFieldError id={errorId} message={fieldState.error?.message} />
        </div>
      )}
    />
  );
}
