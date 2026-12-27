import { Link } from '@tanstack/react-router';
import { useCallback, useMemo, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { toast } from 'sonner';

import { CONFIG_SECTION, isGenericSection, useConfig } from '@entities/Config';
import { RuntimeStore, useDaemonInstance, useRuntimeStream } from '@entities/Daemon';
import {
  toOutboundTargets,
  useOutboundMetadata,
  useProxies,
  useProxyLatency,
  useProxyProviders,
  type OutboundMetadataMap,
  type ProxyGroup,
} from '@entities/Proxy';
import { useLatestConfigApplySubmission } from '@features/Config/ConfigApply';
import { useTestProxyDelay } from '@features/Proxy/ProxyDelay';
import {
  PROXY_REALITY_RECOVERY_NS,
  ProxyRealityRecoveryDetails,
  useProxyRealityRecovery,
  type ProxyRecoveryItem,
} from '@features/Proxy/ProxyRealityRecovery';
import { ApiError } from '@shared/api';
import { SHARED_NS } from '@shared/i18n';
import { useLiveRegion } from '@shared/lib/useLiveRegion';
import {
  Badge,
  LiveRegion,
  QueryFailure,
  SkeletonRows,
  SURFACE,
  Tabs,
  TabsContent,
  TabsList,
  TabsTrigger,
} from '@shared/ui';
import { PageHeader } from '@widgets/PageHeader';
import {
  ProxyGroups,
  type ProxyGroupDetails,
  type ProxyGroupUseItem,
  type ProxyNodeDiagnostics,
} from '@widgets/ProxyGroups';

import { PROXIES_NS } from '../i18n/Proxies.namespace.generated';
import {
  resolveProxiesInventory,
  type ResolvedGroupReference,
  type SourceLoadStatus,
} from '../model/Proxies.inventory';
import type { ProxiesLinks } from '../model/Proxies.links';
import { ProxiesSection } from './ProxiesSection';
import { ProxiesSources } from './ProxiesSources';
import { ProxiesUnusedMetadata } from './ProxiesUnusedMetadata';
import { ProxyTestAll } from './ProxyTestAll';

const NOT_FOUND = 404;
const EMPTY_GROUPS: ProxyGroup[] = [];

function toQueryStatus(isPending: boolean, hasData: boolean): SourceLoadStatus {
  if (hasData) return 'ready';
  return isPending ? 'pending' : 'unavailable';
}

function toSettingLink(path: string, links: ProxiesLinks) {
  const section = path.split('.')[0];
  if (isGenericSection(section)) {
    return links.section(section);
  }
  if (section === 'dns') {
    return links.section(CONFIG_SECTION.Dns);
  }
  return links.finalRoute();
}

function toNodeLink(
  section: Extract<ResolvedGroupReference, { kind: 'node' }>['section'],
  tag: string,
  nodeIndex: number,
  links: ProxiesLinks | undefined
) {
  if (links === undefined) return undefined;
  if (section === CONFIG_SECTION.RuleSet) return links.ruleSet(tag);
  if (isGenericSection(section)) return links.section(section, nodeIndex);
  return undefined;
}

function toGroupUseItem(
  ref: ResolvedGroupReference,
  metadata: OutboundMetadataMap | undefined,
  links: ProxiesLinks | undefined
): ProxyGroupUseItem {
  switch (ref.kind) {
    case 'rules':
      return {
        key: `rules:${ref.targetOutbound}`,
        kind: 'rules',
        count: ref.count,
        link: links?.rules(ref.targetOutbound, ref.simpleAvailable),
      };
    case 'finalRoute':
      return {
        key: 'finalRoute',
        kind: 'finalRoute',
        link: links?.finalRoute(),
      };
    case 'group':
      return {
        key: `group:${ref.tag}`,
        kind: 'group',
        tag: ref.tag,
        label: metadata?.get(ref.tag)?.label,
        link: links?.proxy(ref.tag),
      };
    case 'ruleSet':
      return {
        key: `ruleSet:${ref.tag}`,
        kind: 'ruleSet',
        tag: ref.tag,
        link: links?.ruleSet(ref.tag),
      };
    case 'provider':
      return {
        key: `provider:${ref.tag}:${ref.nodeIndex}`,
        kind: 'provider',
        tag: ref.tag,
        link: links?.section(CONFIG_SECTION.Providers, ref.nodeIndex),
      };
    case 'dnsServer':
      return {
        key: `dnsServer:${ref.tag}:${ref.nodeIndex}`,
        kind: 'dnsServer',
        tag: ref.tag,
        link: links?.section(CONFIG_SECTION.Dns, ref.nodeIndex),
      };
    case 'dnsRule':
      return {
        key: `dnsRule:${ref.tag}:${ref.nodeIndex}`,
        kind: 'dnsRule',
        tag: ref.tag,
        link: links?.section(CONFIG_SECTION.DnsRules, ref.nodeIndex),
      };
    case 'node':
      return {
        key: `node:${ref.section}:${ref.tag}:${ref.nodeIndex}`,
        kind: 'node',
        tag: ref.tag,
        link: toNodeLink(ref.section, ref.tag, ref.nodeIndex, links),
      };
    case 'setting':
      return {
        key: `setting:${ref.path}`,
        kind: 'setting',
        path: ref.path,
        link: links === undefined ? undefined : toSettingLink(ref.path, links),
      };
  }
}

export function ProxiesPage({
  highlightedTag,
  links,
}: {
  highlightedTag?: string | undefined;
  links?: ProxiesLinks | undefined;
}) {
  const { t } = useTranslation(PROXIES_NS);
  const { t: tRecovery } = useTranslation(PROXY_REALITY_RECOVERY_NS);
  const proxies = useProxies();
  const providersQuery = useProxyProviders();
  const configQuery = useConfig();
  const metadataQuery = useOutboundMetadata();
  const metadata = metadataQuery.isSuccess ? metadataQuery.data : undefined;
  useRuntimeStream();
  const daemon = useDaemonInstance();
  const pid = RuntimeStore((state) => state.system?.singbox?.pid);
  const latencies = useProxyLatency({ daemon, pid, startedAt: null }, metadata !== undefined);
  const unused = metadata === undefined ? [] : [...metadata].filter(([, entry]) => entry.unused === true);

  const groups = proxies.data?.groups ?? EMPTY_GROUPS;
  const nodes = proxies.data?.standalone ?? [];
  const simpleAvailable = configQuery.data?.config != null;
  const configStatus = toQueryStatus(configQuery.isPending, configQuery.data !== undefined);
  const proxiesStatus = toQueryStatus(proxies.isPending, proxies.data !== undefined);
  const providersStatus = toQueryStatus(providersQuery.isPending, providersQuery.data !== undefined);

  const inventory = useMemo(
    () =>
      resolveProxiesInventory({
        config: {
          status: configStatus,
          text: configQuery.data?.text ?? null,
          document: configQuery.data?.config ?? null,
          simpleAvailable,
        },
        proxies: {
          status: proxiesStatus,
          runtime: proxies.data,
        },
        providers: {
          status: providersStatus,
          list: providersQuery.data,
        },
      }),
    [configStatus, configQuery.data, simpleAvailable, proxiesStatus, proxies.data, providersStatus, providersQuery.data]
  );

  const groupDetails = useMemo(() => {
    const details = new Map<string, ProxyGroupDetails>();

    for (const [tag, info] of inventory.groups) {
      details.set(tag, {
        configuredType: info.configuredType,
        differsFromRuntime: info.differsFromRuntime,
        canSelect: info.canSelect,
        ...(info.interval !== undefined ? { interval: info.interval } : {}),
        ...(info.tolerance !== undefined ? { tolerance: info.tolerance } : {}),
        use:
          info.usage.status === 'used'
            ? {
                status: 'used',
                items: info.usage.references.map((ref) => toGroupUseItem(ref, metadata, links)),
              }
            : info.usage,
      });
    }

    return details;
  }, [inventory.groups, links, metadata]);
  const submission = useLatestConfigApplySubmission();
  const testServer = useTestProxyDelay();
  const recovery = useProxyRealityRecovery({ nodes, submission, testServer: testServer.mutateAsync });
  const [checkedGroups, setCheckedGroups] = useState<ReadonlyMap<string, string>>(() => new Map());
  const [tab, setTab] = useState<'groups' | 'sources'>('groups');
  const [lastHighlighted, setLastHighlighted] = useState(highlightedTag);
  if (highlightedTag !== lastHighlighted) {
    setLastHighlighted(highlightedTag);
    if (highlightedTag !== undefined) {
      setTab('groups');
    }
  }
  const groupByNode = useMemo(() => {
    const locations = new Map<string, string>();

    for (const group of groups) {
      for (const node of group.nodes) {
        if (!locations.has(node.name) || checkedGroups.get(node.name) === group.name) {
          locations.set(node.name, group.name);
        }
      }
    }

    return locations;
  }, [checkedGroups, groups]);
  const recoveryByTag = new Map(recovery.map((item) => [item.tag, item]));
  const diagnosticForNode: ProxyNodeDiagnostics = (tag, group) => {
    const item = recoveryByTag.get(tag);
    if (item === undefined || groupByNode.get(tag) !== group) return undefined;

    const statusLabel: Partial<Record<ProxyRecoveryItem['state'], string>> = {
      'no-response': tRecovery('recovery.noResponse'),
      'probe-error': tRecovery('recovery.probeError'),
      ready: tRecovery('recovery.verify'),
      restored: tRecovery('recovery.verify'),
      checking: tRecovery('recovery.checking'),
    };
    const label = statusLabel[item.state];

    return {
      label: tRecovery('recovery.open', { tag }),
      content: <ProxyRealityRecoveryDetails item={item} />,
      ...(label === undefined ? {} : { status: { label, failed: item.state === 'no-response' } }),
    };
  };

  const onGroupTestStart = (group: string, names: readonly string[]) => {
    setCheckedGroups((current) => {
      const next = new Map(current);
      for (const name of names) next.set(name, group);
      return next;
    });
  };
  // The result of an action is visible to the eye — a node mark, a latency number — and
  // for a screen reader one region per screen announces it.
  const { message, announce } = useLiveRegion();

  const onSelected = useCallback(
    (group: string, node: string) => {
      announce(t('announce.selected', { group, node }));
    },
    [announce, t]
  );

  const onTested = useCallback(
    (group: string) => {
      announce(t('announce.tested', { group }));
    },
    [announce, t]
  );

  const onTestedAll = useCallback(() => {
    announce(t('announce.testedAll'));
  }, [announce, t]);

  const onMetadataSaved = useCallback(
    (tag: string, label?: string) => {
      const text =
        label === undefined
          ? t('toast.outboundMetadata.saved', { ns: SHARED_NS })
          : t('toast.outboundMetadata.named', { ns: SHARED_NS, tag, label });

      toast.success(text);
      announce(text);
    },
    [announce, t]
  );

  const onTestedOutbounds = useCallback(() => {
    announce(t('announce.testedOutbounds'));
  }, [announce, t]);

  return (
    <>
      <PageHeader title={t('section.proxies', { ns: SHARED_NS })}>
        {links?.howItWorks !== undefined && (
          <Link
            {...links.howItWorks()}
            className='text-sm text-muted-foreground underline-offset-4 hover:text-foreground hover:underline focus-visible:ring-3 focus-visible:ring-ring/50 focus-visible:outline-none pointer-coarse:inline-flex pointer-coarse:min-h-11 pointer-coarse:items-center'
          >
            {t('howItWorks')}
          </Link>
        )}
      </PageHeader>

      <LiveRegion message={message} />

      <div className='flex min-h-0 grow flex-col gap-5 overflow-y-auto px-4 py-5 *:shrink-0 sm:px-6'>
        <Tabs
          value={tab}
          onValueChange={(next: unknown) => {
            if (next === 'groups' || next === 'sources') setTab(next);
          }}
          className='flex w-full max-w-[90rem] min-w-0 flex-col gap-5'
        >
          <TabsList aria-label={t('tabs.label')} className='w-fit max-w-full'>
            <TabsTrigger value='groups'>{t('tabs.groups')}</TabsTrigger>
            <TabsTrigger value='sources'>
              {t('tabs.sources')}
              {unused.length > 0 && (
                <Badge variant='secondary' className='ms-1.5 font-mono tabular-nums'>
                  {unused.length}
                </Badge>
              )}
            </TabsTrigger>
          </TabsList>

          <TabsContent value='groups' className='flex min-w-0 flex-col gap-5'>
            {proxies.isPending && <SkeletonRows className={SURFACE} />}

            {proxies.isLoadingError && <QueryFailure messageKey='source.proxies' query={proxies} />}
            {metadataQuery.isLoadingError &&
              !(metadataQuery.error instanceof ApiError && metadataQuery.error.status === NOT_FOUND) && (
                <QueryFailure messageKey='source.outboundMetadata' query={metadataQuery} />
              )}

            {proxies.isSuccess && (
              <ProxiesSection
                title={t('groups.title')}
                actions={
                  <ProxyTestAll
                    groups={groups}
                    nodes={nodes}
                    onTested={onTestedAll}
                    onTestStart={() => {
                      setCheckedGroups(new Map());
                    }}
                  />
                }
              >
                <ProxyGroups
                  groups={groups}
                  nodes={nodes}
                  highlightedTag={highlightedTag}
                  onSelected={onSelected}
                  onTested={onTested}
                  onTestedOutbounds={onTestedOutbounds}
                  onGroupTestStart={onGroupTestStart}
                  diagnosticForNode={diagnosticForNode}
                  metadata={metadata}
                  groupDetails={groupDetails}
                  latencies={latencies.data?.servers}
                  onMetadataSaved={onMetadataSaved}
                  standaloneDiagnostics={nodes.filter(
                    (node) => !groupByNode.has(node.name) && recoveryByTag.has(node.name)
                  )}
                />
              </ProxiesSection>
            )}
          </TabsContent>

          <TabsContent value='sources' className='flex min-w-0 flex-col gap-5'>
            <ProxiesSources
              inventory={inventory}
              providersQuery={providersQuery}
              configQuery={configQuery}
              providers={providersQuery.data}
              metadata={metadata}
              links={links}
              simpleAvailable={simpleAvailable}
            />
            {metadata !== undefined && unused.length > 0 && (
              <ProxiesUnusedMetadata
                entries={unused}
                metadata={metadata}
                runtimeTags={toOutboundTargets(proxies.data)}
                announce={announce}
              />
            )}
          </TabsContent>
        </Tabs>
      </div>
    </>
  );
}
