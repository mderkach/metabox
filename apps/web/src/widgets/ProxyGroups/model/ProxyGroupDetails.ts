import type { PageLink } from '@shared/lib/navigation';

export type ProxyGroupUseLink = PageLink & { hash?: string };

export type ProxyGroupUseItem =
  | { key: string; kind: 'rules'; count: number; link?: ProxyGroupUseLink }
  | { key: string; kind: 'finalRoute'; link?: ProxyGroupUseLink }
  | { key: string; kind: 'group'; tag: string; label?: string; link?: ProxyGroupUseLink }
  | { key: string; kind: 'ruleSet'; tag: string; link?: ProxyGroupUseLink }
  | { key: string; kind: 'provider'; tag: string; link?: ProxyGroupUseLink }
  | { key: string; kind: 'dnsServer'; tag: string; link?: ProxyGroupUseLink }
  | { key: string; kind: 'dnsRule'; tag: string; link?: ProxyGroupUseLink }
  | { key: string; kind: 'node'; tag: string; link?: ProxyGroupUseLink }
  | { key: string; kind: 'setting'; path: string; link?: ProxyGroupUseLink };

export type ProxyGroupUseState =
  | { status: 'pending' }
  | { status: 'unknown'; reason: 'configUnavailable' | 'duplicateTag' | 'incompleteRuntime' }
  | { status: 'unused' }
  | { status: 'used'; items: readonly ProxyGroupUseItem[] };

export interface ProxyGroupDetails {
  configuredType: string | null;
  differsFromRuntime: boolean;
  canSelect: boolean;
  interval?: string;
  tolerance?: number;
  use: ProxyGroupUseState;
}
