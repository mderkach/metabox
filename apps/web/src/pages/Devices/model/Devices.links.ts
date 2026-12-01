import type { PageLink } from '@shared/lib/navigation';

export interface DevicesLinks {
  connectionLink: (source: string) => PageLink;
  addRuleLink: (device: string) => PageLink;
}
