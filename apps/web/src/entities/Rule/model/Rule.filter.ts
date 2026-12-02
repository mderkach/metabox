import { z } from 'zod';

import { countGroups } from '@shared/lib/group';
import { parseIpv4Cidr } from '@shared/lib/ipv4';
import { parseIpv6Cidr } from '@shared/lib/ipv6';
import { matchesWords, toQueryWords } from '@shared/lib/search';

import { isNamedRuleAction, RULE_SET_MATCHER } from './Rule.constants';
import { ruleMatchesDevice, type RuleDeviceTarget } from './Rule.device';
import { RULE_TARGET, type RuleBranch, type RuleRow, type RuleTargetKind } from './Rule.model';

/** Outbounds and actions by which rules are selected; an empty list means all at once. */
export type RuleTargetFilter = readonly string[];

/** LAN devices by which rules are selected; an empty list means all at once. */
export type RuleDeviceFilter = readonly string[];

/** Set tag referenced by the selected rules; `null` means all at once. */
export type RuleSetFilter = string | null;

/**
 * Multi-select facet in the URL: one value as a string, several as a list. The
 * list goes first: coercion would glue a list into one string. A tag of digits
 * arrives from the router as a number and stays a string.
 */
const MultiParamSchema = z.union([z.array(z.coerce.string().min(1)).min(1), z.coerce.string().min(1)]);

/**
 * Rules screen state in the URL. The rule number is as in the UI, from one: the
 * connections screen leads to the matched node by it. The set is a selection
 * people arrive with from the set catalog: "who uses this set".
 */
export const RuleSearchSchema = z.object({
  rule: z.coerce.number().int().positive().optional(),
  ruleEtag: z.string().min(1).optional(),
  rule_set: z.coerce.string().min(1).optional(),
  target: MultiParamSchema.optional(),
  targetKind: z.literal(RULE_TARGET.Outbound).optional().catch(undefined),
  device: MultiParamSchema.optional(),
});

export type RuleSearch = z.infer<typeof RuleSearchSchema>;

/** A value that is not understood is dropped entirely: half a selection is worse than none. */
export function parseRuleSearch(search: Record<string, unknown>): RuleSearch {
  const parsed = RuleSearchSchema.safeParse(search);

  return parsed.success ? parsed.data : {};
}

function toMultiFilter(param: string | string[] | undefined): readonly string[] {
  if (param === undefined) {
    return [];
  }

  return typeof param === 'string' ? [param] : param;
}

function toMultiParam(values: readonly string[]): string | string[] | undefined {
  if (values.length === 0) {
    return undefined;
  }

  return values.length === 1 ? values[0] : [...values];
}

export function toTargetFilter(param: RuleSearch['target']): RuleTargetFilter {
  return toMultiFilter(param);
}

/** Outbound facet selection for the URL: one value is written as a string, so a link stays short. */
export function toTargetParam(targets: RuleTargetFilter): RuleSearch['target'] {
  return toMultiParam(targets);
}

export function toDeviceFilter(param: RuleSearch['device']): RuleDeviceFilter {
  return toMultiFilter(param);
}

/** Device facet selection for the URL: one value is written as a string, so a link stays short. */
export function toDeviceParam(devices: RuleDeviceFilter): RuleSearch['device'] {
  return toMultiParam(devices);
}

export interface RuleTargetGroup {
  target: string;
  /** An action is named in words on screen, an outbound by its tag. */
  kind: RuleTargetKind;
  count: number;
}

export interface RuleDeviceOption extends RuleDeviceTarget {
  /** Stable identifier stored in the URL (`device.mac` when known, or fallback address). */
  id: string;
  /** Display label from the single device-label function (`deviceLabel`). */
  label: string;
}

export interface RuleDeviceGroup extends RuleDeviceOption {
  count: number;
}

export interface RuleDeviceFilterContext {
  selected: RuleDeviceFilter;
  devices: readonly RuleDeviceOption[];
}

/** Numeric chunks are compared as numbers: 192.168.1.36 goes before 192.168.1.120. */
const NATURAL_ORDER = new Intl.Collator(undefined, { numeric: true });
const DEVICE_TIER = { Named: 0, Local: 1, NoIp: 2 } as const;
const MAC_PATTERN = /^([0-9a-f]{2}:){5}[0-9a-f]{2}$/;

