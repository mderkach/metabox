import {
  applyEdits,
  findNodeAtLocation,
  getNodeValue,
  modify,
  parseTree,
  type FormattingOptions,
  type JSONPath,
  type ModificationOptions,
  type Node,
  type ParseError,
} from 'jsonc-parser';
import { z } from 'zod';

import type { Config } from '@shared/api/generated';
import { detectIndent } from '@shared/lib/jsonc';

import { insertElement, moveElement, nameElement, readElementNames, removeElement } from './Config.array';

/** Indent and line break of the source file: inserted nodes are formatted like the rest of it. */
function detectFormatting(text: string): FormattingOptions {
  return { ...detectIndent(text), eol: text.includes('\r\n') ? '\r\n' : '\n' };
}

function edit(text: string, path: JSONPath, value: unknown, options?: ModificationOptions): string {
  return applyEdits(text, modify(text, path, value, { formattingOptions: detectFormatting(text), ...options }));
}

function isValidDocument(text: string): boolean {
  const errors: ParseError[] = [];
  const root = parseTree(text, errors, { allowTrailingComma: true });

  return root !== undefined && errors.length === 0;
}

/**
 * Writes a value at a path without touching the rest of the text.
 *
 * The node at the path may be absent, and then it is created. Returns the new
 * text: it is exactly what goes as the `POST /api/apply` body, so rebuilding
 * the config from the parsed model is not allowed.
 */
export function setValue(text: string, path: JSONPath, value: unknown): string {
  return edit(text, path, value);
}

/**
 * Copies the device's spelling of a rebased value. A missing parent can travel with it
 * when it only wraps that value. Other shapes use the regular document edit.
 */
export function copyDeviceValue(draft: string, device: string, path: JSONPath): string | null {
  const draftTree = parseTree(draft);
  const deviceTree = parseTree(device);
  if (draftTree === undefined || deviceTree === undefined) return null;

  let source = findNodeAtLocation(deviceTree, path);
  if (source === undefined) return null;

  const target = findNodeAtLocation(draftTree, path);
  if (target !== undefined) {
    const content = device.slice(source.offset, source.offset + source.length);
    return applyEdits(draft, [{ offset: target.offset, length: target.length, content }]);
  }

  let parentPath = path.slice(0, -1);
  let targetParent = findNodeAtLocation(draftTree, parentPath);
  while (targetParent === undefined) {
    const wrapper: Node | undefined = source.parent?.parent;
    if (wrapper?.type !== 'object' || wrapper.children?.length !== 1) return null;

    source = wrapper;
    parentPath = parentPath.slice(0, -1);
    targetParent = findNodeAtLocation(draftTree, parentPath);
  }

  const property = source.parent;
  const sourceParent = property?.parent;
  if (property?.type !== 'property' || sourceParent?.type !== 'object' || targetParent.type !== 'object') {
    return null;
  }

  const before = device.slice(sourceParent.offset + 1, property.offset);
  const whitespace = before.slice(before.trimEnd().length);
  const member = whitespace + device.slice(property.offset, property.offset + property.length);
  const last = targetParent.children?.at(-1);
  if (sourceParent.children?.[0] !== property && last !== undefined) {
    return applyEdits(draft, [{ offset: last.offset + last.length, length: 0, content: ',' + member }]);
  }

  const offset = targetParent.offset + 1;
  const comma = draft.slice(offset).trimStart().startsWith('}') ? '' : ',';
  return applyEdits(draft, [{ offset, length: 0, content: member + comma }]);
}

/**
 * Deletes a node by path: an array element or an object member. An element of a
 * list goes together with its comma and comments, and the neighbours keep their
 * text: `modify` would reformat the next one. `null` refuses an unsafe edit.
 */
export function removeValue(text: string, path: JSONPath): string | null {
  if (!isValidDocument(text)) return null;

  const removed = removeElement(text, path);

  return removed === undefined ? edit(text, path, undefined) : removed;
}

/** Reads a node value by path. `undefined` means no node. */
export function findValue(text: string, path: JSONPath): unknown {
  const root = parseTree(text);

  if (root === undefined) {
    return undefined;
  }

  const node = findNodeAtLocation(root, path);

  return node === undefined ? undefined : getNodeValue(node);
}

