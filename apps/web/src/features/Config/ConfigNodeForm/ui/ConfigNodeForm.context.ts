import { createContext } from 'react';

import type { NodeRegistry } from '@entities/Config';

/** Type of the error set by a raw field with unparsed JSON. */
export const RAW_PARSE_ERROR = 'parse';

/**
 * Stable per-form map of raw-JSON fields with parse errors (field name -> last valid value)
 * used to block writes while preserving previous form state without triggering context rerenders.
 */
export const RawFailuresContext = createContext<Map<string, unknown>>(new Map());

/** Registry of the node the form edits; `null` for a field outside a node form. */
export const NodeRegistryContext = createContext<NodeRegistry | null>(null);

export const NodeFieldScopeContext = createContext<{
  registry: string;
  type: string | undefined;
  prefix: string;
  transport?: 'xhttp';
}>({ registry: 'root', type: undefined, prefix: '' });

export const LegacyNodeFieldsContext = createContext<{
  configured: ReadonlySet<string>;
  remove: (name: string, label: string) => boolean;
}>({ configured: new Set(), remove: () => false });

export interface NodeFieldRevealRequest {
  readonly id: number;
  readonly name: string;
}

export const NodeFieldRevealContext = createContext<NodeFieldRevealRequest | null>(null);

export function matchesRevealTarget(containerName: string, targetName: string): boolean {
  return targetName === containerName || targetName.startsWith(`${containerName}.`);
}