function normalizeMac(value: string): string {
  return value.trim().toLowerCase().replaceAll('-', ':');
}

function isLiteralHostAddress(value: string): boolean {
  const trimmed = value.trim();
  const v4 = parseIpv4Cidr(trimmed);
  if (v4 !== null && !trimmed.includes('/')) {
    return true;
  }

  const v6 = parseIpv6Cidr(trimmed);
  return v6 !== null && !trimmed.includes('/');
}

/** Resolves a device facet identifier (MAC, IP, or fallback literal) into a `RuleDeviceTarget`. */
export function resolveRuleDeviceTarget(id: string, devices: readonly RuleDeviceOption[]): RuleDeviceTarget | null {
  const normalized = normalizeMac(id);
  const found = devices.find(
    (device) =>
      device.id === id ||
      (device.mac !== '' && normalizeMac(device.mac) === normalized) ||
      (device.ip !== '' && device.ip === id)
  );

  if (found !== undefined) {
    return found;
  }

  if (MAC_PATTERN.test(normalized)) {
    return { ip: '', mac: normalized };
  }

  if (isLiteralHostAddress(id)) {
    return { ip: id.trim(), mac: '' };
  }

  return null;
}

function deviceTier(device: RuleDeviceOption): number {
  if (device.label !== device.ip && device.label !== device.mac && device.label !== device.id) {
    return DEVICE_TIER.Named;
  }

  return device.ip !== '' ? DEVICE_TIER.Local : DEVICE_TIER.NoIp;
}

/**
 * Outbounds of the whole list in descending order of rule count: the screen facet is built from them.
 * The counter is taken over `counted`, the rows the other filters leave: it says how many rows the
 * selection adds, while a value stays even when nothing is left under it.
 */
export function toTargetGroups(rules: RuleRow[], counted: RuleRow[] = rules): RuleTargetGroup[] {
  const actions = new Set(rules.filter((rule) => rule.targetKind === RULE_TARGET.Action).map((rule) => rule.target));
  const counts = new Map(countGroups(counted, (rule) => rule.target).map((group) => [group.value, group.count]));

  return countGroups(rules, (rule) => rule.target).map((group) => ({
    target: group.value,
    kind: actions.has(group.value) ? RULE_TARGET.Action : RULE_TARGET.Outbound,
    count: counts.get(group.value) ?? 0,
  }));
}

/**
 * LAN devices in stable label order (named devices first, then unnamed addresses), independent of
 * counters so values do not shuffle while filtering. Counters reflect `counted`, the rows left
 * by search and the other facets.
 */
export function toDeviceGroups(devices: readonly RuleDeviceOption[], counted: readonly RuleRow[]): RuleDeviceGroup[] {
  return [...devices]
    .sort(
      (left, right) =>
        deviceTier(left) - deviceTier(right) ||
        NATURAL_ORDER.compare(left.label, right.label) ||
        NATURAL_ORDER.compare(left.id, right.id)
    )
    .map((device) => ({
      ...device,
      count: counted.filter((rule) => ruleMatchesDevice(rule, device)).length,
    }));
}

/**
 * Whether a branch refers to a set. A logical rule refers to it from nested
 * branches, and this is counted the same way as a direct reference, otherwise
 * the selection would diverge from the usage mark in the set catalog.
 */
function usesRuleSet(branch: RuleBranch, tag: string): boolean {
  return (
    branch.matchers.some((matcher) => matcher.key === RULE_SET_MATCHER && matcher.values.includes(tag)) ||
    (branch.group?.children.some((child) => usesRuleSet(child, tag)) ?? false)
  );
}

function matchesRuleQuery(rule: RuleRow, words: string[], devices: readonly RuleDeviceOption[]): boolean {
  if (words.length === 0) {
    return true;
  }

  const text = rule.searchText.toLowerCase();

  if (matchesWords(text, words)) {
    return true;
  }

  if (devices.length === 0) {
    return false;
  }

  const deviceLabels = devices
    .filter((device) => ruleMatchesDevice(rule, device))
    .map((device) => device.label.toLowerCase());

  if (deviceLabels.length === 0) {
    return false;
  }

  return words.every((word) => text.includes(word) || deviceLabels.some((label) => label.includes(word)));
}

export type RuleFilterSearch = Pick<RuleSearch, 'target' | 'targetKind' | 'rule_set' | 'device'>;

