import { useLocation, useSearch } from '@tanstack/react-router';
import { useCallback, useRef } from 'react';

import { CONFIG_SECTION } from '@entities/Config';
import { toNewRuleRow, type NewRulePlace } from '@entities/Rule';
import { useCreateRule } from '@features/Rule/RuleAdd';
import { usePanelAsSheet } from '@shared/lib/media';
import { QueryFailure, SidePanelLayout, SURFACE, SkeletonRows } from '@shared/ui';
import { ConfigSectionSettings } from '@widgets/Config/ConfigSectionSettings';
import { RulePanel, RulePanelSheet } from '@widgets/Rule/RulePanel';
import { RuleTable } from '@widgets/Rule/RuleTable';

import { useRouteEditor } from '../lib/Editor.document';
import { useRuleFilter } from '../lib/Editor.filter';
import { useRuleMarks } from '../lib/Editor.marks';
import { toSelectedRuleId, useRuleSelection } from '../lib/Editor.selection';
import { EditorConfigNotParsed } from './EditorConfigNotParsed';
import { EditorDeviceFacets } from './EditorDeviceFacets';
import { EditorFilteredEmpty } from './EditorFilteredEmpty';
import { EditorFilterReset } from './EditorFilterReset';
import { EditorNoRules } from './EditorNoRules';
import { EditorOrderHint } from './EditorOrderHint';
import { EditorRuleActions } from './EditorRuleActions';
import { EditorRuleAdd } from './EditorRuleAdd';
import { EditorRuleSearch } from './EditorRuleSearch';
import { EditorRuleSetChip } from './EditorRuleSetChip';
import { EditorTargetFacets } from './EditorTargetFacets';

