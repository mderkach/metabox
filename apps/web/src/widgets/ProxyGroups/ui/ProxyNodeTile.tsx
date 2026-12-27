import { memo, useId, useState } from 'react';
import { useTranslation } from 'react-i18next';

import {
  DELAY_STATE,
  DELAY_TIMEOUT,
  DELAY_TONE,
  isLatencyServer,
  toDelayLabel,
  toLatencyReading,
  type OutboundMetadata,
  type ProxyNode,
  type ServerLatency,
} from '@entities/Proxy';
import { SHARED_NS } from '@shared/i18n';
import { cn } from '@shared/lib/utils';

import { PROXY_GROUPS_NS } from '../i18n/ProxyGroups.namespace.generated';
import { scrollToLinkedProxy } from '../lib/ProxyGroups.link';
import { useProxyMetadataEditor } from '../lib/ProxyMetadata.editor';
import { ProxyCompactNodeName } from './ProxyCompactNodeName';
import { toMemberLabel } from './ProxyGroupLabel';
import { ProxyMetadataButton } from './ProxyMetadataButton';
import { ProxyMetadataForm } from './ProxyMetadataForm';
import { ProxyNodeContent } from './ProxyNodeContent';
import { ProxyNodeDiagnostic, type ProxyNodeDiagnosticInfo } from './ProxyNodeDiagnostic';
import { ProxyNodeNormReading } from './ProxyNodeNormReading';
import { ProxyNodeStatus } from './ProxyNodeStatus';
import { ProxyNormField } from './ProxyNormField';

import layout from './ProxyNodeLayout.module.css';

/**
 * A node of a selector group is a button with an edge and a hover; a node of any other
 * group is a reading. The selected node carries a fill and a check mark: two signs, one of
 * them not color-based.
 */
