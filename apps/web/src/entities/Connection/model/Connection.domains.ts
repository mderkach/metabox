import { useStore } from '@shared/lib/state';

import { connectionDestinationOf, type ConnectionRow } from './Connection.model';
import { ConnectionStore } from './Connection.store';

const DOMAIN_LIMIT = 50;
const MAX_DOMAIN_LENGTH = 253;
const ROOT_DOT = /\.$/;
const NUMERIC_ADDRESS = /^[\d.]+$/;
const HOST_LABEL = /^[\p{L}\p{N}](?:[\p{L}\p{M}\p{N}-]{0,61}[\p{L}\p{M}\p{N}])?$/u;
const NO_DOMAINS: readonly string[] = [];
const bySnapshot = new WeakMap<readonly ConnectionRow[], readonly string[]>();

export function connectionDomainKey(domain: string): string {
  return domain.trim().replace(ROOT_DOT, '').toLowerCase();
}

export function connectionDomains(rows: readonly Pick<ConnectionRow, 'host' | 'startedAt'>[]): readonly string[] {
  const newestByDomain = new Map<string, number>();

  for (const row of rows) {
    const domain = connectionDomainKey(connectionDestinationOf(row));

    if (
      domain.length > MAX_DOMAIN_LENGTH ||
      NUMERIC_ADDRESS.test(domain) ||
      !domain.split('.').every((label) => HOST_LABEL.test(label))
    ) {
      continue;
    }

    const startedAt = Number.isFinite(row.startedAt) ? row.startedAt : Number.NEGATIVE_INFINITY;
    const previous = newestByDomain.get(domain);

    if (previous === undefined || startedAt > previous) {
      newestByDomain.set(domain, startedAt);
    }
  }

  return [...newestByDomain]
    .sort(([left, leftAt], [right, rightAt]) => rightAt - leftAt || left.localeCompare(right))
    .slice(0, DOMAIN_LIMIT)
    .map(([domain]) => domain);
}

export function useConnectionDomains(enabled: boolean): readonly string[] {
  return useStore(ConnectionStore, (state) => {
    if (!enabled || !state.hasCurrentSnapshot) {
      return NO_DOMAINS;
    }

    const cached = bySnapshot.get(state.active);

    if (cached !== undefined) {
      return cached;
    }

    const domains = connectionDomains(state.active);
    bySnapshot.set(state.active, domains);

    return domains;
  });
}