export function EditorPage() {
  const editor = useRouteEditor();
  const filter = useRuleFilter(editor.rules);
  const marks = useRuleMarks(editor);
  const asSheet = usePanelAsSheet();
  const { rule, ruleEtag } = useSearch({ strict: false });
  const applyRuleRequest = useLocation({ select: ({ state }) => state.applyRuleRequest });
  // A new applied revision invalidates a position already open from this link.
  const guardedLink =
    rule !== undefined && ruleEtag !== undefined ? JSON.stringify([rule, ruleEtag, editor.appliedEtag]) : undefined;
  const matchesDocument = ruleEtag === undefined || (ruleEtag === editor.appliedEtag && editor.isAppliedDocument);
  const currentRule = matchesDocument ? rule : undefined;
  const selection = useRuleSelection(toSelectedRuleId(currentRule), editor.rules, guardedLink, applyRuleRequest);
  const { reset: resetFilter } = filter;
  const { startAdding, onCreated } = selection;

  // A new rule almost never passes the filter: without clearing the filter it
  // would open in the panel but not be in the list.
  const onAdd = useCallback(
    (place: NewRulePlace) => {
      resetFilter();
      startAdding(place);
    },
    [resetFilter, startAdding]
  );

  const pending = selection.pending;
  const onCreate = useCreateRule(pending, onCreated);
  const listRef = useRef<HTMLDivElement>(null);

  const listed = editor.rules.find((row) => row.id === selection.id);
  const inlineSelected = selection.inPanel ? undefined : listed;
  const panelSelected = selection.inPanel
    ? (listed ?? selection.created ?? (pending === null ? null : toNewRuleRow(pending)))
    : null;
  const selectedNode = listed === undefined ? undefined : editor.nodes[listed.index - 1];
  const inlineEditorId = inlineSelected === undefined ? undefined : `rule-editor-${inlineSelected.id}`;

  const focusToolbarControl = useCallback(() => {
    listRef.current?.querySelector<HTMLElement>('input, button')?.focus();
  }, []);

  const focusListControl = useCallback(() => {
    const root = listRef.current;

    if (root === null) {
      return;
    }

    const rowSelector = inlineSelected === undefined ? null : `[data-rule-id="${inlineSelected.id}"]`;
    const target =
      (rowSelector === null ? null : root.querySelector<HTMLElement>(rowSelector)) ??
      root.querySelector<HTMLElement>('[data-row-focus], [data-virtual-viewport], input, button');

    target?.focus();
  }, [inlineSelected]);
  // Below lg the list keeps a minimum height and does not fit on a short screen:
  // the whole screen scrolls there instead of being cut off under the apply bar.
  return (
    <div
      data-token-suggestions-boundary=''
      className='flex min-h-0 grow flex-col gap-4 px-4 py-5 *:w-full *:max-w-[90rem] max-lg:overflow-y-auto sm:px-6'
    >
      <EditorOrderHint />

      {editor.source.isPending && <SkeletonRows className={SURFACE} />}

      {editor.source.isLoadingError && <QueryFailure messageKey='source.config' query={editor.source} />}

      {editor.issues.length > 0 && <EditorConfigNotParsed issues={editor.issues} />}

      <ConfigSectionSettings section={CONFIG_SECTION.Route} />

      {editor.source.isSuccess && editor.rules.length === 0 && editor.issues.length === 0 && (
        <EditorNoRules
          rules={editor.rules}
          total={editor.nodes.length}
          finalOutbound={editor.finalOutbound}
          onAdd={onAdd}
        />
      )}

      {(editor.rules.length > 0 || panelSelected !== null) && (
        <SidePanelLayout.Root
          open={panelSelected !== null && !asSheet}
          className='min-h-0 grow max-lg:min-h-96 max-lg:has-[[data-token-suggestions-open]]:min-h-144'
        >
          <SidePanelLayout.Main>
            <div ref={listRef} className='flex min-h-0 grow flex-col'>
              <RuleTable
                rules={filter.rules}
                total={editor.rules.length}
                selectedId={selection.id}
                expandedId={inlineEditorId}
                expandedKey={selection.key}
                expanded={
                  inlineSelected !== undefined ? (
                    <RulePanel
                      key={selection.key}
                      id={inlineEditorId}
                      inline
                      rule={inlineSelected}
                      node={selectedNode}
                      recognized={inlineSelected.recognized}
                      outbounds={editor.outbounds}
                      ruleSets={editor.ruleSets}
                      actions={
                        <EditorRuleActions
                          text={editor.text}
                          index={inlineSelected.index}
                          total={editor.nodes.length}
                          onMoved={selection.onMoved}
                          onDeleted={selection.onDeleted}
                        />
                      }
                      onClose={selection.close}
                      onFallbackFocus={focusListControl}
                    />
                  ) : null
                }
                edited={marks.edited}
                hits={marks.hits}
                outboundTypes={editor.outboundTypes}
                onSelect={selection.select}
                search={
                  <>
                    <EditorRuleSearch filter={filter} />
                    <EditorTargetFacets filter={filter} outboundTypes={editor.outboundTypes} />
                    <EditorDeviceFacets filter={filter} />
                    <EditorRuleSetChip filter={filter} />
                    <EditorFilterReset filter={filter} onReset={focusToolbarControl} />
                  </>
                }
                actions={
                  <EditorRuleAdd
                    rules={editor.rules}
                    total={editor.nodes.length}
                    finalOutbound={editor.finalOutbound}
                    onAdd={onAdd}
                  />
                }
                empty={<EditorFilteredEmpty filter={filter} />}
              />
            </div>
          </SidePanelLayout.Main>

          <SidePanelLayout.Panel>
            {panelSelected !== null && (
              <RulePanel
                key={selection.key}
                rule={panelSelected}
                node={selectedNode}
                recognized={panelSelected.recognized}
                outbounds={editor.outbounds}
                ruleSets={editor.ruleSets}
                onCreate={onCreate}
                onClose={selection.close}
              />
            )}
          </SidePanelLayout.Panel>
        </SidePanelLayout.Root>
      )}

      {/* Below lg there is no room for the panel beside the list, and under it it goes below
          the fold and squeezes the list to three rows: there it opens as a sheet. */}
      {asSheet && (
        <RulePanelSheet
          rule={panelSelected}
          node={selectedNode}
          recognized={panelSelected?.recognized ?? false}
          panelKey={selection.key}
          outbounds={editor.outbounds}
          ruleSets={editor.ruleSets}
          onCreate={onCreate}
          onClose={selection.close}
        />
      )}
    </div>
  );
}
