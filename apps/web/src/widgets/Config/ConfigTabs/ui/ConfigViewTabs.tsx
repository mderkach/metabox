import { Link, useRouter, useRouterState, useSearch } from '@tanstack/react-router';
import { useMemo, useRef, useState, type MouseEvent, type ReactNode } from 'react';
import { useTranslation } from 'react-i18next';

import { CONFIG_SECTION, readRules, type ConfigDocument } from '@entities/Config';
import {
  parseRuleSearch,
  resolveEditorToSimpleFilter,
  toEditorOutboundSearch,
  toRuleRowsFromNodes,
  type EditorToSimpleFilterTransfer,
} from '@entities/Rule';
import { Tabs, TabsContent, TabsList, TabsTrigger } from '@shared/ui';

import { CONFIG_TABS_NS } from '../i18n/ConfigTabs.namespace.generated';
import { CONFIG_TABS, type ConfigViewLinks } from '../model';
import { ConfigFilterDropNotice } from './ConfigFilterDropNotice';
import { ConfigTabs } from './ConfigTabs';

type DroppedFilter = Extract<EditorToSimpleFilterTransfer, { kind: 'dropped' }>;

export function ConfigViewTabs({
  config,
  text,
  links,
  children,
  renderHeader,
}: {
  links: ConfigViewLinks;
  config: ConfigDocument | null;
  text: string | null;
  children: ReactNode;
  renderHeader: (views: ReactNode, simple: boolean) => ReactNode;
}) {
  const { t } = useTranslation(CONFIG_TABS_NS);
  const pathname = useRouterState({ select: (state) => state.location.pathname.replace(/\/$/u, '') });
  const search = useSearch({ strict: false });
  const router = useRouter();
  const simpleTabRef = useRef<HTMLAnchorElement>(null);
  const editorSection = CONFIG_TABS.find(
    (section) => router.buildLocation(links.section(section.key)).pathname === pathname
  );
  const [lastEditor, setLastEditor] = useState(editorSection ?? CONFIG_TABS[0]);
  const [droppedNotice, setDroppedNotice] = useState<{ filter: DroppedFilter; arrived: boolean } | null>(null);
  let view = 'editor';
  if (pathname === links.simple) view = 'simple';
  if (pathname === links.raw) view = 'json';

  if (editorSection !== undefined && lastEditor !== editorSection) {
    setLastEditor(editorSection);
  }

  const simpleOutbound =
    view === 'simple' && typeof search.outbound === 'string' && search.outbound !== '' ? search.outbound : undefined;

  if (droppedNotice !== null) {
    if (view === 'simple') {
      if (simpleOutbound !== undefined) {
        setDroppedNotice(null);
      } else if (!droppedNotice.arrived) {
        setDroppedNotice({ ...droppedNotice, arrived: true });
      }
    } else if (droppedNotice.arrived) {
      setDroppedNotice(null);
    }
  }

  const isRouteEditor = view === 'editor' && editorSection?.key === CONFIG_SECTION.Route;
  const editorRules = useMemo(
    () => (isRouteEditor && text !== null ? toRuleRowsFromNodes(readRules(text), []) : []),
    [isRouteEditor, text]
  );
  const outboundTags = useMemo(
    () => new Set((config?.outbounds ?? []).flatMap(({ tag }) => (typeof tag === 'string' && tag !== '' ? [tag] : []))),
    [config]
  );
  const editorTransfer = useMemo<EditorToSimpleFilterTransfer>(() => {
    if (!isRouteEditor) {
      return { kind: 'none' };
    }

    const ruleSearch = parseRuleSearch({
      target: search.target,
      targetKind: search.targetKind,
      rule_set: search.rule_set,
      device: search.device,
    });

    return resolveEditorToSimpleFilter(ruleSearch, editorRules, outboundTags);
  }, [editorRules, isRouteEditor, outboundTags, search.device, search.rule_set, search.target, search.targetKind]);

  function onSimpleTabClick(event: MouseEvent<HTMLAnchorElement>) {
    if (
      event.button !== 0 ||
      event.defaultPrevented ||
      event.altKey ||
      event.ctrlKey ||
      event.metaKey ||
      event.shiftKey
    ) {
      return;
    }

    if (editorTransfer.kind === 'dropped') {
      setDroppedNotice({ filter: editorTransfer, arrived: false });
    } else {
      setDroppedNotice(null);
    }
  }

  const simpleLink =
    editorTransfer.kind === 'carry' ? links.simpleOutbound(editorTransfer.outbound) : { to: links.simple };
  const editorLink =
    simpleOutbound !== undefined
      ? links.routeSearch(toEditorOutboundSearch(simpleOutbound))
      : links.section(lastEditor.key);

  return (
    <Tabs value={view} className='min-h-0 grow gap-0'>
      {renderHeader(
        <TabsList
          aria-label={t('views.label')}
          className='max-sm:grid max-sm:w-full max-sm:grid-cols-3 max-sm:group-data-horizontal/tabs:h-auto max-sm:[&>[role=tab]]:min-h-11'
        >
          <TabsTrigger
            value='simple'
            nativeButton={false}
            render={
              <Link
                ref={simpleTabRef}
                {...simpleLink}
                activeOptions={{ exact: true, includeSearch: false }}
                onClick={onSimpleTabClick}
              />
            }
          >
            {t('views.simple')}
          </TabsTrigger>
          <TabsTrigger
            value='editor'
            nativeButton={false}
            render={<Link {...editorLink} activeOptions={{ exact: true, includeSearch: false }} />}
          >
            {t('views.editor')}
          </TabsTrigger>
          <TabsTrigger
            value='json'
            nativeButton={false}
            render={<Link to={links.raw} activeOptions={{ exact: true, includeSearch: false }} />}
          >
            {t('views.json')}
          </TabsTrigger>
        </TabsList>,
        view === 'simple'
      )}
      <TabsContent value={view} className='flex min-h-0 flex-col'>
        {view === 'editor' && <ConfigTabs config={config} links={links} current={editorSection?.key ?? null} />}
        {view === 'simple' && droppedNotice !== null && simpleOutbound === undefined && (
          <ConfigFilterDropNotice
            reasons={droppedNotice.filter.reasons}
            returnLink={links.routeSearch(droppedNotice.filter.editorSearch)}
            onDismiss={() => {
              setDroppedNotice(null);
              simpleTabRef.current?.focus();
            }}
          />
        )}
        {children}
      </TabsContent>
    </Tabs>
  );
}
