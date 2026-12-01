import {
  parseConfig,
  readRuleNames,
  readRules,
  toFinalOutbound,
  toOutboundTypes,
  type ConfigDocument,
} from '@entities/Config';
import {
  CONNECTION_RULE_MATCH,
  connectionOutboundOf,
  connectionRuleMatch,
  connectionVolume,
  FINAL_ACTION,
  ROUTE_KIND,
  routeOutboundOf,
  toOutboundKind,
  type ConnectionRow,
  type RouteKind,
} from '@entities/Connection';
import { SERVICE_STATUS, toConfirmedStatus, type ServiceState } from '@entities/Daemon';
import { isConfigServerType, toGroupRuntimeType, type ProxyRuntime } from '@entities/Proxy';
import {
  filterRulesByDevice,
  RULE_TARGET,
  toAppliedIndices,
  toEditedRuleIds,
  toRuleRowsFromNodes,
  type DEVICE_RULE_MATCH,
  type RuleDeviceTarget,
  type RuleRow,
  type RuleTargetKind,
} from '@entities/Rule';
import { hasDuplicateJsoncKeys } from '@shared/lib/jsonc';

export const MAX_DEVICE_CONNECTIONS = 5;
const MIN_RESOLVED_CHAIN_LENGTH = 2;

export interface DeviceRuleEntry {
  rule: RuleRow;
  match: typeof DEVICE_RULE_MATCH.Exact | typeof DEVICE_RULE_MATCH.Shared;
  edited: boolean;
}

export interface DeviceUnknownRuleEntry {
  rule: RuleRow;
  edited: boolean;
}

export type DeviceRulesDetail =
  | { kind: 'loading' }
  | { kind: 'unavailable' }
  | { kind: 'empty'; hasDraft: boolean; removedCount: number }
  | {
      kind: 'ready';
      matched: DeviceRuleEntry[];
      unknown: DeviceUnknownRuleEntry[];
      hasDraft: boolean;
      removedCount: number;
    };

export interface DeviceRulesInput {
  device: RuleDeviceTarget;
  configText: string | null;
  draftText: string | null;
  configPending: boolean;
  configError: boolean;
  daemonReachable: boolean;
}

function countRemovedAppliedRules(
  device: RuleDeviceTarget,
  appliedNodes: readonly unknown[],
  appliedNames: readonly (string | null)[],
  usedIndices: ReadonlySet<number>,
  editedDraftDeviceCount: number
): number {
  const appliedRows = toRuleRowsFromNodes(appliedNodes, appliedNames);
  const removedRows = appliedRows.filter((_, index) => !usedIndices.has(index));
  const removed = filterRulesByDevice(removedRows, device);

  return Math.max(0, removed.matched.length + removed.unknown.length - editedDraftDeviceCount);
}

/**
 * Projects configured and draft routing rules that apply to one device while
 * keeping `route.rules` order intact and separating unknown `source_*` cases.
 */
export function buildDeviceRulesDetail({
  device,
  configText,
  draftText,
  configPending,
  configError,
  daemonReachable,
}: DeviceRulesInput): DeviceRulesDetail {
  const activeText = draftText ?? configText;

  if (!daemonReachable || configError) {
    return { kind: 'unavailable' };
  }

  if (activeText === null) {
    return configPending ? { kind: 'loading' } : { kind: 'unavailable' };
  }

  if (hasDuplicateJsoncKeys(activeText)) {
    return { kind: 'unavailable' };
  }

  const parsed = parseConfig(activeText);

  if (!parsed.config) {
    return { kind: 'unavailable' };
  }

  const activeNodes = readRules(activeText);
  const activeNames = readRuleNames(activeText);
  const rows = toRuleRowsFromNodes(activeNodes, activeNames);
  const hasDraft = draftText !== null && configText !== null && draftText !== configText;

  let editedIds: ReadonlySet<string> = new Set();
  let appliedNodes: unknown[] = [];
  let appliedNames: (string | null)[] = [];
  let usedIndices: ReadonlySet<number> = new Set();
  const appliedParsable = hasDraft && !hasDuplicateJsoncKeys(configText) && parseConfig(configText).config !== null;

  if (appliedParsable) {
    appliedNodes = readRules(configText);
    appliedNames = readRuleNames(configText);
    const appliedIndices = toAppliedIndices(activeNodes, appliedNodes);

    usedIndices = new Set(appliedIndices.filter((index): index is number => index !== null));
    editedIds = toEditedRuleIds(rows, appliedIndices, appliedNames);
  }

  const filtered = filterRulesByDevice(rows, device);
  const matched: DeviceRuleEntry[] = filtered.matched.map(({ rule, match }) => ({
    rule,
    match,
    edited: editedIds.has(rule.id),
  }));
  const unknown: DeviceUnknownRuleEntry[] = filtered.unknown.map((rule) => ({
    rule,
    edited: editedIds.has(rule.id),
  }));

  let removedCount = 0;

  if (appliedParsable) {
    const editedDeviceCount =
      matched.filter((entry) => entry.edited).length + unknown.filter((entry) => entry.edited).length;

    removedCount = countRemovedAppliedRules(device, appliedNodes, appliedNames, usedIndices, editedDeviceCount);
  }

  if (matched.length === 0 && unknown.length === 0) {
    return { kind: 'empty', hasDraft, removedCount };
  }

  return { kind: 'ready', matched, unknown, hasDraft, removedCount };
}

