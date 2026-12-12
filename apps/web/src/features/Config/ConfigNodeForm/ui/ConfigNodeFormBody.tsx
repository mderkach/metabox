import type { JSONPath } from 'jsonc-parser';
import { useCallback, useEffect, useMemo, useState } from 'react';
import { FormProvider, useForm } from 'react-hook-form';
import { useTranslation } from 'react-i18next';
import type { z } from 'zod';

import { compactNode, ConfigDocumentState, ConfigDocumentStore, toFieldPlan } from '@entities/Config';
import { SHARED_NS } from '@shared/i18n';
import { isRecord } from '@shared/lib/isRecord';
import { useWriteOnChange } from '@shared/lib/useWriteOnChange';
import { Button } from '@shared/ui';

import {
  arrangePlan,
  packBooleanGroups,
  isSameValue,
  splitFieldsSinceOpen,
  toFieldName,
  toNodeFormResolver,
  toNodeFormValues,
  UNSET,
  writeNodeForm,
  type ConfigNodeFormModel,
  type NodeOverride,
} from '../model';
import type { GuidedProfile } from '../model/ConfigNodeForm.guided';
import { configuredLegacyFields, deprecatedFieldNames, visibleNodeFields } from '../model/ConfigNodeForm.legacy';
import {
  LegacyNodeFieldsContext,
  NodeFieldScopeContext,
  RAW_PARSE_ERROR,
  RawFailuresContext,
} from './ConfigNodeForm.context';
import { ConfigNodeFormAdvancedFields } from './ConfigNodeFormAdvancedFields';
import { ConfigNodeFormGuidedFields } from './ConfigNodeFormGuidedFields';
import { ConfigNodeFormNodeField } from './ConfigNodeFormNodeField';

export interface ConfigNodeCreation {
  submitLabel: string;
  isTagTaken: (tag: string) => boolean;
  onInsert: (node: Record<string, unknown>, tag: string) => void;
}

