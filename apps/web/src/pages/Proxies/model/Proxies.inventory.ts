import {
  CONFIG_REFERENCE,
  CONFIG_SECTION,
  findOutboundReferences,
  readConfiguredOutbounds,
  readConfiguredProviders,
  readRuleNames,
  readRules,
  readSectionNodes,
  toFinalOutbound,
  type ConfigDocument,
  type ConfiguredOutboundEntry,
  type NodeListSection,
} from '@entities/Config';
import {
  isConfigServerType,
  isLatencyServer,
  toGroupRuntimeType,
  type ProxyGroup,
  type ProxyProvider,
  type ProxyRuntime,
} from '@entities/Proxy';
import { toRuleRowsFromNodes } from '@entities/Rule';
import { isRecord } from '@shared/lib/isRecord';

export type SourceLoadStatus = 'pending' | 'ready' | 'unavailable';

export type MembershipCompleteness = 'complete' | 'incomplete' | 'unavailable';

export type ServerMembershipStatus = 'known' | 'partial' | 'outsideAllGroups' | 'unknown';

export type UnknownSourceReason =
  | 'duplicateTag'
  | 'collision'
  | 'providersUnavailable'
  | 'configUnavailable'
  | 'unattributedRuntime';

export type GroupUsageUnknownReason = 'configUnavailable' | 'duplicateTag' | 'incompleteRuntime';

export type ResolvedGroupReference =
  | { kind: 'rules'; count: number; targetOutbound: string; simpleAvailable: boolean }
  | { kind: 'finalRoute' }
  | { kind: 'group'; tag: string; source: 'config' | 'runtime' | 'both' }
  | { kind: 'ruleSet'; tag: string }
  | { kind: 'provider'; tag: string; nodeIndex: number }
  | { kind: 'dnsServer'; tag: string; nodeIndex: number }
  | { kind: 'dnsRule'; tag: string; nodeIndex: number }
  | { kind: 'node'; section: NodeListSection; tag: string; nodeIndex: number }
  | { kind: 'setting'; path: string };

export type ResolvedGroupUsage =
  | { status: 'pending' }
  | { status: 'unknown'; reason: GroupUsageUnknownReason }
  | { status: 'unused' }
  | { status: 'used'; references: readonly ResolvedGroupReference[] };

export interface ResolvedGroupInfo {
  tag: string;
  configuredType: string | null;
  differsFromRuntime: boolean;
  canSelect: boolean;
  interval?: string;
  tolerance?: number;
  usage: ResolvedGroupUsage;
}

export interface ServerIndirectMembership {
  group: string;
  via: string;
}

export interface ServerMembership {
  status: ServerMembershipStatus;
  directGroups: readonly string[];
  indirectGroups: readonly ServerIndirectMembership[];
  directRuleCount: number;
  directFinalRoute: boolean;
}

export interface ResolvedInventoryServer {
  tag: string;
  type: string | null;
  inRuntimeProxies: boolean;
  sourceReason?: UnknownSourceReason;
  membership: ServerMembership;
}

export interface ResolvedProviderSource {
  provider: ProxyProvider;
  servers: readonly ResolvedInventoryServer[];
}

export interface ProxiesInventory {
  groups: ReadonlyMap<string, ResolvedGroupInfo>;
  providers: readonly ResolvedProviderSource[];
  manual: {
    status: SourceLoadStatus;
    servers: readonly ResolvedInventoryServer[];
  };
  unknown: readonly ResolvedInventoryServer[];
  membershipCompleteness: MembershipCompleteness;
}

export interface ProxiesInventoryInput {
  config: {
    status: SourceLoadStatus;
    text: string | null;
    document: ConfigDocument | null;
    simpleAvailable: boolean;
  };
  proxies: {
    status: SourceLoadStatus;
    runtime: ProxyRuntime | undefined;
  };
  providers: {
    status: SourceLoadStatus;
    list: readonly ProxyProvider[] | undefined;
  };
}

function resolveImplicitFinalTarget(text: string, document: ConfigDocument | null): string | null {
  if (document?.route?.final !== undefined && document.route.final !== '') {
    return null;
  }

  const nodes = readRules(text);
  for (const rule of toRuleRowsFromNodes(nodes, readRuleNames(text))) {
    const node = nodes[rule.index - 1];
    if (!isRecord(node)) continue;

    const unconditional = rule.recognized && rule.isCatchAll && !rule.invert;
    if (
      unconditional &&
      (node.action === undefined ||
        node.action === 'route' ||
        node.action === 'reject' ||
        node.action === 'hijack-dns' ||
        node.action === 'bypass')
    ) {
      return null;
    }
  }

  return toFinalOutbound(document);
}