export type DeviceConnectionRuleInfo =
  | { kind: 'rule'; raw: string }
  | { kind: 'unconditional' }
  | { kind: 'final' }
  | { kind: 'unknown' };

export type DeviceConnectionOutboundInfo =
  | { kind: 'outbound'; tag: string }
  | { kind: 'action'; action: string }
  | { kind: 'unknown' };

export type DeviceConnectionServerInfo =
  | { kind: 'server'; name: string }
  | { kind: 'direct'; tag: string }
  | { kind: 'none' }
  | { kind: 'unknown' };

export interface DeviceConnectionItem {
  id: string;
  destination: string;
  kind: RouteKind;
  volume: number;
  rule: DeviceConnectionRuleInfo;
  outbound: DeviceConnectionOutboundInfo;
  server: DeviceConnectionServerInfo;
}

export type DeviceConnectionsDetail =
  | { kind: 'noAddress' }
  | { kind: 'loading' }
  | { kind: 'unavailable' }
  | { kind: 'empty' }
  | {
      kind: 'ready';
      items: DeviceConnectionItem[];
      totalCount: number;
      hiddenCount: number;
    };

export interface DeviceConnectionsInput {
  device: Pick<RuleDeviceTarget, 'ip'>;
  connections: readonly ConnectionRow[];
  sampledAt: number | null;
  appliedConfig: ConfigDocument | null;
  proxies: ProxyRuntime | undefined;
  proxiesPending: boolean;
  proxiesError: boolean;
  service: ServiceState | undefined;
  servicePending: boolean;
  serviceError: boolean;
  daemonReachable: boolean;
}

function byLoadDesc(left: ConnectionRow, right: ConnectionRow): number {
  return (
    connectionVolume(right) - connectionVolume(left) ||
    right.startedAt - left.startedAt ||
    left.host.localeCompare(right.host) ||
    left.id.localeCompare(right.id)
  );
}

function resolveConnectionRule(
  row: ConnectionRow,
  outbound: string | null,
  catchAll: string | undefined
): DeviceConnectionRuleInfo {
  if (row.action === FINAL_ACTION) {
    return { kind: 'final' };
  }

  if (row.rule === '' && catchAll === undefined) {
    return { kind: 'unknown' };
  }

  const match = connectionRuleMatch(row, outbound, catchAll);

  if (match === CONNECTION_RULE_MATCH.Default || match === CONNECTION_RULE_MATCH.ShadowedFinal) {
    return { kind: 'final' };
  }

  if (match === CONNECTION_RULE_MATCH.Ambiguous) {
    return { kind: 'unknown' };
  }

  return row.rule !== '' ? { kind: 'rule', raw: row.rule } : { kind: 'unconditional' };
}

function resolveConnectionOutbound(row: ConnectionRow, tag: string | null): DeviceConnectionOutboundInfo {
  if (tag !== null && tag !== '') {
    return { kind: 'outbound', tag };
  }

  if (row.action !== '' && row.action !== FINAL_ACTION && routeOutboundOf(row.action) === null) {
    return { kind: 'action', action: row.action };
  }

  return { kind: 'unknown' };
}

function resolveConnectionServer(
  row: ConnectionRow,
  outboundTypes: ReadonlyMap<string, string>,
  groupNames: ReadonlySet<string>,
  knownServerNames: ReadonlySet<string>,
  hasProxyOrConfigFacts: boolean
): DeviceConnectionServerInfo {
  if (row.kind === ROUTE_KIND.Block || row.kind === ROUTE_KIND.Dns) {
    return { kind: 'none' };
  }

  const leaf = row.chain.at(-1);

  if (row.kind === ROUTE_KIND.Direct) {
    return { kind: 'direct', tag: leaf ?? connectionOutboundOf(row) ?? 'direct' };
  }

  if (leaf === undefined) {
    return { kind: 'unknown' };
  }

  if (outboundTypes.get(leaf) === 'direct' || leaf === 'direct') {
    return { kind: 'direct', tag: leaf };
  }

  if (groupNames.has(leaf) || toGroupRuntimeType(outboundTypes.get(leaf) ?? '') !== null) {
    return { kind: 'unknown' };
  }

  if (
    isConfigServerType(outboundTypes.get(leaf) ?? '') ||
    knownServerNames.has(leaf) ||
    row.chain.length >= MIN_RESOLVED_CHAIN_LENGTH
  ) {
    return { kind: 'server', name: leaf };
  }

  if (hasProxyOrConfigFacts) {
    return { kind: 'server', name: leaf };
  }

  return { kind: 'unknown' };
}