/**
 * Inserts an element into an array at the position from the path, instead of
 * rewriting the one that is there. The neighbours keep their text: `modify`
 * would reformat the previous one; it is left only for a list that is empty or
 * absent, where there are no neighbours. `null` refuses an unsafe edit.
 */
export function insertValue(text: string, path: JSONPath, value: unknown): string | null {
  if (!isValidDocument(text)) return null;

  const inserted = insertElement(text, path, value, detectFormatting(text));

  return inserted === undefined ? edit(text, path, value, { isArrayInsertion: true }) : inserted;
}

/**
 * Moves an element with its source text and comments. `null` refuses a move whose
 * layout cannot be preserved; a missing element or the same position is a no-op.
 */
export function moveValue(text: string, path: JSONPath, from: number, to: number): string | null {
  if (from === to || findValue(text, [...path, from]) === undefined) return text;

  return moveElement(text, path, from, to);
}

/**
 * Names a list element with a line comment right above it; an empty name
 * removes the comment. `null` refuses an unsafe edit.
 */
export function nameValue(text: string, path: JSONPath, name: string): string | null {
  if (!isValidDocument(text)) return null;

  return nameElement(text, path, name, detectFormatting(text));
}

/**
 * Where routing rules lie in the document. Addressing config nodes is Config
 * slice knowledge: in screens and forms it would drift apart in copies, and an
 * off-by-one in one of them would open the neighboring rule.
 */
export const RULES_PATH: JSONPath = ['route', 'rules'];

/** Path of a rule node by its number in the interface, counting from one. */
export function ruleNodePath(index: number): JSONPath {
  return [...RULES_PATH, index - 1];
}

/**
 * Document rules as is. A node the schema did not accept stays in the list: one
 * unfamiliar rule must not hide the others.
 */
export function readRules(text: string): unknown[] {
  const rules: unknown = findValue(text, RULES_PATH);

  return Array.isArray(rules) ? rules : [];
}

/**
 * Rule names in list order: sing-box has no name field on a rule, so the
 * name is the line comment above the node. `null` means none.
 */
export function readRuleNames(text: string, kind: 'route' | 'dns' = 'route'): (string | null)[] {
  return readElementNames(text, kind === 'dns' ? GENERIC_SECTIONS[CONFIG_SECTION.DnsRules].path : RULES_PATH);
}

export const RULE_SETS_PATH: JSONPath = ['route', 'rule_set'];

/** Path of a set node by its position in the list, counting from zero. */
export function ruleSetNodePath(index: number): JSONPath {
  return [...RULE_SETS_PATH, index];
}

/** Document sets as is; a node not accepted by the schema does not drop out of the list. */
export function readRuleSets(text: string): unknown[] {
  const sets: unknown = findValue(text, RULE_SETS_PATH);

  return Array.isArray(sets) ? sets : [];
}

/** Reads either a single non-empty tag string or a listable array of tag strings. */
export function readListableTags(tag: unknown): string[] {
  if (typeof tag === 'string') {
    return tag.length > 0 ? [tag] : [];
  }
  if (!Array.isArray(tag)) {
    return [];
  }

  return tag.filter((item): item is string => typeof item === 'string' && item.length > 0);
}

/**
 * Document set tags are what a rule can refer to. A node without a tag is
 * skipped: there is nothing to refer to it by.
 */
export function readRuleSetTags(text: string): string[] {
  return readRuleSets(text).flatMap((node) =>
    typeof node === 'object' && node !== null ? readListableTags(Reflect.get(node, 'tag')) : []
  );
}

/** Where the set cache lies: without it an unavailable provider aborts startup. */
export const CACHE_FILE_PATH: JSONPath = ['experimental', 'cache_file', 'enabled'];

export function hasRuleSetCache(text: string): boolean {
  return findValue(text, CACHE_FILE_PATH) === true;
}

/**
 * Config document in the app model. The name is our own, not the fork's: a type
 * rename in the schema is fixed here, not in every screen that reads the
 * document.
 */
export type ConfigDocument = Config;

