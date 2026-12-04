import { useId, useRef } from 'react';
import { useTranslation } from 'react-i18next';

import { Label, Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@shared/ui';

import { RULE_EDIT_NS } from '../i18n/RuleEdit.namespace.generated';
import type { RuleActionRemoval } from '../model/RuleEdit.model';
import { RULE_ACTION, type RuleEditModel } from '../model/RuleEdit.schema';
import { RuleActionRemovalWarning } from './RuleActionRemovalWarning';

type Action = RuleEditModel['action'];

export function RuleActionField({
  value,
  pending,
  onChange,
  onCancel,
  onConfirm,
}: {
  value: Action;
  pending: RuleActionRemoval | null;
  onChange: (action: Action) => void;
  onCancel: () => void;
  onConfirm: (removal: RuleActionRemoval) => void;
}) {
  const { t } = useTranslation(RULE_EDIT_NS);
  const trigger = useRef<HTMLButtonElement>(null);
  const id = useId();
  const warningId = `${id}-warning`;
  const items = Object.values(RULE_ACTION).map((action) => ({ value: action, label: t(`action.${action}`) }));

  return (
    <div className='flex flex-col gap-1.5'>
      <Label htmlFor={id}>{t('field.action.label')}</Label>
      <Select
        items={items}
        value={value}
        onValueChange={(action) => {
          if (action !== null) onChange(action);
        }}
      >
        <SelectTrigger ref={trigger} id={id} aria-describedby={pending === null ? undefined : warningId}>
          <SelectValue />
        </SelectTrigger>
        <SelectContent>
          {items.map(({ value, label }) => (
            <SelectItem key={value} value={value}>
              {label}
            </SelectItem>
          ))}
        </SelectContent>
      </Select>
      {pending !== null && (
        <RuleActionRemovalWarning
          id={warningId}
          action={pending.action}
          fields={pending.fields}
          onCancel={() => {
            onCancel();
            trigger.current?.focus();
          }}
          onConfirm={() => {
            trigger.current?.focus();
            onConfirm(pending);
          }}
        />
      )}
    </div>
  );
}