/**
 * Projects a bounded live summary of one device's open connections without
 * guessing unattributed rules, outbounds, or selector targets.
 */
export function buildDeviceConnectionsDetail({
  device,
  connections,
  sampledAt,
  appliedConfig,
  proxies,
  proxiesPending,
  proxiesError,
  service,
  servicePending,
  serviceError,
  daemonReachable,
}: DeviceConnectionsInput): DeviceConnectionsDetail {
  const sourceIp = device.ip.trim();

  if (sourceIp === '') {
    return { kind: 'noAddress' };
  }

  if (!daemonReachable || serviceError) {
    return { kind: 'unavailable' };
  }

  const confirmedStatus = service !== undefined ? toConfirmedStatus(service) : null;

  if (service !== undefined && confirmedStatus !== SERVICE_STATUS.Running) {
    return { kind: 'unavailable' };
  }

  if (sampledAt === null || (service === undefined && servicePending)) {
    return { kind: 'loading' };
  }

  const matching = connections.filter((row) => row.source === sourceIp).sort(byLoadDesc);

  if (matching.length === 0) {
    return { kind: 'empty' };
  }

  const outboundTypes = appliedConfig ? toOutboundTypes(appliedConfig) : new Map<string, string>();
  const catchAll = appliedConfig ? (toFinalOutbound(appliedConfig) ?? undefined) : undefined;
  const groupNames = new Set(proxies?.groups.map((group) => group.name) ?? []);
  const knownServerNames = new Set([
    ...(proxies?.standalone.map((node) => node.name) ?? []),
    ...(proxies?.groups.flatMap((group) => group.nodes.map((node) => node.name)) ?? []),
  ]);
  const hasProxyOrConfigFacts = appliedConfig !== null || (!proxiesPending && !proxiesError && proxies !== undefined);

  const items = matching.slice(0, MAX_DEVICE_CONNECTIONS).map((row) => {
    const tag = connectionOutboundOf(row);

    return {
      id: row.id,
      destination: row.host !== '' ? row.host : row.network,
      kind: row.kind,
      volume: connectionVolume(row),
      rule: resolveConnectionRule(row, tag, catchAll),
      outbound: resolveConnectionOutbound(row, tag),
      server: resolveConnectionServer(row, outboundTypes, groupNames, knownServerNames, hasProxyOrConfigFacts),
    };
  });

  return {
    kind: 'ready',
    items,
    totalCount: matching.length,
    hiddenCount: Math.max(0, matching.length - items.length),
  };
}

const ROUTE_TONES: Readonly<Record<RouteKind, string>> = {
  [ROUTE_KIND.Direct]: 'text-route-direct',
  [ROUTE_KIND.Proxy]: 'text-route-proxy',
  [ROUTE_KIND.Block]: 'text-route-block',
  [ROUTE_KIND.Dns]: 'text-route-dns',
  [ROUTE_KIND.Other]: 'text-route-neutral',
};

const TAG_FALLBACK_TONES = [
  { match: 'direct', tone: 'text-route-direct' },
  { match: 'block', tone: 'text-route-block' },
  { match: 'reject', tone: 'text-route-block' },
  { match: 'dns', tone: 'text-route-dns' },
] as const;

export function toRouteKindTone(kind: RouteKind): string {
  return ROUTE_TONES[kind];
}

export function toRuleTargetTone(
  kind: RuleTargetKind,
  target: string,
  outboundTypes: ReadonlyMap<string, string>
): string {
  const typed = kind === RULE_TARGET.Outbound ? toOutboundKind(target, outboundTypes) : null;

  if (typed !== null) {
    return ROUTE_TONES[typed];
  }

  const lower = target.toLowerCase();
  const known = TAG_FALLBACK_TONES.find((entry) => lower.includes(entry.match))?.tone;

  if (known !== undefined) {
    return known;
  }

  return kind === RULE_TARGET.Outbound ? 'text-route-proxy' : 'text-route-neutral';
}