export function ConfigNodeFormBody({
  schema,
  override,
  path,
  node,
  builtTags,
  registry = 'root',
  type,
  prefix = '',
  guidedProfile = null,
  creation,
}: {
  schema: z.core.$ZodType;
  override: NodeOverride | null;
  path?: JSONPath;
  node: ConfigNodeFormModel;
  builtTags: readonly string[] | null;
  registry?: string;
  type?: string;
  prefix?: string;
  guidedProfile?: GuidedProfile | null;
  creation?: ConfigNodeCreation;
}) {
  const { t } = useTranslation(SHARED_NS);
  const editMany = ConfigDocumentState.use.editMany();
  const revision = ConfigDocumentState.use.revision();
  const plan = useMemo(() => toFieldPlan(schema), [schema]);
  const scope = useMemo(
    () => ({ registry, type, prefix, transport: guidedProfile?.transport }),
    [guidedProfile?.transport, registry, type, prefix]
  );
  const deprecated = useMemo(() => deprecatedFieldNames(plan, registry, type, prefix), [plan, prefix, registry, type]);
  const configured = useMemo(() => configuredLegacyFields(deprecated, node), [deprecated, node]);
  const layout = useMemo(
    () => arrangePlan(visibleNodeFields(plan, deprecated, configured), override, node),
    [configured, deprecated, node, override, plan]
  );
  const [removed, setRemoved] = useState('');
  const [openedNode] = useState(node);
  const resolver = useMemo(() => toNodeFormResolver(schema, override, path), [schema, override, path]);
  const [failures] = useState(() => new Map<string, unknown>());
  // Dirty state is rebased when focus leaves the form: a field changed since opening keeps its place by this set.
  const [changed] = useState(() => new Set<string>());
  const values = useMemo(() => toNodeFormValues(plan, node), [plan, node]);

  const form = useForm<ConfigNodeFormModel, ConfigNodeFormModel>({
    defaultValues: values,
    values,
    resetOptions: { keepDirtyValues: true },
    mode: creation === undefined ? 'onChange' : 'onTouched',
    shouldFocusError: false,
    // Node before the edit: override checks do not recheck the untouched.
    context: node,
    resolver,
  });

  const remove = useCallback(
    function removeLegacyField(name: string, label: string) {
      if (path === undefined || !ConfigDocumentStore.getState().remove([...path, ...name.split('.')])) return false;

      form.setValue(name, UNSET);
      form.clearErrors(name);
      failures.delete(name);
      setRemoved(t('configField.removed', { name: label }));

      return true;
    },
    [failures, form, path, t]
  );
  const legacy = useMemo(() => ({ configured, remove }), [configured, remove]);

  useEffect(
    function rememberChangedFields() {
      const subscription = form.watch(function rememberChange(_values, { name, type }) {
        if (type === 'change' && name !== undefined) changed.add(name);
      });

      return function forgetChangedFields() {
        subscription.unsubscribe();
      };
    },
    [form, changed]
  );

  const rest = splitFieldsSinceOpen(
    layout.rest,
    openedNode,
    node,
    (field) =>
      changed.has(toFieldName(field.path)) || form.getFieldState(toFieldName(field.path), form.formState).isDirty
  );

  function hasInvalidRawField() {
    const unparsed = [...failures].filter(([name, value]) => isSameValue(form.getValues(name), value));

    for (const [name] of unparsed) {
      form.setError(name, { type: RAW_PARSE_ERROR });
    }

    return unparsed.length > 0;
  }

  const formRef = useWriteOnChange(
    form,
    (_output, withRemovals) =>
      path !== undefined &&
      !hasInvalidRawField() &&
      writeNodeForm(editMany, path, plan, node, form.getValues(), withRemovals, deprecated),
    () => ConfigDocumentStore.getState().revision !== revision,
    creation === undefined
  );

  function focusInvalidField() {
    requestAnimationFrame(() => {
      const field = formRef.current?.querySelector<HTMLElement>('[aria-invalid="true"]');

      field?.focus({ preventScroll: true });
      field?.closest('[data-node-field]')?.scrollIntoView({ block: 'center' });
    });
  }

  const submit = form.handleSubmit(() => {
    if (creation === undefined) return;

    if (hasInvalidRawField()) {
      focusInvalidField();

      return;
    }

    const data = compactNode(packBooleanGroups(plan, node, form.getValues()));

    if (!isRecord(data) || typeof data.tag !== 'string') return;

    const tag = data.tag.trim();

    if (creation.isTagTaken(tag)) {
      form.setError('tag', { type: 'tagTaken' });
      focusInvalidField();

      return;
    }

    creation.onInsert({ ...data, tag }, tag);
  }, focusInvalidField);

  return (
    <FormProvider {...form}>
      <NodeFieldScopeContext value={scope}>
        <LegacyNodeFieldsContext value={legacy}>
          <RawFailuresContext value={failures}>
            <form
              ref={formRef}
              noValidate
              // A port or a timeout stretched over a wide screen reads as a long value.
              className='flex max-w-3xl flex-col gap-5'
              tabIndex={-1}
              onSubmit={(event) => {
                event.preventDefault();

                if (creation !== undefined) void submit(event);
                else if (guidedProfile !== null) focusInvalidField();
              }}
            >
              {guidedProfile !== null ? (
                <ConfigNodeFormGuidedFields
                  profile={guidedProfile}
                  primary={layout.primary}
                  rest={[...rest.filled, ...rest.empty]}
                  builtTags={builtTags}
                  node={node}
                  creating={creation !== undefined}
                />
              ) : (
                <>
                  {layout.primary.map((field) => (
                    <ConfigNodeFormNodeField key={field.key} field={field} builtTags={builtTags} />
                  ))}

                  {rest.filled.map((field) => (
                    <ConfigNodeFormNodeField key={field.key} field={field} builtTags={builtTags} />
                  ))}

                  {rest.empty.length > 0 && (
                    <ConfigNodeFormAdvancedFields names={rest.empty.map((field) => toFieldName(field.path))}>
                      {rest.empty.map((field) => (
                        <ConfigNodeFormNodeField key={field.key} field={field} builtTags={builtTags} />
                      ))}
                    </ConfigNodeFormAdvancedFields>
                  )}
                </>
              )}
              {creation !== undefined && (
                <div className='sticky -bottom-4 z-10 -mx-4 -mb-4 flex justify-end border-t border-border bg-card px-4 py-3'>
                  <Button type='submit' className='max-md:min-h-11'>
                    {creation.submitLabel}
                  </Button>
                </div>
              )}
              <span role='status' className='sr-only'>
                {removed}
              </span>
            </form>
          </RawFailuresContext>
        </LegacyNodeFieldsContext>
      </NodeFieldScopeContext>
    </FormProvider>
  );
}