/** Document sections that the panel lists as tabs. */
export const CONFIG_SECTION = {
  Route: 'route',
  RuleSet: 'ruleSet',
  Inbounds: 'inbounds',
  Outbounds: 'outbounds',
  Providers: 'providers',
  Endpoints: 'endpoints',
  Dns: 'dns',
  DnsRules: 'dnsRules',
  Services: 'services',
  Ntp: 'ntp',
  Certificate: 'certificate',
  CertificateProviders: 'certificateProviders',
  HttpClients: 'httpClients',
  NetworkNamespaces: 'networkNamespaces',
  Log: 'log',
  Experimental: 'experimental',
} as const;

export type ConfigSection = (typeof CONFIG_SECTION)[keyof typeof CONFIG_SECTION];

/**
 * Sections without their own screen: where their nodes lie and whether they are
 * edited as a list. `route` and `ruleSet` have their own screens and are not
 * here; `dns` is split into server and rule lists, its scalar fields are
 * `Config.settings`.
 */
export const GENERIC_SECTIONS = {
  [CONFIG_SECTION.Inbounds]: { kind: 'list', path: ['inbounds'] },
  [CONFIG_SECTION.Outbounds]: { kind: 'list', path: ['outbounds'] },
  [CONFIG_SECTION.Providers]: { kind: 'list', path: ['providers'] },
  [CONFIG_SECTION.Endpoints]: { kind: 'list', path: ['endpoints'] },
  [CONFIG_SECTION.Dns]: { kind: 'list', path: ['dns', 'servers'] },
  [CONFIG_SECTION.DnsRules]: { kind: 'list', path: ['dns', 'rules'] },
  [CONFIG_SECTION.Services]: { kind: 'list', path: ['services'] },
  [CONFIG_SECTION.Ntp]: { kind: 'object', path: ['ntp'] },
  [CONFIG_SECTION.Certificate]: { kind: 'object', path: ['certificate'] },
  [CONFIG_SECTION.CertificateProviders]: { kind: 'list', path: ['certificate_providers'] },
  [CONFIG_SECTION.HttpClients]: { kind: 'list', path: ['http_clients'] },
  [CONFIG_SECTION.NetworkNamespaces]: { kind: 'list', path: ['network_namespaces'] },
  [CONFIG_SECTION.Log]: { kind: 'object', path: ['log'] },
  [CONFIG_SECTION.Experimental]: { kind: 'object', path: ['experimental'] },
} as const satisfies Partial<Record<ConfigSection, { kind: 'list' | 'object'; path: JSONPath }>>;

export type GenericSection = keyof typeof GENERIC_SECTIONS;

export function isGenericSection(value: string): value is GenericSection {
  return value in GENERIC_SECTIONS;
}

/** Section screen state in the URL: the node open in the panel, by its number from one. */
const SectionSearchSchema = z.object({
  node: z.coerce.number().int().positive().optional(),
});

export type SectionSearch = z.infer<typeof SectionSearchSchema>;

/** A value that is not understood is dropped: the screen opens with the panel closed. */
export function parseSectionSearch(search: Record<string, unknown>): SectionSearch {
  const parsed = SectionSearchSchema.safeParse(search);

  return parsed.success ? parsed.data : {};
}

/**
 * Section nodes as is, from the text: a node the schema did not accept does not
 * drop out of the list. An object section yields one node; a section that is
 * not in the file yields an empty list.
 */
export function readSectionNodes(text: string, section: GenericSection): unknown[] {
  const shape = GENERIC_SECTIONS[section];
  const value = findValue(text, shape.path);

  if (shape.kind === 'object') {
    return value === undefined ? [] : [value];
  }

  return Array.isArray(value) ? value : [];
}

/** Path of a section node by its position; an object section has one position. */
export function sectionNodePath(section: GenericSection, index: number): JSONPath {
  const shape = GENERIC_SECTIONS[section];

  return shape.kind === 'object' ? shape.path : [...shape.path, index];
}

/**
 * Value at a path in the parsed document; `undefined` means no node.
 *
 * The document goes as is, not through the schema: a node the schema did not
 * accept is read too.
 */
