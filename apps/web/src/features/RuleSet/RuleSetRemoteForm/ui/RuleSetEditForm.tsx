import { zodResolver } from '@hookform/resolvers/zod';
import { use, useLayoutEffect, useState } from 'react';
import { FormProvider, useForm } from 'react-hook-form';
import { useTranslation } from 'react-i18next';

import { ConfigDocumentState, ConfigDocumentStore, ruleSetNodePath } from '@entities/Config';
import { defaultFormatOf } from '@entities/RuleSet';
import { SHARED_NS } from '@shared/i18n';
import { useWriteOnChange } from '@shared/lib/useWriteOnChange';
import { Button, ConfigFieldTargetContext, type ConfigFieldTargetResolver } from '@shared/ui';

import { writeRuleSetEdit } from '../model/RuleSetEdit.draft';
import {
  hasInlineHttpClientOptions,
  makeRuleSetEditSchema,
  ruleSetEditDefaults,
  type RuleSetEditModel,
  type RuleSetEditOutput,
} from '../model/RuleSetEdit.schema';
import { RuleSetEditDetourField } from './RuleSetEditDetourField';
import { RuleSetEditFormatField } from './RuleSetEditFormatField';
import { RuleSetEditUrlField } from './RuleSetEditUrlField';
import { RuleSetRemoteExtraFields } from './RuleSetRemoteExtraFields';
import { RuleSetRemoteTagField } from './RuleSetRemoteTagField';

/**
 * Editing an existing `remote` set with the same fields and checks as when
 * adding. A valid change goes into the draft at once, one diff line per edited
 * field. The address field hides everything after the host until revealed,
 * and the full address goes into the draft.
 */
const EMPTY_LIST: readonly string[] = [];

export function RuleSetEditForm({
  index,
  node,
  takenTags,
  outbounds,
  httpClients = EMPTY_LIST,
  onDone,
}: {
  /** Node position in `route.rule_set`. */
  index: number;
  node: Readonly<Record<string, unknown>>;
  takenTags: readonly string[];
  /** Document outbound tags; an empty list means the config is not parsed. */
  outbounds: readonly string[];
  /** Top-level `http_clients` tags, when configured. */
  httpClients?: readonly string[];
  onDone: () => void;
}) {
  const { t } = useTranslation(SHARED_NS);
  const parentTargetResolver = use(ConfigFieldTargetContext);
  const editMany = ConfigDocumentState.use.editMany();
  const revision = ConfigDocumentState.use.revision();
  const defaults = ruleSetEditDefaults(node);
  const hasDownloadDetour = Object.hasOwn(node, 'download_detour');
  const hasInlineHttpClient = hasInlineHttpClientOptions(node);
  const hasConfiguredExtra =
    defaults.updateInterval !== '' || defaults.httpClient !== '' || defaults.initialPath !== '' || hasInlineHttpClient;
  const derivedFormat = defaultFormatOf((defaults.url ?? '').trim());
  const hasFormatOverride = derivedFormat !== '' && defaults.format !== '' && defaults.format !== derivedFormat;
  const [removed, setRemoved] = useState('');
  const [revealHttpClientSeq, setRevealHttpClientSeq] = useState(0);

  const form = useForm<RuleSetEditModel, unknown, RuleSetEditOutput>({
    defaultValues: defaults,
    values: defaults,
    mode: 'onChange',
    shouldFocusError: false,
    resolver: zodResolver(makeRuleSetEditSchema(takenTags, outbounds, defaults, { httpClients, hasDownloadDetour })),
  });

  const formRef = useWriteOnChange(
    form,
    (data, withRemovals) =>
      writeRuleSetEdit(editMany, index, data, withRemovals, httpClients, {
        url: defaults.url ?? '',
        format: defaults.format,
      }),
    () => ConfigDocumentStore.getState().revision !== revision
  );

  const targetResolver: ConfigFieldTargetResolver = {
    resolveTarget(targetPath, sourcePath) {
      if (targetPath === 'http_client' && !hasInlineHttpClient) {
        return {
          kind: 'form',
          open() {
            setRevealHttpClientSeq((seq) => seq + 1);
          },
        };
      }

      return parentTargetResolver?.resolveTarget(targetPath, sourcePath) ?? null;
    },
  };

  useLayoutEffect(
    function focusRevealedHttpClient() {
      if (revealHttpClientSeq === 0) return;

      const focusControl = () => {
        const container = formRef.current?.querySelector<HTMLElement>('[data-rule-set-field="http_client"]');

        if (container === null || container === undefined) return false;

        if (typeof container.scrollIntoView === 'function') {
          container.scrollIntoView({ block: 'center' });
        }

        form.setFocus('httpClient');

        return true;
      };

      if (focusControl()) return;

      const frame = requestAnimationFrame(() => {
        focusControl();
      });

      return function cancelFocusReveal() {
        cancelAnimationFrame(frame);
      };
    },
    [form, formRef, revealHttpClientSeq]
  );

  function removeDetour(label: string) {
    if (!ConfigDocumentStore.getState().remove([...ruleSetNodePath(index), 'download_detour'])) return;

    form.resetField('detour', { defaultValue: '' });
    form.setFocus('tag');
    setRemoved(t('configField.removed', { name: label }));
  }

  return (
    <FormProvider {...form}>
      <ConfigFieldTargetContext value={targetResolver}>
        <form
          ref={formRef}
          noValidate
          className='flex flex-col gap-4'
          onSubmit={(event) => {
            event.preventDefault();
          }}
        >
          <RuleSetEditUrlField />
          <RuleSetRemoteTagField />
          <RuleSetEditFormatField explicitOverride={hasFormatOverride} />
          {hasDownloadDetour && <RuleSetEditDetourField outbounds={outbounds} onRemove={removeDetour} />}
          <RuleSetRemoteExtraFields
            outbounds={outbounds}
            httpClients={httpClients}
            initiallyOpen={hasConfiguredExtra}
            hasInlineHttpClient={hasInlineHttpClient}
            revealRequest={revealHttpClientSeq}
          />
          <span role='status' className='sr-only'>
            {removed}
          </span>

          <Button type='button' variant='outline' className='self-start max-md:min-h-11' onClick={onDone}>
            {t('action.done')}
          </Button>
        </form>
      </ConfigFieldTargetContext>
    </FormProvider>
  );
}