function ProxyNodeTileProto({
  node,
  highlighted,
  selectable,
  onSelect,
  diagnostic,
  reserveDiagnosticSpace = false,
  entry,
  latency,
  editable = false,
  inTable = false,
  onMetadataSaved,
}: {
  node: ProxyNode;
  highlighted: boolean;
  selectable: boolean;
  onSelect: (name: string) => void;
  diagnostic?: ProxyNodeDiagnosticInfo | undefined;
  reserveDiagnosticSpace?: boolean;
  entry?: OutboundMetadata | undefined;
  latency?: ServerLatency | undefined;
  editable?: boolean;
  inTable?: boolean;
  onMetadataSaved: (tag: string, label?: string) => void;
}) {
  const { t } = useTranslation(PROXY_GROUPS_NS);
  const { editing, trigger, editorId, open: openMetadata, close } = useProxyMetadataEditor();
  const [expanded, setExpanded] = useState(false);
  const serverNode = isLatencyServer(node);
  const serverRow = editable && serverNode;
  const tableRow = inTable || serverRow;
  const memberType = toMemberLabel(t, node.type);
  const reading = toLatencyReading(latency, entry?.normMs);
  const panelId = useId();
  const open = expanded && diagnostic !== undefined;
  let checkedDelay = node.delay;
  if (serverRow) {
    if (latency?.current === null) {
      checkedDelay = null;
    } else {
      const fallbackDelay = latency === undefined ? node.delay : null;
      checkedDelay = reading.meter.delay ?? fallbackDelay;
    }
  }
  const hasMeasuredDelay =
    checkedDelay !== null &&
    checkedDelay < DELAY_TIMEOUT &&
    (!serverRow || reading.meter.delayState !== DELAY_STATE.Failed) &&
    node.delayState !== DELAY_STATE.Failed &&
    diagnostic?.status === undefined;
  if (expanded && diagnostic === undefined) setExpanded(false);
  // The name is assembled explicitly: tile parts lie in separate blocks without spaces
  // between them, and the accessible name would glue into "usURL-test609 ms".
  const label = t('node.label', {
    name: entry?.label === undefined ? node.name : `${entry.label} ${node.name}`,
    type: memberType,
    delay: diagnostic?.status?.label ?? toDelayLabel(t, node),
  });

  // `relative` keeps the hidden label inside the tile: `sr-only` is positioned
  // absolutely, and without a positioned ancestor it goes off the screen scroll and
  // lengthens the document — the bottom navigation slides up.
  const base = cn(
    'relative flex h-full w-full flex-col justify-between gap-1.5 rounded-md border px-2.5 py-2 text-left',
    reserveDiagnosticSpace && 'pr-11'
  );

  let nonServerStatusLabel: string | undefined = diagnostic?.status?.label;
  let nonServerStatusTone = diagnostic?.status?.failed === true ? 'text-signal-bad' : 'text-muted-foreground';
  if (!serverRow && diagnostic?.status === undefined) {
    if (node.delay === null) {
      nonServerStatusLabel = t('delay.untested', { ns: SHARED_NS });
    } else if (node.delay >= DELAY_TIMEOUT || node.delayState === DELAY_STATE.Failed) {
      nonServerStatusLabel = t('delay.timedOut', { ns: SHARED_NS });
      nonServerStatusTone = 'text-signal-bad';
    }
  }

  return (
    <li
      ref={highlighted ? scrollToLinkedProxy : undefined}
      aria-current={highlighted ? 'location' : undefined}
      className={cn(
        'min-w-0',
        !tableRow && 'flex h-full flex-col',
        highlighted && 'rounded-md bg-selected outline-1 -outline-offset-1 outline-selected-edge'
      )}
    >
      {tableRow ? (
        <div
          data-slot='proxy-node-row'
          className={cn(
            layout.row,
            !serverRow && layout.nonServerRow,
            node.selected && !highlighted && 'rounded-md bg-selected'
          )}
        >
          <div data-slot='proxy-node-identity' className={cn(layout.identity, 'flex min-w-0 items-center gap-2')}>
            {selectable ? (
              <button
                type='button'
                className='min-w-0 cursor-pointer rounded-sm py-1 text-left text-xs font-medium hover:underline focus-visible:ring-3 focus-visible:ring-ring/50 focus-visible:outline-none pointer-coarse:min-h-11'
                aria-pressed={node.selected}
                aria-label={label}
                onClick={() => {
                  onSelect(node.name);
                }}
              >
                <ProxyCompactNodeName tag={node.name} label={entry?.label} selected={node.selected} />
              </button>
            ) : (
              <div className='min-w-0 text-xs font-medium'>
                {node.selected && <span className='sr-only'>{t('node.selected')}</span>}
                <ProxyCompactNodeName tag={node.name} label={entry?.label} selected={node.selected} />
              </div>
            )}
            {!serverNode && <span className='truncate text-xs text-muted-foreground'>{memberType}</span>}
            {editable && (
              <ProxyMetadataButton
                tag={node.name}
                ref={trigger}
                expanded={editing}
                editorId={editorId}
                onClick={openMetadata}
              />
            )}
          </div>
          <div
            data-slot='proxy-node-delay'
            className={cn(
              layout.delay,
              'text-xs font-semibold whitespace-nowrap tabular-nums',
              !serverRow && hasMeasuredDelay && ['font-mono', DELAY_TONE[node.delayState]]
            )}
          >
            {hasMeasuredDelay && checkedDelay !== null ? (
              <data value={checkedDelay}>{t('delay.value', { ns: SHARED_NS, value: checkedDelay })}</data>
            ) : (
              <span aria-hidden='true'>—</span>
            )}
          </div>
          {serverRow ? (
            <>
              <ProxyNodeNormReading reading={reading} diagnostic={diagnostic?.status} />
              <div className={layout.norm}>
                <ProxyNormField
                  tag={node.name}
                  usual={reading.usual}
                  manual={entry?.normMs !== undefined}
                  onSaved={onMetadataSaved}
                />
              </div>
            </>
          ) : (
            <>
              <div
                data-slot='proxy-node-reading'
                className={cn(layout.reading, 'hidden text-xs text-muted-foreground @min-[60rem]:block')}
              >
                <span aria-hidden='true'>—</span>
              </div>
              <div
                data-slot='proxy-node-norm'
                className={cn(layout.norm, 'hidden text-xs text-muted-foreground @min-[44rem]:block')}
              >
                <span aria-hidden='true'>—</span>
              </div>
            </>
          )}
          <div
            data-slot='proxy-node-status'
            className={cn(layout.status, 'flex min-h-8 min-w-0 items-center gap-1.5 pointer-coarse:min-h-11')}
          >
            {serverRow && (
              <ProxyNodeStatus
                reading={reading}
                diagnostic={diagnostic?.status}
                runtimeFailure={latency === undefined && node.delayState === DELAY_STATE.Failed}
              />
            )}
            {!serverRow && nonServerStatusLabel !== undefined && (
              <span className={cn('inline-flex min-w-0 items-center gap-1.5 text-xs', nonServerStatusTone)}>
                <span aria-hidden='true' className='size-1.5 shrink-0 rounded-full bg-current' />
                <span className='wrap-anywhere'>{nonServerStatusLabel}</span>
              </span>
            )}
            {!serverRow && nonServerStatusLabel === undefined && (
              <span aria-hidden='true' className='text-xs text-muted-foreground'>
                —
              </span>
            )}
            {diagnostic !== undefined && (
              <ProxyNodeDiagnostic
                diagnostic={diagnostic}
                open={open}
                panelId={panelId}
                inline
                onToggle={() => {
                  setExpanded(!expanded);
                }}
              />
            )}
          </div>
        </div>
      ) : (
        <div
          data-slot='proxy-node-row'
          className={cn(
            'h-full',
            editable ? 'grid grid-cols-[minmax(0,1fr)_auto] items-start gap-1.5' : 'flex flex-col'
          )}
        >
          <div data-slot='proxy-node-identity' className='relative flex h-full min-w-0 flex-col'>
            {selectable ? (
              <button
                type='button'
                className={cn(
                  base,
                  'cursor-pointer transition-colors focus-visible:ring-3 focus-visible:ring-ring/50 focus-visible:outline-none',
                  node.selected
                    ? 'border-selected-edge bg-selected'
                    : 'border-border bg-card hover:border-selected-edge/60 hover:bg-row-hover'
                )}
                aria-pressed={node.selected}
                aria-label={label}
                onClick={() => {
                  onSelect(node.name);
                }}
              >
                <ProxyNodeContent node={node} label={entry?.label} diagnosticStatus={diagnostic?.status} />
              </button>
            ) : (
              // A reading, not a control: no edge and no hover, so nothing invites a click. The node in
              // use keeps the opaque fill and the check mark.
              <p className={cn(base, 'border-transparent', node.selected ? 'bg-selected' : 'bg-transparent')}>
                {node.selected && <span className='sr-only'>{t('node.selected')}</span>}
                <ProxyNodeContent node={node} label={entry?.label} diagnosticStatus={diagnostic?.status} />
              </p>
            )}
            {diagnostic !== undefined && (
              <ProxyNodeDiagnostic
                diagnostic={diagnostic}
                open={open}
                panelId={panelId}
                onToggle={() => {
                  setExpanded(!expanded);
                }}
              />
            )}
          </div>
          {editable && (
            <div>
              <ProxyMetadataButton
                tag={node.name}
                ref={trigger}
                expanded={editing}
                editorId={editorId}
                onClick={openMetadata}
              />
            </div>
          )}
        </div>
      )}
      {editing && (
        <div className={tableRow ? 'px-(--card-spacing) py-2' : 'mt-1.5'}>
          <ProxyMetadataForm id={editorId} tag={node.name} entry={entry} onClose={close} onSaved={onMetadataSaved} />
        </div>
      )}
      <div id={panelId} hidden={!open} className={open ? undefined : 'hidden'}>
        {diagnostic?.content}
      </div>
    </li>
  );
}

export const ProxyNodeTile = memo(ProxyNodeTileProto);
