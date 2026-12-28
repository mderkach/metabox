import type { ParseKeys } from 'i18next';
import { Controller, useFormContext, useWatch } from 'react-hook-form';
import { useTranslation } from 'react-i18next';

import { Label, Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@shared/ui';

import { RULE_EDIT_NS } from '../i18n/RuleEdit.namespace.generated';
import { RULE_ACTION, RULE_EDIT_ERROR, type RuleEditModel } from '../model/RuleEdit.schema';

const ERROR_KEY: Readonly<Record<string, ParseKeys<typeof RULE_EDIT_NS> | undefined>> = {
  [RULE_EDIT_ERROR.OutboundRequired]: 'error.outboundRequired',
};

export function RuleOutboundField({ outbounds }: { outbounds: string[] }) {
  const { t } = useTranslation(RULE_EDIT_NS);
  const { control } = useFormContext<RuleEditModel>();
  const action = useWatch({ control, name: 'action' });

  if (action !== RULE_ACTION.Route) {
    return null;
  }

  return (
    <Controller
      control={control}
      name='outbound'
      render={({ field, fieldState }) => {
        const message = fieldState.error?.message;
        const errorKey = message === undefined ? undefined : ERROR_KEY[message];
        const error = errorKey === undefined ? null : t(errorKey);

        return (
          <div className='flex flex-col gap-1.5'>
            <Label htmlFor='rule-outbound'>{t('field.outbound.label')}</Label>
            <Select value={field.value} onValueChange={field.onChange}>
              <SelectTrigger id='rule-outbound'>
                <SelectValue placeholder={t('field.outbound.placeholder')} />
              </SelectTrigger>
              <SelectContent>
                {outbounds.map((tag) => (
                  <SelectItem key={tag} value={tag}>
                    {tag}
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
            {error !== null && (
              <p role='alert' className='text-xs text-destructive'>
                {error}
              </p>
            )}
          </div>
        );
      }}
    />
  );
}
