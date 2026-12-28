import type { JSONPath } from 'jsonc-parser';
import { use, useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react';
import { FormProvider, useForm } from 'react-hook-form';
import { useTranslation } from 'react-i18next';
import type { z } from 'zod';

import {
  compactNode,
  ConfigDocumentState,
  ConfigDocumentStore,
  FIELD_KIND,
  toFieldPlan,
  type FieldPlan,
} from '@entities/Config';
import { SHARED_NS } from '@shared/i18n';
import { isRecord } from '@shared/lib/isRecord';
import { useWriteOnChange } from '@shared/lib/useWriteOnChange';
import { Button, ConfigFieldTargetContext, type ConfigFieldTargetResolver } from '@shared/ui';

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
import { readField } from '../model/ConfigNodeForm.overrides';
import {
  LegacyNodeFieldsContext,
  NodeFieldRevealContext,
  NodeFieldScopeContext,
  RAW_PARSE_ERROR,
  RawFailuresContext,
  type NodeFieldRevealRequest,
} from './ConfigNodeForm.context';
import { ConfigNodeFormAdvancedFields } from './ConfigNodeFormAdvancedFields';
import { ConfigNodeFormGuidedFields } from './ConfigNodeFormGuidedFields';
import { ConfigNodeFormNodeField } from './ConfigNodeFormNodeField';

function collectFieldNames(
  fields: readonly FieldPlan[],
  node: ConfigNodeFormModel,
  into = new Set<string>()
): Set<string> {
  for (const field of fields) {
    if (field.kind === FIELD_KIND.Literal) continue;

    const name = toFieldName(field.path);
    into.add(name);

    if (field.children !== undefined) {
      if (field.kind === FIELD_KIND.BooleanGroup && !isRecord(readField(node, name))) {
        continue;
      }

      collectFieldNames(field.children, node, into);
    }
  }

  return into;
}

function focusRevealedFieldTarget(formElement: HTMLElement | null, name: string): boolean {
  if (formElement === null) return false;

  const escaped = typeof CSS !== 'undefined' && typeof CSS.escape === 'function' ? CSS.escape(name) : name;
  const fieldContainer = formElement.querySelector<HTMLElement>(`[data-node-field="${escaped}"]`);

  if (fieldContainer !== null) {
    if (typeof fieldContainer.scrollIntoView === 'function') {
      fieldContainer.scrollIntoView({ block: 'center' });
    }

    const labelFor = fieldContainer.querySelector<HTMLLabelElement>('label[for]')?.htmlFor;
    const byLabel = labelFor !== undefined && labelFor !== '' ? document.getElementById(labelFor) : null;
    const control =
      byLabel ??
      fieldContainer.querySelector<HTMLElement>(
        'input:not([disabled]), select:not([disabled]), textarea:not([disabled]), [role="switch"]:not([disabled]), [role="combobox"]:not([disabled]), button:not([disabled])'
      );

    control?.focus({ preventScroll: true });

    return control !== null;
  }

  const groupContainer = formElement.querySelector<HTMLElement>(`[data-node-group="${escaped}"]`);

  if (groupContainer !== null) {
    if (typeof groupContainer.scrollIntoView === 'function') {
      groupContainer.scrollIntoView({ block: 'center' });
    }

    const control = groupContainer.querySelector<HTMLElement>(
      'button[aria-expanded]:not([disabled]), input:not([disabled]), select:not([disabled]), textarea:not([disabled]), [role="switch"]:not([disabled]), [role="combobox"]:not([disabled]), button:not([disabled]):not([data-slot="popover-trigger"])'
    );

    control?.focus({ preventScroll: true });

    return control !== null;
  }

  return false;
}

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
  const parentTargetResolver = use(ConfigFieldTargetContext);
  const editMany = ConfigDocumentState.use.editMany();
  const revision = ConfigDocumentState.use.revision();
  const plan = useMemo(() => toFieldPlan(schema), [schema]);
  const activeTransport =
    guidedProfile?.transport ??
    (isRecord(node.transport) && typeof node.transport.type === 'string' ? node.transport.type : undefined);
  const scope = useMemo(
    () => ({ registry, type, prefix, transport: activeTransport }),
    [activeTransport, registry, type, prefix]
  );
  const deprecated = useMemo(() => deprecatedFieldNames(plan, registry, type, prefix), [plan, prefix, registry, type]);
  const configured = useMemo(() => configuredLegacyFields(deprecated, node), [deprecated, node]);
  const visibleFields = useMemo(() => visibleNodeFields(plan, deprecated, configured), [configured, deprecated, plan]);
  const visibleNames = useMemo(() => collectFieldNames(visibleFields, node), [node, visibleFields]);
  const layout = useMemo(() => arrangePlan(visibleFields, override, node), [node, override, visibleFields]);
  const [removed, setRemoved] = useState('');
  const [revealRequest, setRevealRequest] = useState<NodeFieldRevealRequest | null>(null);
  const revealSeq = useRef(0);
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

  const targetResolver = useMemo<ConfigFieldTargetResolver>(
    () => ({
      resolveTarget(targetPath, sourcePath) {
        if (prefix === '' || targetPath.startsWith(prefix)) {
          const formName = prefix === '' ? targetPath : targetPath.slice(prefix.length);

          if (visibleNames.has(formName)) {
            return {
              kind: 'form',
              open() {
                revealSeq.current += 1;
                setRevealRequest({ id: revealSeq.current, name: formName });
              },
            };
          }
        }

        return parentTargetResolver?.resolveTarget(targetPath, sourcePath) ?? null;
      },
    }),
    [parentTargetResolver, prefix, visibleNames]
  );

  useLayoutEffect(
    function focusRevealedField() {
      if (revealRequest === null) return;
      if (focusRevealedFieldTarget(formRef.current, revealRequest.name)) return;

      const frame = requestAnimationFrame(() => {
        focusRevealedFieldTarget(formRef.current, revealRequest.name);
      });

      return function cancelFocusReveal() {
        cancelAnimationFrame(frame);
      };
    },
    [formRef, revealRequest]
  );

  function focusInvalidField() {
    requestAnimationFrame(() => {
      const field = formRef.current?.querySelector<HTMLElement>('[aria-invalid="true"]');

      field?.focus({ preventScroll: true });
      field?.closest('[data-node-field]')?.scrollIntoView({ block: 'center' });
    });
  }

  const submit = form.handleSubmit((validated) => {
    if (creation === undefined) return;

    if (hasInvalidRawField()) {
      focusInvalidField();

      return;
    }

    const data = compactNode(packBooleanGroups(plan, node, validated));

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
      <ConfigFieldTargetContext value={targetResolver}>
        <NodeFieldRevealContext value={revealRequest}>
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
        </NodeFieldRevealContext>
      </ConfigFieldTargetContext>
    </FormProvider>
  );
}
