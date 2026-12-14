import { Activity, startTransition, useLayoutEffect, useRef, useState, ViewTransition } from 'react';
import { useTranslation } from 'react-i18next';

import { sectionNodePath, type GenericSection } from '@entities/Config';
import { ConfigNodeForm, ConfigSectionForm, isVlessRealityXhttp } from '@features/Config/ConfigNodeForm';
import { ConfigNodeRawEditor } from '@features/Config/ConfigNodeRaw';
import {
  ConfigFieldTargetContext,
  Tabs,
  TabsContent,
  TabsList,
  TabsTrigger,
  type ConfigFieldTargetResolver,
  type JsonRevealTarget,
} from '@shared/ui';

import { CONFIG_NODE_NS } from '../i18n/ConfigNode.namespace.generated';
import { isNodeObject, toNodeForm } from '../model';

const TAB = {
  Form: 'form',
  Raw: 'raw',
} as const;

/**
 * Section node editor: a form from its type's schema and the same node as text.
 * A node the schema does not accept opens as text with the form tab disabled.
 */
export function ConfigNodeEditor({
  section,
  index,
  node,
  name,
  builtTags = null,
}: {
  section: GenericSection;
  index: number;
  /** The node as is, from the text; `undefined` means the object section is absent from the file. */
  node: unknown;
  /** Node name on screen: tag, type or path in the file. */
  name: string;
  /** Binary build tags: the form marks options outside the build by them; `null` means not read. */
  builtTags?: readonly string[] | null;
}) {
  const { t } = useTranslation(CONFIG_NODE_NS);
  const path = sectionNodePath(section, index);
  const editorId = `section-node-${section}-${String(index)}`;
  const form = toNodeForm(section, node);
  const [tab, setTab] = useState<string>(form.recognized ? TAB.Form : TAB.Raw);
  const [formVersion, setFormVersion] = useState(0);
  const [revealTarget, setRevealTarget] = useState<JsonRevealTarget | null>(null);
  const revealSeq = useRef(0);
  const activeTab = form.recognized ? tab : TAB.Raw;
  const rawPrefix = form.settingsSection !== null ? `${form.settingsSection}.` : '';
  const guided =
    form.recognized && form.registry !== null && isNodeObject(node) && isVlessRealityXhttp(form.registry, node);

  const targetResolver: ConfigFieldTargetResolver = {
    resolveTarget(targetPath, sourcePath) {
      return {
        kind: 'json',
        open() {
          const relativeTarget =
            rawPrefix !== '' && targetPath.startsWith(rawPrefix) ? targetPath.slice(rawPrefix.length) : targetPath;
          const relativeSource =
            sourcePath !== undefined && rawPrefix !== '' && sourcePath.startsWith(rawPrefix)
              ? sourcePath.slice(rawPrefix.length)
              : sourcePath;

          revealSeq.current += 1;
          setRevealTarget({
            id: revealSeq.current,
            targetPath: relativeTarget.split('.'),
            sourcePath: relativeSource?.split('.'),
          });
          startTransition(() => {
            setTab(TAB.Raw);
          });
        },
      };
    },
  };

  useLayoutEffect(
    function restoreFocusToRawOnlyEditor() {
      if (formVersion > 0 && !form.hasForm) {
        document.getElementById(editorId)?.focus();
      }
    },
    [editorId, form.hasForm, formVersion]
  );

  function resetForm() {
    setFormVersion((version) => version + 1);
  }

  function onTabChange(nextTab: string) {
    startTransition(() => {
      setTab(nextTab);
    });
  }

  if (!form.hasForm) {
    return <ConfigNodeRawEditor path={path} node={node} editorId={editorId} label={t('editor.label', { name })} />;
  }

  return (
    <ConfigFieldTargetContext value={targetResolver}>
      <Tabs value={activeTab} onValueChange={onTabChange}>
        <TabsList variant='line'>
          <TabsTrigger value={TAB.Form} disabled={!form.recognized}>
            {t('tab.form')}
          </TabsTrigger>
          <TabsTrigger value={TAB.Raw}>JSON</TabsTrigger>
        </TabsList>

        {/* Both views stay mounted under Activity while editing so switching preserves entered text,
            form state, and validation association. A type changed as text is another schema, and a
            field typed under the old one must not be written. */}
        <TabsContent value={TAB.Form} keepMounted className='pt-3'>
          <Activity mode={activeTab === TAB.Form ? 'visible' : 'hidden'}>
            <ViewTransition enter='fade-in' exit='fade-out' default='none'>
              {form.recognized && form.registry !== null && isNodeObject(node) && (
                <ConfigNodeForm
                  key={`${String(node.type)}:${String(guided)}:${String(formVersion)}`}
                  registry={form.registry}
                  path={path}
                  node={node}
                  builtTags={builtTags}
                />
              )}
              {form.recognized && form.settingsSection !== null && form.settings !== null && (
                <ConfigSectionForm key={formVersion} section={form.settingsSection} settings={form.settings} />
              )}
            </ViewTransition>
          </Activity>
        </TabsContent>

        <TabsContent value={TAB.Raw} keepMounted className='pt-3'>
          <Activity mode={activeTab === TAB.Raw ? 'visible' : 'hidden'}>
            <ViewTransition enter='fade-in' exit='fade-out' default='none'>
              <ConfigNodeRawEditor
                path={path}
                node={node}
                editorId={editorId}
                label={t('editor.label', { name })}
                onReplace={resetForm}
                preserveNodeText={guided}
                active={activeTab === TAB.Raw}
                revealTarget={revealTarget}
              />
            </ViewTransition>
          </Activity>
        </TabsContent>
      </Tabs>
    </ConfigFieldTargetContext>
  );
}
