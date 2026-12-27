import { useMemo } from 'react';
import { useTranslation } from 'react-i18next';

import {
  GENERIC_SECTIONS,
  isListSettingsSection,
  isSettingsSection,
  readNodeTags,
  readSectionNodes,
  registryOfSection,
  useConfigDocument,
  type GenericSection,
} from '@entities/Config';
import { useDaemonStatus } from '@entities/Daemon';
import { usePanelAsSheet } from '@shared/lib/media';
import { moveRowFocus } from '@shared/lib/rowFocus';
import { cn } from '@shared/lib/utils';
import {
  Empty,
  EmptyContent,
  EmptyDescription,
  EmptyHeader,
  EmptyTitle,
  QueryFailure,
  SidePanelLayout,
  SURFACE,
  SURFACE_HEAD,
  SkeletonRows,
} from '@shared/ui';
import { ConfigNode, ConfigNodeRow } from '@widgets/Config/ConfigNode';
import { ConfigSectionSettings } from '@widgets/Config/ConfigSectionSettings';

import { SECTION_NS } from '../i18n/Section.namespace.generated';
import { useSectionSelection } from '../lib/Section.selection';
import { nodeName } from '../model/Section.name';
import { SectionAddButton } from './SectionAddButton';
import { SectionPanel } from './SectionPanel';

/**
 * `requestedNode` is the node number from the address, from one: it opens the node when it
 * changes, and otherwise the screen owns the panel, so a closed panel stays closed.
 */
export function SectionNodes({ section, requestedNode }: { section: GenericSection; requestedNode?: number }) {
  const { t } = useTranslation(SECTION_NS);
  const document = useConfigDocument();
  const status = useDaemonStatus();
  const asSheet = usePanelAsSheet();
  const text = document.text;
  const nodes = useMemo(() => (text === null ? [] : readSectionNodes(text, section)), [text, section]);
  const takenTags = useMemo(() => (text === null ? [] : readNodeTags(text)), [text]);
  const builtTags = status.data?.singboxTags ?? null;
  const shape = GENERIC_SECTIONS[section];
  const addable = shape.kind === 'list' && registryOfSection(section) !== null;
  const loaded = document.query.isSuccess;
  const hasListRows = shape.kind === 'list' && nodes.length > 0;

  const {
    shown,
    adding,
    target,
    pickedNode,
    sheetNode,
    hasSheetTarget,
    toggleAdding,
    openNode,
    stepNode,
    closePanel,
    openAdded,
  } = useSectionSelection(nodes, shape.path, addable, requestedNode);

  return (
    <div className='flex min-h-0 grow flex-col overflow-y-auto px-4 py-5 sm:px-6'>
      <div className='flex min-h-0 w-full max-w-[90rem] grow flex-col gap-4'>
        {document.isPending && <SkeletonRows className={SURFACE} />}

        {document.query.isLoadingError && <QueryFailure messageKey='source.config' query={document.query} />}

        {isSettingsSection(section) && isListSettingsSection(section) && <ConfigSectionSettings section={section} />}

        <div className={hasListRows ? SURFACE : 'contents'}>
          {hasListRows && (
            <div className={cn('flex items-center justify-between gap-3', SURFACE_HEAD)}>
              <p className='text-sm text-muted-foreground'>{t('list.count', { count: nodes.length })}</p>
              {addable && <SectionAddButton adding={adding} onAdd={toggleAdding} />}
            </div>
          )}
          <SidePanelLayout.Root open={shown && !asSheet}>
            <SidePanelLayout.Main className='gap-4'>
              {loaded && shape.kind === 'list' && nodes.length === 0 && (
                <Empty className='border'>
                  <EmptyHeader>
                    <EmptyTitle>{t('empty.title')}</EmptyTitle>
                    <EmptyDescription>{t(addable ? 'empty.description' : 'empty.descriptionText')}</EmptyDescription>
                  </EmptyHeader>
                  {addable && (
                    <EmptyContent>
                      <SectionAddButton adding={adding} onAdd={toggleAdding} />
                    </EmptyContent>
                  )}
                </Empty>
              )}

              {loaded && shape.kind === 'object' && (
                <div className={SURFACE}>
                  <ConfigNode
                    key={document.revision}
                    section={section}
                    node={nodes.length === 0 ? undefined : nodes[0]}
                    name={section}
                  />
                </div>
              )}

              {hasListRows && (
                // oxlint-disable-next-line jsx-a11y/no-noninteractive-element-interactions -- arrow keys move between row buttons
                <ul className='divide-y divide-border overflow-hidden rounded-b-xl' onKeyDown={moveRowFocus}>
                  {nodes.map((node, index) => (
                    <li key={index}>
                      <ConfigNodeRow
                        section={section}
                        node={node}
                        name={nodeName(shape.path, node, index)}
                        selected={shown && target.kind === 'node' && target.index === index}
                        onSelect={() => {
                          openNode(index);
                        }}
                      />
                    </li>
                  ))}
                </ul>
              )}
            </SidePanelLayout.Main>

            {/* The wrapper spans the full list height, and the panel its own content height:
              otherwise it has nowhere to stick when scrolling. */}
            <SidePanelLayout.Panel className='items-start'>
              {shown && (
                <SectionPanel
                  section={section}
                  picked={pickedNode}
                  takenTags={takenTags}
                  builtTags={builtTags}
                  onClose={closePanel}
                  onAdded={openAdded}
                  onDeleted={closePanel}
                  onStep={stepNode}
                />
              )}
            </SidePanelLayout.Panel>
          </SidePanelLayout.Root>
        </div>

        {/* Below lg there is no room for the panel beside the list: there it opens as a sheet. */}
        {asSheet && hasSheetTarget && (
          <SectionPanel
            section={section}
            picked={sheetNode}
            takenTags={takenTags}
            builtTags={builtTags}
            sheet
            open={shown}
            onClose={closePanel}
            onAdded={openAdded}
            onDeleted={closePanel}
          />
        )}
      </div>
    </div>
  );
}
