import type { DiagnosticsSearch } from '@entities/Diag';
import type { RuleSetReferenceLink } from '@entities/RuleSet';
import type { DnsAlignmentRawSearch } from '@features/Config/ConfigDnsAlignment';
import type { StaticPagePath, PageLink } from '@shared/lib/navigation';

export interface SimpleRoutesLinks {
  self: StaticPagePath;
  help: StaticPagePath;
  proxies: StaticPagePath;
  providers: PageLink;
  raw?: (search: DnsAlignmentRawSearch) => PageLink;
  device?: (device: string) => PageLink;
  rule: (rule: number) => PageLink;
  diagnostics: (search: DiagnosticsSearch) => PageLink;
}

export interface SimpleRuleNavigation {
  links: Pick<SimpleRoutesLinks, 'self' | 'rule' | 'diagnostics'>;
  referenceLink: RuleSetReferenceLink;
  onOutboundChange: (outbound: string | undefined) => void;
}
