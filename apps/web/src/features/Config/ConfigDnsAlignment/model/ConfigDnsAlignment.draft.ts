import { useQuery, useQueryClient } from '@tanstack/react-query';
import type { JSONPath } from 'jsonc-parser';
import { useDeferredValue, useMemo, useState } from 'react';

import {
  analyzeDnsRouteAlignment,
  parseConfig,
  planDnsAlignmentRepair,
  replaceReviewedDraft,
  useConfigStale,
  type DnsAlignmentFinding,
  type DnsAlignmentOptions,
  type DnsAlignmentSummary,
} from '@entities/Config';
import { getDaemonStatusOptions } from '@entities/Daemon';
import {
  describeURL,
  getRuleSetCatalogOptions,
  RULE_SET_LIST_KIND,
  toRuleSetCatalog,
  type RuleSetCatalog,
} from '@entities/RuleSet';
import { jsonPathLocator, lineOfOffset } from '@shared/lib/jsonc';

export interface DnsAlignmentRawSearch {
  rule?: number;
  dnsRule?: number;
  dnsDefault?: boolean;
  finding?: string;
}

export function findingRawSearch(finding: DnsAlignmentFinding): DnsAlignmentRawSearch {
  if (finding.dnsMatch.kind === 'rule') {
    return {
      rule: finding.routeRuleIndex + 1,
      dnsRule: finding.dnsMatch.index + 1,
      finding: finding.id,
    };
  }
  return {
    rule: finding.routeRuleIndex + 1,
    dnsDefault: true,
    finding: finding.id,
  };
}

export function jsonPathLine(text: string, path: JSONPath): number | null {
  const offset = jsonPathLocator(text)(path);
  return offset === null ? null : lineOfOffset(text, offset);
}

export type DnsAlignmentFeedback = {
  kind: 'staged' | 'stale' | 'failed';
  findingId: string;
  originText: string;
  nextText?: string;
};

function collectDomainRuleSetTags(text: string, catalog: RuleSetCatalog | undefined): ReadonlySet<string> {
  const tags = new Set<string>();
  const { config } = parseConfig(text);
  for (const set of config?.route?.rule_set ?? []) {
    if (typeof set.tag !== 'string' || set.tag === '') continue;
    if (catalog !== undefined && 'url' in set && typeof set.url === 'string') {
      const desc = describeURL(catalog, set.url);
      if (desc.kind === RULE_SET_LIST_KIND.Geosite) {
        tags.add(set.tag);
      }
    }
  }
  for (const provider of catalog?.providers ?? []) {
    for (const list of provider.lists) {
      if (list.kind !== RULE_SET_LIST_KIND.Geosite) continue;
      for (const category of list.categories) {
        tags.add(`${list.prefix}${category}`);
      }
    }
  }
  return tags;
}

export function useDnsAlignmentAnalysis(text: string): {
  summary: DnsAlignmentSummary;
  coreVersion: string | undefined;
  options: DnsAlignmentOptions;
} {
  const deferredText = useDeferredValue(text);
  const status = useQuery(getDaemonStatusOptions());
  const needsCatalog = useMemo(() => deferredText.includes('rule_set'), [deferredText]);
  const catalog = useQuery({
    ...getRuleSetCatalogOptions(),
    select: toRuleSetCatalog,
    enabled: needsCatalog,
  });
  const core = status.isSuccess ? status.data.core : undefined;
  const coreVersion = core?.type === 'sing-box' && core.variant === 'extended' ? core.version : undefined;

  const domainRuleSetTags = useMemo(
    () => collectDomainRuleSetTags(deferredText, catalog.data),
    [deferredText, catalog.data]
  );
  const options = useMemo<DnsAlignmentOptions>(() => ({ domainRuleSetTags }), [domainRuleSetTags]);
  const summary = useMemo(
    () => analyzeDnsRouteAlignment(deferredText, coreVersion, options),
    [deferredText, coreVersion, options]
  );

  return { summary, coreVersion, options };
}

export function useDnsAlignmentRepair(text: string) {
  const client = useQueryClient();
  const statusOptions = getDaemonStatusOptions();
  const { summary, coreVersion, options } = useDnsAlignmentAnalysis(text);
  const stale = useConfigStale();
  const [feedback, setFeedback] = useState<DnsAlignmentFeedback | null>(null);

  if (feedback !== null && text !== feedback.originText && text !== feedback.nextText) {
    setFeedback(null);
  }

  function stageRepair(findingId: string) {
    const latest = client.getQueryState(statusOptions.queryKey);
    const latestCore = latest?.data?.core;
    const latestVersion =
      latestCore?.type === 'sing-box' && latestCore.variant === 'extended' ? latestCore.version : undefined;

    if (latest?.status !== 'success' || latestVersion !== coreVersion) {
      setFeedback({ kind: 'stale', findingId, originText: text });
      return;
    }

    const result = planDnsAlignmentRepair(text, latestVersion, findingId, options);
    if (!result.ok) {
      setFeedback({ kind: result.reason === 'stale' ? 'stale' : 'failed', findingId, originText: text });
      return;
    }

    if (!replaceReviewedDraft(text, result.text)) {
      setFeedback({ kind: 'stale', findingId, originText: text });
      return;
    }

    setFeedback({ kind: 'staged', findingId, originText: text, nextText: result.text });
  }

  return { summary, stale, feedback, stageRepair };
}