export function readPath(config: ConfigDocument, path: readonly string[]): unknown {
  let node: unknown = config;

  for (const key of path) {
    node = typeof node === 'object' && node !== null ? Reflect.get(node, key) : undefined;
  }

  return node;
}

/**
 * How many elements are in a section; `null` means there is nothing to count:
 * an object section has no list.
 *
 * Document node addressing lives in the owner slice: otherwise a section rename
 * in the fork would be fixed across all the screens that show it.
 */
export function sectionSize(config: ConfigDocument | null, section: ConfigSection): number | null {
  if (config === null) {
    return null;
  }

  if (section === CONFIG_SECTION.Route) {
    return config.route?.rules?.length ?? 0;
  }

  if (section === CONFIG_SECTION.RuleSet) {
    return config.route?.rule_set?.length ?? 0;
  }

  const shape = GENERIC_SECTIONS[section];

  if (shape.kind === 'object') {
    return null;
  }

  const nodes = readPath(config, shape.path);

  return Array.isArray(nodes) ? nodes.length : 0;
}

interface TaggedOutbound {
  tag: string;
  node: object;
}

/**
 * Document outbounds that have a tag. Nodes are read as is, not through the
 * schema: the document may fail parsing as a whole, and the node list is needed
 * then too.
 */
function toTaggedOutbounds(config: ConfigDocument | null): TaggedOutbound[] {
  const outbounds: unknown = config?.outbounds;

  if (!Array.isArray(outbounds)) {
    return [];
  }

  const tagged: TaggedOutbound[] = [];

  for (const item of outbounds) {
    const node: unknown = item;

    if (typeof node !== 'object' || node === null) {
      continue;
    }

    const tag: unknown = Reflect.get(node, 'tag');

    if (typeof tag === 'string' && tag.length > 0) {
      tagged.push({ tag, node });
    }
  }

  return tagged;
}

/** Document outbound tags; a node without a tag is skipped. */
export function toOutboundTags(config: ConfigDocument | null): string[] {
  return toTaggedOutbounds(config).map((outbound) => outbound.tag);
}

/**
 * Where traffic that matched no rule goes: `route.final`, and without it the
 * first outbound, as sing-box decides. `null` means there is no document, or
 * the schema did not accept it, or it has neither.
 */
export function toFinalOutbound(config: ConfigDocument | null): string | null {
  const final = config?.route?.final;

  if (final !== undefined && final.length > 0) {
    return final;
  }

  return toOutboundTags(config).at(0) ?? null;
}

/**
 * Outbound type by its tag. The type is the only exact indication of where a
 * node leads traffic: the tag is written by the user, and one cannot judge by
 * the name. What the type means for the interface is decided by the consumer of
 * the map.
 *
 * A node without a tag or without a type is not in the map: there is nothing to refer to it by.
 */
export function toOutboundTypes(config: ConfigDocument | null): ReadonlyMap<string, string> {
  const types = new Map<string, string>();

  for (const outbound of toTaggedOutbounds(config)) {
    const type: unknown = Reflect.get(outbound.node, 'type');

    if (typeof type === 'string' && type.length > 0) {
      types.set(outbound.tag, type);
    }
  }

  return types;
}

const DEFAULT_URLTEST_TOLERANCE_MS = 50;

/** A zero tolerance uses the core default, just like an omitted value. */
export function toURLTestTolerances(config: ConfigDocument | null): ReadonlyMap<string, number> {
  const tolerances = new Map<string, number>();
  for (const { tag, node } of toTaggedOutbounds(config)) {
    if (Reflect.get(node, 'type') !== 'urltest') continue;

    const value: unknown = Reflect.get(node, 'tolerance');
    if (value === undefined || value === 0) tolerances.set(tag, DEFAULT_URLTEST_TOLERANCE_MS);
    else if (typeof value === 'number' && Number.isInteger(value) && value > 0) tolerances.set(tag, value);
  }
  return tolerances;
}

export interface ConfiguredOutboundEntry {
  tag: string;
  type: string;
  section: 'outbounds' | 'endpoints';
  members: string[];
  defaultMember: string | undefined;
}

