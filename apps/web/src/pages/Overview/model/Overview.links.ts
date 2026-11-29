import type { PageLink, StaticPagePath } from '@shared/lib/navigation';

export interface OverviewLinks {
  diagnostics: StaticPagePath;
  proxies: StaticPagePath;
  connections: StaticPagePath;
  logs: StaticPagePath;
  rules: (outbound: string, simple: boolean) => PageLink & { hash?: string };
  ruleSet: (set: string) => PageLink;
  proxy: (tag: string) => PageLink;
  device: (address: string) => PageLink;
}