function resolveIndirectMemberships(
  directGroups: readonly string[],
  parentsByGroup: ReadonlyMap<string, readonly string[]>
): ServerIndirectMembership[] {
  const indirect: ServerIndirectMembership[] = [];
  const seen = new Set<string>(directGroups);
  const queue: ServerIndirectMembership[] = [];

  for (const direct of directGroups) {
    for (const parent of parentsByGroup.get(direct) ?? []) {
      if (seen.has(parent)) continue;
      seen.add(parent);
      const entry = { group: parent, via: direct };
      indirect.push(entry);
      queue.push(entry);
    }
  }

  for (let index = 0; index < queue.length; index += 1) {
    const current = queue[index];
    for (const parent of parentsByGroup.get(current.group) ?? []) {
      if (seen.has(parent)) continue;
      seen.add(parent);
      const entry = { group: parent, via: current.via };
      indirect.push(entry);
      queue.push(entry);
    }
  }

  return indirect;
}

function toDirectRuleSummary(
  text: string | null,
  tag: string,
  implicitFinal: string | null,
  duplicateConfigTags: ReadonlySet<string>
): { directRuleCount: number; directFinalRoute: boolean } {
  if (text === null || duplicateConfigTags.has(tag)) {
    return { directRuleCount: 0, directFinalRoute: false };
  }

  const references = findOutboundReferences(text, tag);
  const directRuleCount = references.filter((ref) => ref.kind === CONFIG_REFERENCE.Rule).length;
  const explicitFinal = references.some((ref) => ref.kind === CONFIG_REFERENCE.Setting && ref.path === 'route.final');

  return { directRuleCount, directFinalRoute: explicitFinal || implicitFinal === tag };
}

function toGroupUsage(
  group: ProxyGroup,
  params: {
    configStatus: SourceLoadStatus;
    text: string | null;
    simpleAvailable: boolean;
    implicitFinal: string | null;
    configuredByTag: ReadonlyMap<string, ConfiguredOutboundEntry>;
    duplicateConfigTags: ReadonlySet<string>;
    runtimeParents: ReadonlyMap<string, readonly string[]>;
    proxiesStatus: SourceLoadStatus;
    hasIncompleteRuntimeGroup: boolean;
  }
): ResolvedGroupUsage {
  const {
    configStatus,
    text,
    simpleAvailable,
    implicitFinal,
    configuredByTag,
    duplicateConfigTags,
    runtimeParents,
    proxiesStatus,
    hasIncompleteRuntimeGroup,
  } = params;

  if (configStatus === 'pending') {
    return { status: 'pending' };
  }

  if (configStatus === 'unavailable' || text === null) {
    return { status: 'unknown', reason: 'configUnavailable' };
  }

  if (duplicateConfigTags.has(group.name)) {
    return { status: 'unknown', reason: 'duplicateTag' };
  }

  const rawReferences = findOutboundReferences(text, group.name);
  const references: ResolvedGroupReference[] = [];
  const parentGroups = new Map<string, 'config' | 'runtime' | 'both'>();
  let ruleCount = 0;
  let hasFinalRoute = implicitFinal === group.name;

  for (const ref of rawReferences) {
    if (ref.kind === CONFIG_REFERENCE.Rule) {
      ruleCount += 1;
      continue;
    }

    if (ref.kind === CONFIG_REFERENCE.Setting) {
      if (ref.path === 'route.final') {
        hasFinalRoute = true;
      } else {
        references.push({ kind: 'setting', path: ref.path });
      }
      continue;
    }

    if (ref.section === CONFIG_SECTION.Outbounds) {
      const parentEntry = configuredByTag.get(ref.name);
      const isParentGroup =
        ref.name !== group.name &&
        parentEntry !== undefined &&
        toGroupRuntimeType(parentEntry.type) !== null &&
        (parentEntry.members.includes(group.name) || parentEntry.defaultMember === group.name);

      if (isParentGroup) {
        parentGroups.set(ref.name, 'config');
      } else if (ref.name !== group.name) {
        references.push({ kind: 'node', section: ref.section, tag: ref.name, nodeIndex: ref.index });
      }
      continue;
    }

    if (ref.section === CONFIG_SECTION.RuleSet) {
      references.push({ kind: 'ruleSet', tag: ref.name });
    } else if (ref.section === CONFIG_SECTION.Providers) {
      references.push({ kind: 'provider', tag: ref.name, nodeIndex: ref.index });
    } else if (ref.section === CONFIG_SECTION.Dns) {
      references.push({ kind: 'dnsServer', tag: ref.name, nodeIndex: ref.index });
    } else if (ref.section === CONFIG_SECTION.DnsRules) {
      references.push({ kind: 'dnsRule', tag: ref.name, nodeIndex: ref.index });
    } else {
      references.push({ kind: 'node', section: ref.section, tag: ref.name, nodeIndex: ref.index });
    }
  }

  for (const runtimeParent of runtimeParents.get(group.name) ?? []) {
    if (runtimeParent === group.name) continue;
    const existing = parentGroups.get(runtimeParent);
    parentGroups.set(runtimeParent, existing === 'config' ? 'both' : 'runtime');
  }

  const primary: ResolvedGroupReference[] = [];
  if (ruleCount > 0) {
    primary.push({ kind: 'rules', count: ruleCount, targetOutbound: group.name, simpleAvailable });
  }
  if (hasFinalRoute) {
    primary.push({ kind: 'finalRoute' });
  }
  for (const [parentTag, source] of parentGroups) {
    primary.push({ kind: 'group', tag: parentTag, source });
  }

  const orderedReferences = [...primary, ...references];

  if (orderedReferences.length > 0) {
    return { status: 'used', references: orderedReferences };
  }

  if (proxiesStatus === 'ready' && hasIncompleteRuntimeGroup) {
    return { status: 'unknown', reason: 'incompleteRuntime' };
  }

  return { status: 'unused' };
}

