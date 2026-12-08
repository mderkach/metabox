import { Info } from 'lucide-react';
import { useTranslation } from 'react-i18next';

import {
  GROUP_TYPES,
  isLatencyServer,
  type OutboundMetadataMap,
  type ProxyGroup,
  type ProxyNode,
  type ServerLatencies,
} from '@entities/Proxy';
import { cn } from '@shared/lib/utils';
import {
  Alert,
  AlertDescription,
  AlertTitle,
  Card,
  CardAction,
  CardContent,
  CardDescription,
  CardHeader,
  CardTitle,
  SECTION_HEADING,
} from '@shared/ui';

import { PROXY_GROUPS_NS } from '../i18n/ProxyGroups.namespace.generated';
import type { ProxyGroupDetails } from '../model/ProxyGroupDetails';
import { ProxyGroupCard } from './ProxyGroupCard';
import { ProxyGroupsLegend } from './ProxyGroupsLegend';
import type { ProxyNodeDiagnostics } from './ProxyNodeDiagnostic';
import { ProxyNodesTest } from './ProxyNodesTest';
import { ProxyNodeTile } from './ProxyNodeTile';
import { ProxyNormHeading } from './ProxyNormHeading';

const NODE_TILE_GRID =
  'grid grid-cols-1 gap-2 sm:grid-cols-2 lg:grid-cols-3 2xl:grid-cols-4 min-[120rem]:grid-cols-5 min-[160rem]:grid-cols-6';

const NO_OP = () => undefined;

/**
 * Proxy groups, and when there are none, a list of outbounds.
 *
 * A config without groups is a normal case, not an empty state: rules reference
 * outbounds directly, and there is nothing to switch at runtime.
 */
