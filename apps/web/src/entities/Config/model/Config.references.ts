import type { JSONPath } from 'jsonc-parser';

import { TAG_REFERENCE_LOOPS, TAG_REFERENCE_PATHS } from '@shared/api/generated';

import { NODE_LISTS, nodeNameOf, valueAt, type NodeListSection } from './Config.changes';
import { findValue, RULES_PATH } from './Config.model';

export const CONFIG_REFERENCE = {
  Rule: 'rule',
  Node: 'node',
  Setting: 'setting',
} as const;

/** A place in the config that names a node by its tag. `index` of a rule is from one. */
export type ConfigReference =
  | { kind: typeof CONFIG_REFERENCE.Rule; index: number }
  | { kind: typeof CONFIG_REFERENCE.Node; section: NodeListSection; name: string }
  | { kind: typeof CONFIG_REFERENCE.Setting; path: string };

/** An outbound-targeting reference in the config; `index` is one-based for rules and section lists. */
export type OutboundReference =
  | { kind: typeof CONFIG_REFERENCE.Rule; index: number }
  | { kind: typeof CONFIG_REFERENCE.Node; section: NodeListSection; name: string; index: number }
  | { kind: typeof CONFIG_REFERENCE.Setting; path: string };

const ARRAY_INDEX = '*';
const MAP_KEY = '{}';
const OUTBOUND_REFERENCE_KEYS: ReadonlySet<string> = new Set([
  'outbound',
  'outbounds',
  'default',
  'detour',
  'download_detour',
  'external_ui_download_detour',
]);
const OUTBOUND_REFERENCE_PATHS = TAG_REFERENCE_PATHS.filter((path) => {
  const key = path.at(-1);

  return key !== undefined && (OUTBOUND_REFERENCE_KEYS.has(key) || (key === 'final' && path[0] !== 'dns'));
});

function matches(pattern: readonly string[], segments: readonly string[]): boolean {
  return pattern.every((key, index) => key === segments[index] || (key === MAP_KEY && segments[index] !== ARRAY_INDEX));
}

function loopAt(segments: readonly string[]) {
  return TAG_REFERENCE_LOOPS.find(({ from }) => from.length < segments.length && matches(from, segments));
}

/** Whether the schema marks the value at `path` as a tag reference. */
function isReference(path: JSONPath, patterns = TAG_REFERENCE_PATHS): boolean {
  let segments = path.map((key) => (typeof key === 'number' ? ARRAY_INDEX : key));

  for (let loop = loopAt(segments); loop !== undefined; loop = loopAt(segments)) {
    segments = [...loop.to, ...segments.slice(loop.from.length)];
  }

  return patterns.some((pattern) => pattern.length === segments.length && matches(pattern, segments));
}

function collectPaths(
  value: unknown,
  tag: string,
  path: JSONPath,
  found: JSONPath[],
  patterns = TAG_REFERENCE_PATHS
): void {
  if (value === tag) {
    if (isReference(path, patterns)) {
      found.push(path);
    }

    return;
  }

  if (Array.isArray(value)) {
    const items: readonly unknown[] = value;

    if (items.includes(tag) && isReference(path, patterns)) {
      found.push(path);

      return;
    }

    items.forEach((item, index) => {
      collectPaths(item, tag, [...path, index], found, patterns);
    });

    return;
  }

  if (typeof value === 'object' && value !== null) {
    for (const [key, item] of Object.entries(value)) {
      collectPaths(item, tag, [...path, key], found, patterns);
    }
  }
}

function isStrictPathPrefix(path: JSONPath, prefix: JSONPath): boolean {
  return prefix.length < path.length && prefix.every((key, index) => path[index] === key);
}

function toOutboundReference(root: unknown, path: JSONPath): OutboundReference {
  if (isStrictPathPrefix(path, RULES_PATH)) {
    return { kind: CONFIG_REFERENCE.Rule, index: Number(path[RULES_PATH.length]) + 1 };
  }

  const list = NODE_LISTS.find((item) => isStrictPathPrefix(path, item.path));

  if (list !== undefined) {
    const index = Number(path[list.path.length]);

    return {
      kind: CONFIG_REFERENCE.Node,
      section: list.section,
      name: nodeNameOf(valueAt(root, [...list.path, index]), index),
      index: index + 1,
    };
  }

  return { kind: CONFIG_REFERENCE.Setting, path: path.join('.') };
}

function toReference(root: unknown, path: JSONPath): ConfigReference {
  const reference = toOutboundReference(root, path);

  if (reference.kind === CONFIG_REFERENCE.Node) {
    return { kind: reference.kind, section: reference.section, name: reference.name };
  }

  return reference;
}

function collectUniqueReferences<T>(
  text: string,
  tag: string,
  patterns: readonly (readonly string[])[],
  mapReference: (root: unknown, path: JSONPath) => T
): T[] {
  const root = findValue(text, []);
  const paths: JSONPath[] = [];

  if (tag === '') {
    return [];
  }

  collectPaths(root, tag, [], paths, patterns);

  const seen = new Set<string>();

  return paths
    .map((path) => mapReference(root, path))
    .filter((reference) => {
      const key = JSON.stringify(reference);

      if (seen.has(key)) {
        return false;
      }

      seen.add(key);

      return true;
    });
}

/**
 * Places that name `tag` in a field the schema marks as a tag reference: a rule outbound,
 * a group member, `route.final`. A field that only happens to hold the same string is
 * not counted. Each place is named once.
 */
export function findReferences(text: string, tag: string): ConfigReference[] {
  return collectUniqueReferences(text, tag, TAG_REFERENCE_PATHS, toReference);
}

/**
 * Places that name `tag` in an outbound-targeting field (`outbound`, `outbounds`, `default`,
 * `detour`, `download_detour`, `route.final`, etc.), excluding rule-set, inbound, DNS-server and
 * provider namespaces.
 */
export function findOutboundReferences(text: string, tag: string): OutboundReference[] {
  return collectUniqueReferences(text, tag, OUTBOUND_REFERENCE_PATHS, toOutboundReference);
}

const DNS_REFERENCES = TAG_REFERENCE_PATHS.filter((path) => {
  const key = path.at(-1);
  return (
    key?.endsWith('domain_resolver') === true ||
    key === 'server' ||
    (path[0] === 'dns' && (key === 'final' || key === 'servers'))
  );
});

export function dnsResolverReferenceTags(root: unknown): Set<string> {
  const references = new Set<string>();
  function visit(node: unknown, path: JSONPath) {
    if (typeof node === 'string') {
      if (isReference(path, DNS_REFERENCES)) references.add(node);
    } else if (Array.isArray(node)) {
      const items: readonly unknown[] = node;
      if (isReference(path, DNS_REFERENCES)) {
        for (const item of items) if (typeof item === 'string') references.add(item);
      } else {
        items.forEach((item, index) => {
          visit(item, [...path, index]);
        });
      }
    } else if (typeof node === 'object' && node !== null) {
      for (const [key, value] of Object.entries(node)) visit(value, [...path, key]);
    }
  }
  visit(root, []);
  return references;
}
