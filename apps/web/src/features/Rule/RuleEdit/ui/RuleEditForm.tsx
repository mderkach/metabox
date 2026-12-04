import { zodResolver } from '@hookform/resolvers/zod';
import { useMemo, useRef, useState } from 'react';
import { FormProvider, useController, useForm } from 'react-hook-form';
import { useTranslation } from 'react-i18next';
import { toast } from 'sonner';

import { ConfigDocumentState, ConfigDocumentStore } from '@entities/Config';
import { ruleSetsOf, useRuleTitle, type RuleRow } from '@entities/Rule';
import { useWriteOnChange } from '@shared/lib/useWriteOnChange';

import { RULE_EDIT_NS } from '../i18n/RuleEdit.namespace.generated';
import {
  conditionTexts,
  hasOnlyEditableConditions,
  previewRuleActionRemoval,
  toRuleEditValues,
  writeRuleEdit,
  type RuleActionRemoval,
} from '../model/RuleEdit.model';
import {
  RULE_CONDITIONS,
  RuleEditAdapterSchema,
  type RuleEditModel,
  type RuleEditPatch,
} from '../model/RuleEdit.schema';
import { RuleActionField } from './RuleActionField';
import { RuleCatchAllWarning } from './RuleCatchAllWarning';
import { RuleConditionFields } from './RuleConditionFields';
import { RuleNameField } from './RuleNameField';
import { RuleOutboundField } from './RuleOutboundField';
import { RuleSetField } from './RuleSetField';

/**
 * Rule name, action, outbound, sets and common conditions. A valid change goes into
 * the draft at once. A logical rule gets neither sets nor conditions: they
 * live in its nested rules.
 */
export function RuleEditForm({
  rule,
  outbounds,
  ruleSets,
  onCreate,
}: {
  rule: RuleRow;
  outbounds: string[];
  /** Set tags of the document. */
  ruleSets: string[];
  /** The rule is not in the document yet: its node goes here once it has a condition. */
  onCreate?: (node: Record<string, unknown>, name: string) => void;
}) {
  const { t } = useTranslation(RULE_EDIT_NS);
  const { title } = useRuleTitle();
  const revision = ConfigDocumentState.use.revision();
  const values = useMemo(() => toRuleEditValues(rule), [rule]);
  const initialConditions = conditionTexts(rule);

  const form = useForm<RuleEditModel, unknown, RuleEditPatch>({
    defaultValues: values,
    // Pulls in an edit of the same node made as text without erasing what is being typed.
    values,
    resetOptions: { keepDirtyValues: true },
    mode: 'onChange',
    shouldFocusError: false,
    resolver: zodResolver(RuleEditAdapterSchema),
  });

  const { field: actionField } = useController({ control: form.control, name: 'action' });
  const [pendingAction, setPendingAction] = useState<RuleActionRemoval | null>(null);
  const reviewedAction = useRef<RuleActionRemoval | null>(null);

  function chooseAction(action: RuleEditModel['action']) {
    reviewedAction.current = null;
    const fields = onCreate === undefined ? previewRuleActionRemoval(rule.index, action) : [];

    if (fields.length > 0) {
      setPendingAction({ action, fields });
    } else {
      setPendingAction(null);
      actionField.onChange(action);
    }
  }

  function canRemoveActionFields(before: RuleEditModel['action'], removal: RuleActionRemoval) {
    const reviewed = reviewedAction.current;
    if (
      reviewed?.action === removal.action &&
      reviewed.fields.length === removal.fields.length &&
      removal.fields.every((field) => reviewed.fields.includes(field))
    ) {
      return true;
    }

    reviewedAction.current = null;
    form.resetField('action', { defaultValue: before });
    setPendingAction(removal);
    return false;
  }

  const formRef = useWriteOnChange(
    form,
    (patch, withRemovals) =>
      writeRuleEdit(rule.index, patch, form.getValues(), withRemovals, {
        onCreate,
        canRemoveActionFields,
        onActionFieldsRemoved: offerUndo,
      }),
    () => ConfigDocumentStore.getState().revision !== revision
  );

  function offerUndo(undo: () => boolean, before: Pick<RuleEditModel, 'action' | 'outbound'>) {
    reviewedAction.current = null;
    toast.success(t('actionChange.changed'), {
      id: 'rule-action-change',
      duration: Infinity,
      closeButton: true,
      action: {
        label: t('actionChange.undo'),
        onClick: () => {
          if (undo()) {
            form.resetField('outbound', { defaultValue: before.outbound });
            form.resetField('action', { defaultValue: before.action });
            toast.success(t('actionChange.restored'));
          } else {
            toast.error(t('actionChange.undoUnavailable'));
          }
        },
      },
    });
  }

  return (
    <FormProvider {...form}>
      <form
        ref={formRef}
        className='flex flex-col gap-3'
        onSubmit={(event) => {
          event.preventDefault();
        }}
      >
        <RuleNameField placeholder={title({ ...rule, name: null })} />
        <RuleActionField
          value={actionField.value}
          pending={pendingAction}
          onChange={chooseAction}
          onCancel={() => {
            setPendingAction(null);
          }}
          onConfirm={(removal) => {
            reviewedAction.current = removal;
            setPendingAction(null);
            actionField.onChange(removal.action);
          }}
        />
        <RuleOutboundField outbounds={outbounds} />
        {rule.group === null && <RuleSetField ruleSets={ruleSets} initial={ruleSetsOf(rule)} />}
        {rule.group === null && (
          <RuleConditionFields initial={RULE_CONDITIONS.filter((key) => initialConditions[key].length > 0)} />
        )}
        {rule.group === null && hasOnlyEditableConditions(rule) && <RuleCatchAllWarning />}
      </form>
    </FormProvider>
  );
}