export function ProxyGroups({
  groups,
  groupDetails,
  nodes,
  highlightedTag,
  onSelected,
  onTested,
  onTestedOutbounds,
  onGroupTestStart,
  diagnosticForNode,
  standaloneDiagnostics,
  metadata,
  latencies,
  onMetadataSaved,
}: {
  groups: ProxyGroup[];
  groupDetails?: ReadonlyMap<string, ProxyGroupDetails> | undefined;
  nodes: ProxyNode[];
  highlightedTag?: string | undefined;
  /** The runtime accepted the node selection: the screen announces the result with its live region. */
  onSelected: (group: string, node: string) => void;
  /** The group latency measurement passed. */
  onTested: (group: string) => void;
  /** The latency measurement of the outbounds passed: the config has no groups. */
  onTestedOutbounds: () => void;
  onGroupTestStart?: ((group: string, nodes: readonly string[]) => void) | undefined;
  diagnosticForNode?: ProxyNodeDiagnostics | undefined;
  standaloneDiagnostics?: readonly ProxyNode[] | undefined;
  metadata: OutboundMetadataMap | undefined;
  latencies: ServerLatencies | undefined;
  onMetadataSaved: (tag: string, label?: string) => void;
}) {
  const { t } = useTranslation(PROXY_GROUPS_NS);
  const primaryGroup = new Map<string, string>();
  for (const group of groups) {
    for (const node of group.nodes) {
      if (!primaryGroup.has(node.name)) primaryGroup.set(node.name, group.name);
    }
  }
  const highlightedGroup = groups.find(({ name }) => name === highlightedTag)?.name;
  const highlightedNode = highlightedGroup === undefined ? highlightedTag : undefined;
  const highlightedNodeGroup = highlightedNode === undefined ? undefined : primaryGroup.get(highlightedNode);
  const diagnosticNames = new Set(standaloneDiagnostics?.map(({ name }) => name));
  const ungrouped = nodes.filter(
    ({ name }) =>
      !primaryGroup.has(name) && (metadata !== undefined || name === highlightedNode || diagnosticNames.has(name))
  );

  const outbounds = groups.length > 0 ? ungrouped : nodes;
  const showNorms = metadata !== undefined && outbounds.some(isLatencyServer);

  if (groups.length > 0) {
    return (
      <div className='flex flex-col gap-3'>
        <ProxyGroupsLegend />
        <ul className='flex flex-col gap-3'>
          {groups.map((group) => (
            <li key={group.name}>
              <ProxyGroupCard
                group={group}
                details={groupDetails?.get(group.name)}
                highlighted={group.name === highlightedGroup}
                highlightedNode={group.name === highlightedNodeGroup ? highlightedNode : undefined}
                onSelected={onSelected}
                onTested={onTested}
                onGroupTestStart={onGroupTestStart}
                diagnosticForNode={diagnosticForNode}
                metadata={metadata}
                latencies={latencies}
                primaryGroup={primaryGroup}
                onMetadataSaved={onMetadataSaved}
              />
            </li>
          ))}
        </ul>
        {ungrouped.length > 0 && (
          <Card className={showNorms ? 'gap-0 py-0' : undefined}>
            <CardHeader className={cn('border-b', showNorms && 'py-2')}>
              <CardTitle className={SECTION_HEADING}>
                <h3>{t('empty.outbounds')}</h3>
              </CardTitle>
            </CardHeader>
            <CardContent className={cn('flex flex-col', showNorms ? 'px-0' : 'gap-2')}>
              {showNorms && <ProxyNormHeading />}
              <ul className={showNorms ? 'divide-y divide-border' : NODE_TILE_GRID}>
                {ungrouped.map((node) => (
                  <ProxyNodeTile
                    key={node.name}
                    node={node}
                    highlighted={node.name === highlightedNode}
                    selectable={false}
                    onSelect={NO_OP}
                    diagnostic={diagnosticForNode?.(node.name)}
                    reserveDiagnosticSpace
                    entry={metadata?.get(node.name)}
                    latency={latencies?.get(node.name)}
                    editable={metadata !== undefined && !GROUP_TYPES.has(node.type)}
                    inTable={showNorms}
                    onMetadataSaved={onMetadataSaved}
                  />
                ))}
              </ul>
            </CardContent>
          </Card>
        )}
      </div>
    );
  }

  return (
    <div className='flex flex-col gap-3'>
      <Alert>
        <Info />
        <AlertTitle>{t('empty.title')}</AlertTitle>
        <AlertDescription>{t('empty.description')}</AlertDescription>
      </Alert>

      <Card className={showNorms ? 'gap-0 py-0' : undefined}>
        <CardHeader className={cn('border-b', showNorms && 'py-2')}>
          <CardTitle className={SECTION_HEADING}>
            <h3>{t('empty.outbounds')}</h3>
          </CardTitle>
          <CardDescription>{nodes.length}</CardDescription>
          <CardAction>
            <ProxyNodesTest
              names={nodes.map((node) => node.name)}
              label={t('empty.testOutbounds')}
              onTested={onTestedOutbounds}
            />
          </CardAction>
        </CardHeader>
        <CardContent className={cn('flex flex-col', showNorms ? 'px-0' : 'gap-3')}>
          {!showNorms && <ProxyGroupsLegend />}
          {showNorms && <ProxyNormHeading />}
          <ul className={showNorms ? 'divide-y divide-border' : NODE_TILE_GRID}>
            {nodes.map((node) => (
              <ProxyNodeTile
                key={node.name}
                node={node}
                highlighted={node.name === highlightedNode}
                selectable={false}
                onSelect={NO_OP}
                diagnostic={diagnosticForNode?.(node.name)}
                reserveDiagnosticSpace={diagnosticForNode !== undefined}
                entry={metadata?.get(node.name)}
                latency={latencies?.get(node.name)}
                editable={metadata !== undefined && !GROUP_TYPES.has(node.type)}
                inTable={showNorms}
                onMetadataSaved={onMetadataSaved}
              />
            ))}
          </ul>
        </CardContent>
      </Card>
    </div>
  );
}
