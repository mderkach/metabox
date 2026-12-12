import type { JSONPath } from 'jsonc-parser';

import { isRecord } from '@shared/lib/isRecord';

import {
  CONFIG_SECTION,
  findValue,
  readListableTags,
  readRuleSets,
  readSectionNodes,
  type ConfigSection,
} from './Config.model';

const NODE_PATH_LENGTH = 2;

const CACHE_WRITER_TYPE: Readonly<Partial<Record<ConfigSection, string>>> = {
  [CONFIG_SECTION.Providers]: 'remote',
  [CONFIG_SECTION.RuleSet]: 'remote',
  [CONFIG_SECTION.Endpoints]: 'warp',
  [CONFIG_SECTION.Outbounds]: 'masque',
};

/** Whether a node in `section` with the given `type` reads and writes the shared `rule_set` cache bucket. */
export function isCacheWriterNode(section: ConfigSection, type: unknown): boolean {
  return typeof type === 'string' && CACHE_WRITER_TYPE[section] === type;
}

function effectiveTag(tag: unknown, index: number): string {
  return typeof tag === 'string' && tag !== '' ? tag : String(index);
}

function readIndexedWriterTags(
  text: string,
  section: typeof CONFIG_SECTION.Providers | typeof CONFIG_SECTION.Endpoints | typeof CONFIG_SECTION.Outbounds,
  wantType: string,
  exceptIndex?: number
): string[] {
  return readSectionNodes(text, section).flatMap((node, index) =>
    index !== exceptIndex && isRecord(node) && node.type === wantType ? [effectiveTag(node.tag, index)] : []
  );
}

function readRemoteRuleSetTags(text: string, exceptIndex?: number): string[] {
  return readRuleSets(text).flatMap((node, index) =>
    index !== exceptIndex && isRecord(node) && node.type === 'remote' ? readListableTags(node.tag) : []
  );
}

/** Collects effective bare tag keys across all four shared `rule_set` cache bucket writers. */
export function readCacheWriterTags(text: string, exclude?: { section: ConfigSection; index?: number }): string[] {
  return [
    ...readIndexedWriterTags(
      text,
      CONFIG_SECTION.Providers,
      'remote',
      exclude?.section === CONFIG_SECTION.Providers ? exclude.index : undefined
    ),
    ...readRemoteRuleSetTags(text, exclude?.section === CONFIG_SECTION.RuleSet ? exclude.index : undefined),
    ...readIndexedWriterTags(
      text,
      CONFIG_SECTION.Endpoints,
      'warp',
      exclude?.section === CONFIG_SECTION.Endpoints ? exclude.index : undefined
    ),
    ...readIndexedWriterTags(
      text,
      CONFIG_SECTION.Outbounds,
      'masque',
      exclude?.section === CONFIG_SECTION.Outbounds ? exclude.index : undefined
    ),
  ];
}

/**
 * Shared-cache tag reservations for a section (and optional node `type`).
 * When `nodeType` is given and does not write to the shared cache bucket, returns `[]`.
 */
export function readSubscriptionTagReservations(
  text: string,
  section: ConfigSection,
  exceptIndex?: number,
  nodeType?: unknown
): string[] {
  if (!(section in CACHE_WRITER_TYPE)) {
    return [];
  }
  if (nodeType !== undefined && !isCacheWriterNode(section, nodeType)) {
    return [];
  }

  return readCacheWriterTags(text, { section, index: exceptIndex });
}

/**
 * Checks whether editing the node at `path` to `(nextTag, nextType)` collides with another
 * shared-cache writer. An unchanged tag on an existing cache writer stays editable in other
 * fields so the configuration can be repaired step by step.
 */
export function hasSubscriptionTagConflict(
  text: string,
  path: JSONPath,
  nextTag: unknown,
  nextType?: unknown
): boolean {
  const [section, index] = path;

  if (
    path.length !== NODE_PATH_LENGTH ||
    typeof index !== 'number' ||
    (section !== CONFIG_SECTION.Providers &&
      section !== CONFIG_SECTION.Endpoints &&
      section !== CONFIG_SECTION.Outbounds)
  ) {
    return false;
  }

  const beforeType: unknown = findValue(text, [...path, 'type']);
  const afterType = nextType === undefined ? beforeType : nextType;
  if (!isCacheWriterNode(section, afterType)) {
    return false;
  }

  const before = effectiveTag(findValue(text, [...path, 'tag']), index);
  const after = effectiveTag(nextTag, index);
  const enteredCacheWriter = !isCacheWriterNode(section, beforeType) && isCacheWriterNode(section, afterType);

  if (after === before && !enteredCacheWriter) {
    return false;
  }

  return readCacheWriterTags(text, { section, index }).includes(after);
}
