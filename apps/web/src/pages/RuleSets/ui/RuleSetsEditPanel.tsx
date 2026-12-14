import { Activity, startTransition, useMemo, useRef, useState, ViewTransition } from 'react';
import { useTranslation } from 'react-i18next';

import { ruleSetNodePath } from '@entities/Config';
import { ConfigNodeRawEditor } from '@features/Config/ConfigNodeRaw';
import { RuleSetEditForm } from '@features/RuleSet/RuleSetRemoteForm';
import {
  ConfigFieldTargetContext,
  Tabs,
  TabsContent,
  TabsList,
  TabsTrigger,
  type ConfigFieldTargetResolver,
  type JsonRevealTarget,
} from '@shared/ui';

import { RULE_SETS_NS } from '../i18n/RuleSets.namespace.generated';

const TAB = {
  Form: 'form',
  Raw: 'raw',
} as const;

export function RuleSetsEditPanel({
  index,
  node,
  takenTags,
  outbounds,
  httpClients,
  onDone,
}: {
  index: number;
  node: Readonly<Record<string, unknown>>;
  takenTags: readonly string[];
  outbounds: readonly string[];
  httpClients: readonly string[];
  onDone: () => void;
}) {
  const { t } = useTranslation(RULE_SETS_NS);
  const [tab, setTab] = useState<string>(TAB.Form);
  const [formVersion, setFormVersion] = useState(0);
  const [revealTarget, setRevealTarget] = useState<JsonRevealTarget | null>(null);
  const revealSeq = useRef(0);
  const tag = typeof node.tag === 'string' && node.tag !== '' ? node.tag : String(index + 1);

  const targetResolver = useMemo<ConfigFieldTargetResolver>(
    () => ({
      resolveTarget(targetPath, sourcePath) {
        return {
          kind: 'json',
          open() {
            revealSeq.current += 1;
            setRevealTarget({
              id: revealSeq.current,
              targetPath: targetPath.split('.'),
              sourcePath: sourcePath?.split('.'),
            });
            startTransition(() => {
              setTab(TAB.Raw);
            });
          },
        };
      },
    }),
    []
  );

  function resetForm() {
    setFormVersion((version) => version + 1);
  }

  function onTabChange(nextTab: string) {
    startTransition(() => {
      setTab(nextTab);
    });
  }

  return (
    <ConfigFieldTargetContext value={targetResolver}>
      <Tabs value={tab} onValueChange={onTabChange}>
        <TabsList variant='line'>
          <TabsTrigger value={TAB.Form}>{t('edit.tabForm')}</TabsTrigger>
          <TabsTrigger value={TAB.Raw}>JSON</TabsTrigger>
        </TabsList>

        <TabsContent value={TAB.Form} keepMounted className='pt-3'>
          <Activity mode={tab === TAB.Form ? 'visible' : 'hidden'}>
            <ViewTransition enter='fade-in' exit='fade-out' default='none'>
              <RuleSetEditForm
                key={formVersion}
                index={index}
                node={node}
                takenTags={takenTags}
                outbounds={outbounds}
                httpClients={httpClients}
                onDone={onDone}
              />
            </ViewTransition>
          </Activity>
        </TabsContent>

        <TabsContent value={TAB.Raw} keepMounted className='pt-3'>
          <Activity mode={tab === TAB.Raw ? 'visible' : 'hidden'}>
            <ViewTransition enter='fade-in' exit='fade-out' default='none'>
              <ConfigNodeRawEditor
                path={ruleSetNodePath(index)}
                node={node}
                editorId={`rule-set-raw-${String(index)}`}
                label={t('edit.rawLabel', { tag })}
                onReplace={resetForm}
                preserveNodeText
                active={tab === TAB.Raw}
                revealTarget={revealTarget}
              />
            </ViewTransition>
          </Activity>
        </TabsContent>
      </Tabs>
    </ConfigFieldTargetContext>
  );
}
