import { useCallback, useId } from 'react';
import { useTranslation } from 'react-i18next';

import {
  GROUP_TYPES,
  isLatencyServer,
  type OutboundMetadataMap,
  type ProxyGroup,
  type ServerLatencies,
} from '@entities/Proxy';
import { useSelectProxy } from '@features/Proxy/ProxySelect';
import { cn } from '@shared/lib/utils';
import {
  Badge,
  Card,
  CardAction,
  CardContent,
  CardDescription,
  CardHeader,
  CardTitle,
  SECTION_HEADING,
} from '@shared/ui';

import { PROXY_GROUPS_NS } from '../i18n/ProxyGroups.namespace.generated';
import { scrollToLinkedProxy } from '../lib/ProxyGroups.link';
import { useProxyMetadataEditor } from '../lib/ProxyMetadata.editor';
import type { ProxyGroupDetails } from '../model/ProxyGroupDetails';
import { ProxyGroupBehavior } from './ProxyGroupBehavior';
import { toGroupLabel } from './ProxyGroupLabel';
import { ProxyGroupUsage } from './ProxyGroupUsage';
import { ProxyMetadataButton } from './ProxyMetadataButton';
import { ProxyMetadataForm } from './ProxyMetadataForm';
import { ProxyMetadataName } from './ProxyMetadataName';
import type { ProxyNodeDiagnostics } from './ProxyNodeDiagnostic';
import { ProxyNodesTest } from './ProxyNodesTest';
import { ProxyNodeTile } from './ProxyNodeTile';
import { ProxyNormHeading } from './ProxyNormHeading';

export function ProxyGroupCard({
  group,
  details,
  highlighted,
  highlightedNode,
  onSelected,
  onTested,
  onGroupTestStart,
  diagnosticForNode,
  metadata,
  latencies,
  primaryGroup,
  onMetadataSaved,
}: {
  group: ProxyGroup;
  details?: ProxyGroupDetails | undefined;
  highlighted: boolean;
  highlightedNode: string | undefined;
  onSelected: (group: string, node: string) => void;
  onTested: (group: string) => void;
  onGroupTestStart?: ((group: string, nodes: readonly string[]) => void) | undefined;
  diagnosticForNode?: ProxyNodeDiagnostics | undefined;
  metadata: OutboundMetadataMap | undefined;
  latencies: ServerLatencies | undefined;
  primaryGroup: ReadonlyMap<string, string>;
  onMetadataSaved: (tag: string, label?: string) => void;
}) {
  const { t } = useTranslation(PROXY_GROUPS_NS);
  const select = useSelectProxy();
  const { editing, trigger, editorId, open, close } = useProxyMetadataEditor();
  const entry = metadata?.get(group.name);
  const groupTitleId = useId();
  const behaviorType = details?.configuredType ?? group.type;
  const selectable = details?.canSelect ?? group.selectable;
  const kind = toGroupLabel(t, behaviorType);
  const active = group.nodes.find((node) => node.selected) ?? null;
  const names = group.nodes.map((node) => node.name);
  const showNorms =
    metadata !== undefined &&
    group.nodes.some((node) => isLatencyServer(node) && primaryGroup.get(node.name) === group.name);

  const onSelect = useCallback(
    (node: string) => {
      select.mutate(
        { group: group.name, node },
        {
          onSuccess: () => {
            onSelected(group.name, node);
          },
        }
      );
    },
    [group.name, onSelected, select]
  );

  return (
    <Card
      role='group'
      aria-labelledby={groupTitleId}
      aria-current={highlighted ? 'location' : undefined}
      className={cn(showNorms && 'gap-0 py-0', highlighted && 'ring-selected-edge')}
    >
      <CardHeader
        ref={highlighted ? scrollToLinkedProxy : undefined}
        className={cn(
          'min-w-0 border-b has-data-[slot=card-action]:grid-cols-[minmax(0,1fr)_auto]',
          showNorms && 'py-2',
          highlighted && 'bg-selected'
        )}
      >
        <CardTitle className={cn('flex min-w-0 flex-wrap items-center gap-x-2.5 gap-y-1', SECTION_HEADING)}>
          <div className='flex min-w-0 items-center gap-1.5'>
            <h3 id={groupTitleId} className='min-w-0'>
              <ProxyMetadataName tag={group.name} label={entry?.label} />
            </h3>
            {metadata !== undefined && (
              <ProxyMetadataButton
                tag={group.name}
                ref={trigger}
                expanded={editing}
                editorId={editorId}
                onClick={open}
              />
            )}
          </div>
          <Badge variant='outline'>{kind}</Badge>
        </CardTitle>
        <CardDescription>{t('card.members', { count: group.nodes.length })}</CardDescription>
        <CardAction>
          <ProxyNodesTest
            names={names}
            label={t('card.testGroup', { group: group.name })}
            onTestStart={() => {
              onGroupTestStart?.(group.name, names);
            }}
            onTested={() => {
              onTested(group.name);
            }}
          />
        </CardAction>
        <ProxyGroupBehavior
          behaviorType={behaviorType}
          runtimeType={group.type}
          differsFromRuntime={details?.differsFromRuntime ?? false}
          interval={details?.interval}
          tolerance={details?.tolerance}
        />
      </CardHeader>

      <CardContent className={cn('flex flex-col', showNorms ? 'gap-0 px-0' : 'gap-3')}>
        {editing && (
          <div className={showNorms ? 'px-(--card-spacing) py-2' : undefined}>
            <ProxyMetadataForm id={editorId} tag={group.name} entry={entry} onClose={close} onSaved={onMetadataSaved} />
          </div>
        )}

        {/* The selected node already carries an edge and a checkmark: the row is needed only
            when there is no selected one and nothing to mark. */}
        {active === null && (
          <p className={cn('text-xs text-muted-foreground', showNorms && 'px-(--card-spacing) py-2')}>
            {t(selectable ? 'card.none' : 'card.noneAuto')}
          </p>
        )}

        {showNorms && <ProxyNormHeading />}
        <ul className={showNorms ? 'divide-y divide-border' : 'grid grid-cols-1 gap-2 sm:grid-cols-2 xl:grid-cols-3'}>
          {group.nodes.map((node) => (
            <ProxyNodeTile
              key={node.name}
              node={node}
              highlighted={node.name === highlightedNode}
              selectable={selectable}
              onSelect={onSelect}
              diagnostic={diagnosticForNode?.(node.name, group.name)}
              reserveDiagnosticSpace={diagnosticForNode !== undefined}
              entry={metadata?.get(node.name)}
              latency={latencies?.get(node.name)}
              editable={
                metadata !== undefined && !GROUP_TYPES.has(node.type) && primaryGroup.get(node.name) === group.name
              }
              inTable={showNorms}
              onMetadataSaved={onMetadataSaved}
            />
          ))}
        </ul>
      </CardContent>

      <ProxyGroupUsage groupName={group.name} use={details?.use} />
    </Card>
  );
}