export const SIMPLE_FILTER_DROP_REASON = {
  MultipleTargets: 'multipleTargets',
  StandaloneAction: 'standaloneAction',
  RuleSet: 'ruleSet',
  Device: 'device',
} as const;

export type SimpleFilterDropReason = (typeof SIMPLE_FILTER_DROP_REASON)[keyof typeof SIMPLE_FILTER_DROP_REASON];

export type EditorToSimpleFilterTransfer =
  | { kind: 'none' }
  | { kind: 'carry'; outbound: string }
  | {
      kind: 'dropped';
      reasons: readonly SimpleFilterDropReason[];
      editorSearch: RuleFilterSearch;
    };

/** Builds Editor route search params that match only rules targeting this outbound tag. */
export function toEditorOutboundSearch(outbound: string): Pick<RuleSearch, 'target' | 'targetKind'> {
  return { target: outbound, targetKind: RULE_TARGET.Outbound };
}

/**
 * Classifies an active Editor filter for switching to Simple Routes.
 * Simple Routes can only represent a single outbound filter with no rule-set or device filter;
 * any other combination is reported as dropped with the exact reasons and original Editor search.
 */
export function resolveEditorToSimpleFilter(
  search: RuleSearch,
  rules: readonly Pick<RuleRow, 'target' | 'targetKind'>[],
  outboundTags: ReadonlySet<string>
): EditorToSimpleFilterTransfer {
  const targets = toTargetFilter(search.target);
  const devices = toDeviceFilter(search.device);
  const ruleSet = search.rule_set ?? null;
  const outboundOnly = search.targetKind === RULE_TARGET.Outbound && targets.length > 0;

  if (targets.length === 0 && devices.length === 0 && ruleSet === null) {
    return { kind: 'none' };
  }

  const reasons: SimpleFilterDropReason[] = [];

  if (targets.length > 1) {
    reasons.push(SIMPLE_FILTER_DROP_REASON.MultipleTargets);
  } else if (targets.length === 1 && !outboundOnly) {
    const selected = targets[0];
    const hasActionRule = rules.some((rule) => rule.targetKind === RULE_TARGET.Action && rule.target === selected);
    const hasOutboundRule = rules.some((rule) => rule.targetKind === RULE_TARGET.Outbound && rule.target === selected);
    const isKnownOutbound = outboundTags.has(selected) || hasOutboundRule;

    if (hasActionRule || (isNamedRuleAction(selected) && !isKnownOutbound)) {
      reasons.push(SIMPLE_FILTER_DROP_REASON.StandaloneAction);
    }
  }

  if (ruleSet !== null) {
    reasons.push(SIMPLE_FILTER_DROP_REASON.RuleSet);
  }

  if (devices.length > 0) {
    reasons.push(SIMPLE_FILTER_DROP_REASON.Device);
  }

  if (reasons.length === 0 && targets.length === 1) {
    return { kind: 'carry', outbound: targets[0] };
  }

  const editorSearch: RuleFilterSearch = {
    ...(search.target !== undefined ? { target: search.target } : {}),
    ...(outboundOnly ? { targetKind: RULE_TARGET.Outbound } : {}),
    ...(search.rule_set !== undefined ? { rule_set: search.rule_set } : {}),
    ...(search.device !== undefined ? { device: search.device } : {}),
  };

  return { kind: 'dropped', reasons, editorSearch };
}

export function filterRules(
  rules: RuleRow[],
  query: string,
  targets: RuleTargetFilter,
  ruleSet: RuleSetFilter = null,
  deviceFilter?: RuleDeviceFilterContext
): RuleRow[] {
  const words = toQueryWords(query);
  const devices = deviceFilter?.devices ?? [];
  const selectedIds = deviceFilter?.selected ?? [];
  const selectedTargets =
    selectedIds.length === 0
      ? null
      : selectedIds
          .map((id) => resolveRuleDeviceTarget(id, devices))
          .filter((target): target is RuleDeviceTarget => target !== null);

  return rules.filter(
    (rule) =>
      (targets.length === 0 || targets.includes(rule.target)) &&
      (ruleSet === null || usesRuleSet(rule, ruleSet)) &&
      (selectedTargets === null || selectedTargets.some((device) => ruleMatchesDevice(rule, device))) &&
      matchesRuleQuery(rule, words, devices)
  );
}