function buildMembership(
  tag: string,
  inRuntimeProxies: boolean,
  completeness: MembershipCompleteness,
  directGroupsByTarget: ReadonlyMap<string, readonly string[]>,
  parentsByGroup: ReadonlyMap<string, readonly string[]>,
  text: string | null,
  implicitFinal: string | null,
  duplicateConfigTags: ReadonlySet<string>
): ServerMembership {
  const directGroups = directGroupsByTarget.get(tag) ?? [];
  const indirectGroups = resolveIndirectMemberships(directGroups, parentsByGroup);
  const { directRuleCount, directFinalRoute } = toDirectRuleSummary(
    tag === '' ? null : text,
    tag,
    implicitFinal,
    duplicateConfigTags
  );

  let status: ServerMembershipStatus;
  if (directGroups.length > 0) {
    status = completeness === 'complete' ? 'known' : 'partial';
  } else if (completeness === 'complete' && inRuntimeProxies) {
    status = 'outsideAllGroups';
  } else {
    status = 'unknown';
  }

  return {
    status,
    directGroups,
    indirectGroups,
    directRuleCount,
    directFinalRoute,
  };
}

export function resolveProxiesInventory(input: ProxiesInventoryInput): ProxiesInventory {
  const { config, proxies, providers } = input;
  const configReady = config.status === 'ready' && config.text !== null && config.document !== null;
  const configOutbounds = configReady
    ? readConfiguredOutbounds(config.text ?? '')
    : { entries: [], duplicateTags: new Set<string>() };
  const configProviders = configReady
    ? readConfiguredProviders(config.text ?? '')
    : { tags: [], duplicateTags: new Set<string>() };

  const configuredByTag = new Map<string, ConfiguredOutboundEntry>();
  const manualEntries: ConfiguredOutboundEntry[] = [];
  for (const entry of configOutbounds.entries) {
    if (!configOutbounds.duplicateTags.has(entry.tag)) {
      configuredByTag.set(entry.tag, entry);
      if (isConfigServerType(entry.type)) {
        manualEntries.push(entry);
      }
    }
  }

  const runtimeGroups = proxies.status === 'ready' ? (proxies.runtime?.groups ?? []) : [];
  const runtimeGroupByTag = new Map(runtimeGroups.map((group) => [group.name, group]));
  const hasIncompleteRuntimeGroup = runtimeGroups.some((group) => !group.membersKnown);

  const missingConfiguredGroup =
    configReady &&
    configOutbounds.entries.some(
      (entry) => toGroupRuntimeType(entry.type) !== null && !runtimeGroupByTag.has(entry.tag)
    );
  const duplicateGroupTag =
    configReady &&
    configOutbounds.entries.some(
      (entry) => toGroupRuntimeType(entry.type) !== null && configOutbounds.duplicateTags.has(entry.tag)
    );

  let membershipCompleteness: MembershipCompleteness = 'unavailable';
  if (proxies.status === 'ready') {
    membershipCompleteness =
      configReady && !hasIncompleteRuntimeGroup && !missingConfiguredGroup && !duplicateGroupTag
        ? 'complete'
        : 'incomplete';
  }

  const directGroupsByTarget = new Map<string, string[]>();
  const runtimeParentsByGroup = new Map<string, string[]>();
  const runtimeServers = new Map<string, string>();

  for (const group of runtimeGroups) {
    const seenMembers = new Set<string>();
    for (const memberTag of group.rawMembers) {
      if (seenMembers.has(memberTag)) continue;
      seenMembers.add(memberTag);

      const list = directGroupsByTarget.get(memberTag) ?? [];
      list.push(group.name);
      directGroupsByTarget.set(memberTag, list);

      if (runtimeGroupByTag.has(memberTag) && memberTag !== group.name) {
        const parents = runtimeParentsByGroup.get(memberTag) ?? [];
        parents.push(group.name);
        runtimeParentsByGroup.set(memberTag, parents);
      }
    }

    for (const node of group.nodes) {
      if (isLatencyServer(node) && !runtimeServers.has(node.name)) {
        runtimeServers.set(node.name, node.type);
      }
    }
  }

  for (const node of proxies.status === 'ready' ? (proxies.runtime?.standalone ?? []) : []) {
    if (isLatencyServer(node) && !runtimeServers.has(node.name)) {
      runtimeServers.set(node.name, node.type);
    }
  }

  const groupTuningByTag = new Map<string, { interval?: string; tolerance?: number }>();
  if (configReady && config.text !== null) {
    for (const node of readSectionNodes(config.text, CONFIG_SECTION.Outbounds)) {
      if (!isRecord(node) || typeof node.tag !== 'string' || configOutbounds.duplicateTags.has(node.tag)) continue;
      const interval =
        typeof node.interval === 'string' && node.interval.trim() !== '' ? node.interval.trim() : undefined;
      const tolerance =
        typeof node.tolerance === 'number' && Number.isInteger(node.tolerance) && node.tolerance > 0
          ? node.tolerance
          : undefined;
      if (interval !== undefined || tolerance !== undefined) {
        groupTuningByTag.set(node.tag, {
          ...(interval !== undefined ? { interval } : {}),
          ...(tolerance !== undefined ? { tolerance } : {}),
        });
      }
    }
  }

  const implicitFinal = configReady ? resolveImplicitFinalTarget(config.text ?? '', config.document) : null;
  const groups = new Map<string, ResolvedGroupInfo>();

  for (const group of runtimeGroups) {
    const configEntry = configReady ? configuredByTag.get(group.name) : undefined;
    const configuredType = configEntry === undefined ? null : toGroupRuntimeType(configEntry.type);
    const differsFromRuntime = configuredType !== null && configuredType !== group.type;
    const effectiveType = configuredType ?? group.type;
    const tuning = groupTuningByTag.get(group.name);

    groups.set(group.name, {
      tag: group.name,
      configuredType,
      differsFromRuntime,
      canSelect: group.selectable && effectiveType === 'Selector',
      ...(tuning?.interval !== undefined ? { interval: tuning.interval } : {}),
      ...(tuning?.tolerance !== undefined ? { tolerance: tuning.tolerance } : {}),
      usage: toGroupUsage(group, {
        configStatus: config.status,
        text: config.text,
        simpleAvailable: config.simpleAvailable,
        implicitFinal,
        configuredByTag,
        duplicateConfigTags: configOutbounds.duplicateTags,
        runtimeParents: runtimeParentsByGroup,
        proxiesStatus: proxies.status,
        hasIncompleteRuntimeGroup,
      }),
    });
  }

  const runtimeProviders = providers.status === 'ready' ? (providers.list ?? []) : [];
  const providerClaims = new Map<string, string[]>();
  const providerMemberTypes = new Map<string, string>();

  for (const provider of runtimeProviders) {
    const seenInProvider = new Set<string>();
    for (const member of provider.members) {
      if (!isLatencyServer(member) || seenInProvider.has(member.name)) continue;
      seenInProvider.add(member.name);

      const claims = providerClaims.get(member.name) ?? [];
      claims.push(provider.name);
      providerClaims.set(member.name, claims);
      if (!providerMemberTypes.has(member.name)) {
        providerMemberTypes.set(member.name, member.type);
      }
    }
  }

  const configAnyTags = new Set(configOutbounds.entries.map((entry) => entry.tag));
  const attributedTags = new Set<string>();
  const unknownServers: ResolvedInventoryServer[] = [];
  const unknownSeen = new Set<string>();

  const addUnknown = (tag: string, type: string | null, sourceReason: UnknownSourceReason) => {
    if (unknownSeen.has(tag)) return;
    unknownSeen.add(tag);
    unknownServers.push({
      tag,
      type,
      inRuntimeProxies: runtimeServers.has(tag),
      sourceReason,
      membership: buildMembership(
        tag,
        runtimeServers.has(tag),
        membershipCompleteness,
        directGroupsByTarget,
        runtimeParentsByGroup,
        configReady ? config.text : null,
        implicitFinal,
        configOutbounds.duplicateTags
      ),
    });
  };

  const resolvedProviders: ResolvedProviderSource[] = runtimeProviders.map((provider) => {
    const duplicateProvider = configProviders.duplicateTags.has(provider.name);
    const servers: ResolvedInventoryServer[] = [];
    const seen = new Set<string>();

    for (const member of provider.members) {
      if (!isLatencyServer(member) || seen.has(member.name)) continue;
      seen.add(member.name);

      const claims = providerClaims.get(member.name) ?? [];
      const collidesWithConfig = configReady && configAnyTags.has(member.name);

      if (duplicateProvider || claims.length > 1 || collidesWithConfig) {
        addUnknown(member.name, runtimeServers.get(member.name) ?? member.type, 'collision');
        continue;
      }

      attributedTags.add(member.name);
      const inRuntimeProxies = runtimeServers.has(member.name);
      servers.push({
        tag: member.name,
        type: runtimeServers.get(member.name) ?? member.type,
        inRuntimeProxies,
        membership: buildMembership(
          member.name,
          inRuntimeProxies,
          membershipCompleteness,
          directGroupsByTarget,
          runtimeParentsByGroup,
          configReady ? config.text : null,
          implicitFinal,
          configOutbounds.duplicateTags
        ),
      });
    }

    return { provider, servers };
  });

  const resolvedManualServers: ResolvedInventoryServer[] = [];
  if (configReady) {
    for (const entry of manualEntries) {
      const claims = providerClaims.get(entry.tag) ?? [];
      if (claims.length > 0) {
        addUnknown(entry.tag, runtimeServers.get(entry.tag) ?? entry.type, 'collision');
        continue;
      }

      attributedTags.add(entry.tag);
      const inRuntimeProxies = runtimeServers.has(entry.tag);
      resolvedManualServers.push({
        tag: entry.tag,
        type: runtimeServers.get(entry.tag) ?? entry.type,
        inRuntimeProxies,
        membership: buildMembership(
          entry.tag,
          inRuntimeProxies,
          membershipCompleteness,
          directGroupsByTarget,
          runtimeParentsByGroup,
          config.text,
          implicitFinal,
          configOutbounds.duplicateTags
        ),
      });
    }

    for (const entry of configOutbounds.entries) {
      if (!configOutbounds.duplicateTags.has(entry.tag) || !isConfigServerType(entry.type)) continue;
      addUnknown(entry.tag, runtimeServers.get(entry.tag) ?? entry.type, 'duplicateTag');
    }
  }

  for (const [tag, type] of runtimeServers) {
    if (attributedTags.has(tag) || unknownSeen.has(tag)) continue;

    let reason: UnknownSourceReason = 'unattributedRuntime';
    if (config.status !== 'ready') {
      reason = 'configUnavailable';
    } else if (providers.status !== 'ready') {
      reason = 'providersUnavailable';
    }

    addUnknown(tag, type, reason);
  }

  return {
    groups,
    providers: resolvedProviders,
    manual: {
      status: config.status,
      servers: resolvedManualServers,
    },
    unknown: unknownServers,
    membershipCompleteness,
  };
}
