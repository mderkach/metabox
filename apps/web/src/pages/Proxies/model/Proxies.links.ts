import type { GenericSection } from '@entities/Config';
import type { PageLink } from '@shared/lib/navigation';

export interface ProxiesLinks {
  howItWorks?: () => PageLink;
  rules: (outbound: string, simple: boolean) => PageLink & { hash?: string };
  finalRoute: () => PageLink;
  proxy: (highlight: string) => PageLink;
  ruleSet: (set: string) => PageLink;
  section: (section: GenericSection, node?: number) => PageLink;
}