export interface ConfiguredOutboundsInventory {
  entries: ConfiguredOutboundEntry[];
  duplicateTags: ReadonlySet<string>;
}

/**
 * Outbounds and endpoints from the config text, preserving duplicate tag detection.
 * Nodes with schema-unknown fields stay inspectable because nodes are read from JSONC directly.
 */
export function readConfiguredOutbounds(text: string): ConfiguredOutboundsInventory {
  const entries: ConfiguredOutboundEntry[] = [];
  const counts = new Map<string, number>();
  const sections = [
    { section: CONFIG_SECTION.Outbounds, nodes: readSectionNodes(text, CONFIG_SECTION.Outbounds) },
    { section: CONFIG_SECTION.Endpoints, nodes: readSectionNodes(text, CONFIG_SECTION.Endpoints) },
  ] as const;

  for (const { section, nodes } of sections) {
    for (const node of nodes) {
      if (typeof node !== 'object' || node === null) continue;
      const tag: unknown = Reflect.get(node, 'tag');
      if (typeof tag !== 'string' || tag.length === 0) continue;

      counts.set(tag, (counts.get(tag) ?? 0) + 1);
      const type: unknown = Reflect.get(node, 'type');
      const rawMembers: unknown = Reflect.get(node, 'outbounds');
      const rawDefault: unknown = Reflect.get(node, 'default');
      const members = Array.isArray(rawMembers)
        ? rawMembers.filter((member): member is string => typeof member === 'string' && member.length > 0)
        : [];

      entries.push({
        tag,
        type: typeof type === 'string' ? type : '',
        section,
        members,
        defaultMember: typeof rawDefault === 'string' && rawDefault.length > 0 ? rawDefault : undefined,
      });
    }
  }

  const duplicateTags = new Set([...counts].filter(([, count]) => count > 1).map(([tag]) => tag));

  return { entries, duplicateTags };
}

export interface ConfiguredProvidersInventory {
  tags: string[];
  duplicateTags: ReadonlySet<string>;
}

/** Configured provider tags from `providers[]`, preserving duplicate tag detection. */
export function readConfiguredProviders(text: string): ConfiguredProvidersInventory {
  const tags: string[] = [];
  const counts = new Map<string, number>();

  for (const node of readSectionNodes(text, CONFIG_SECTION.Providers)) {
    if (typeof node !== 'object' || node === null) continue;
    const tag: unknown = Reflect.get(node, 'tag');
    if (typeof tag !== 'string' || tag.length === 0) continue;

    counts.set(tag, (counts.get(tag) ?? 0) + 1);
    tags.push(tag);
  }

  const duplicateTags = new Set([...counts].filter(([, count]) => count > 1).map(([tag]) => tag));

  return { tags, duplicateTags };
}

export interface ConfigVersion {
  id: number;
  size: number;
  sum: string;
  /**
   * The config and any saved list snapshot match the device. An unreadable list set cannot confirm a match.
   */
  current: boolean;
  /**
   * Epoch milliseconds; `null` means there is no timestamp: the router starts
   * from the epoch, and before NTP sync the save date lies. The order is still
   * set by the version number.
   *
   * A number, not `Date`: the model lives in the Query cache, and structural
   * sharing does not keep a reference to an object outside plain structures, so
   * the version list would be recreated on every response even when the history
   * did not change.
   */
  savedAt: number | null;
}

export interface ConfigVersions {
  versions: ConfigVersion[];
  currentListsUnavailable: boolean;
  /** Newest history entry with the confirmed config sum. Restore requires a known, different current config sum. */
  lastRunningVersion: { id: number; canRestore: boolean } | null;
}

export interface ConfigListStat {
  size: number;
  /**
   * Epoch milliseconds; `null` means there is no timestamp: before NTP sync the router
   * clock starts from the epoch.
   */
  modifiedAt: number | null;
}

export interface CheckFailure {
  stdout: string;
  stderr: string;
  exitCode: number;
}

/**
 * Apply with lists rejected before writing: the sing-box service resolves a
 * relative list file path from its own working directory, and it did not match
 * the config directory.
 */
export interface WorkdirMismatch {
  workdir: string;
  configDir: string;
}
