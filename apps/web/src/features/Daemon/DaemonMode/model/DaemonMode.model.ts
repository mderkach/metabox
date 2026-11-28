import { CONFIG_SECTION, findValue, readRules, readSectionNodes } from '@entities/Config';
import { isRecord } from '@shared/lib/isRecord';

export const DEFAULT_CLASH_MODE = 'Rule';

export type ClashModeEffect =
  | { kind: 'direct' }
  | { kind: 'via'; outbound: string }
  | { kind: 'conditional' }
  | { kind: 'unknown' };

export type ClashModeTarget =
  | { kind: 'rules' }
  | { kind: 'allDirect' }
  | { kind: 'allBlock' }
  | { kind: 'allProxy'; outbound: string }
  | { kind: 'allVia'; outbound: string }
  | { kind: 'conditionalDirect' }
  | { kind: 'conditionalBlock' }
  | { kind: 'conditionalProxy'; outbound: string }
  | { kind: 'conditionalVia'; outbound: string }
  | { kind: 'named' };

const MODE_RULE_KEYS = new Set(['type', 'clash_mode', 'action', 'outbound']);
const PRE_ROUTING_ACTIONS = new Set(['route-options', 'sniff', 'resolve']);
const PLAIN_OUTBOUND_TYPES = new Set(['direct', 'block']);

function hasAnyClashMode(rule: Record<string, unknown>): boolean {
  if (typeof rule.clash_mode === 'string' && rule.clash_mode.trim() !== '') {
    return true;
  }

  return Array.isArray(rule.rules) && rule.rules.filter(isRecord).some(hasAnyClashMode);
}

function hasMode(rule: Record<string, unknown>, mode: string): boolean {
  return typeof rule.clash_mode === 'string' && rule.clash_mode.toLowerCase() === mode;
}

function refersToMode(rule: Record<string, unknown>, mode: string): boolean {
  return (
    hasMode(rule, mode) ||
    (Array.isArray(rule.rules) && rule.rules.filter(isRecord).some((child) => refersToMode(child, mode)))
  );
}

function routesTo(rule: Record<string, unknown>, target: string): boolean {
  return (rule.action === undefined || rule.action === 'route') && rule.outbound === target;
}

function handlesInspectionOrDns(rule: Record<string, unknown>): boolean {
  return (
    (typeof rule.action === 'string' && PRE_ROUTING_ACTIONS.has(rule.action)) ||
    (rule.action === 'hijack-dns' && !isUnconditional(rule))
  );
}

function isUnconditional(rule: Record<string, unknown>): boolean {
  return (
    (rule.type === undefined || rule.type === 'default') && Object.keys(rule).every((key) => MODE_RULE_KEYS.has(key))
  );
}

function findOutbound(text: string, tag: string): Record<string, unknown> | undefined {
  return readSectionNodes(text, CONFIG_SECTION.Outbounds)
    .filter(isRecord)
    .find((node) => node.tag === tag);
}

function isPlainDirect(outbound: Record<string, unknown> | undefined): boolean {
  return outbound?.type === 'direct' && (outbound.detour === undefined || outbound.detour === '');
}

function isProxyOutbound(outbound: Record<string, unknown> | undefined): boolean {
  return (
    outbound !== undefined &&
    typeof outbound.type === 'string' &&
    outbound.type !== '' &&
    !PLAIN_OUTBOUND_TYPES.has(outbound.type)
  );
}

/** Whether the applied config defines any route or DNS rule matching `clash_mode`. */
export function hasClashModeRules(text: string): boolean {
  const routeRules = readRules(text).filter(isRecord);
  if (routeRules.some(hasAnyClashMode)) return true;

  const dnsRules = readSectionNodes(text, CONFIG_SECTION.DnsRules).filter(isRecord);
  return dnsRules.some(hasAnyClashMode);
}

/** Resolves the configured default mode (`experimental.clash_api.default_mode`, else `Rule`) against the core's list. */
export function resolveDefaultClashMode(text: string | undefined, modeList: readonly string[]): string | null {
  let expected = DEFAULT_CLASH_MODE;

  if (text !== undefined) {
    const configured = findValue(text, ['experimental', 'clash_api', 'default_mode']);
    if (configured !== undefined && typeof configured !== 'string') return null;

    expected = configured === '' ? DEFAULT_CLASH_MODE : (configured ?? DEFAULT_CLASH_MODE);
  }

  return modeList.find((candidate) => candidate.toLowerCase() === expected.toLowerCase()) ?? null;
}

/** A mode name does not determine the path. Only a reachable, unrestricted mode rule proves a common outbound. */
export function toClashModeEffect(text: string, mode: string): ClashModeEffect {
  const normalized = mode.toLowerCase();
  const rules = readRules(text).filter(isRecord);
  const eligible = rules.filter(
    (rule) => (typeof rule.clash_mode !== 'string' || hasMode(rule, normalized)) && !handlesInspectionOrDns(rule)
  );
  const controlling = eligible.find((rule) => isUnconditional(rule));
  const preceding = controlling === undefined ? eligible : eligible.slice(0, eligible.indexOf(controlling));

  const target = controlling?.outbound;
  if (
    controlling !== undefined &&
    hasMode(controlling, normalized) &&
    typeof target === 'string' &&
    routesTo(controlling, target) &&
    preceding.every((rule) => routesTo(rule, target))
  ) {
    const outbound = findOutbound(text, target);

    if (isPlainDirect(outbound)) {
      return { kind: 'direct' };
    }

    if (outbound !== undefined) return { kind: 'via', outbound: target };
  }

  return preceding.some((rule) => refersToMode(rule, normalized)) ? { kind: 'conditional' } : { kind: 'unknown' };
}

/** Classifies where a mode's route rules lead so the mode switch can label it by destination. */
export function toClashModeTarget(text: string, mode: string): ClashModeTarget {
  const normalized = mode.toLowerCase();
  const rules = readRules(text).filter(isRecord);
  const reachable: Record<string, unknown>[] = [];

  for (const rule of rules) {
    if (handlesInspectionOrDns(rule)) continue;
    if (typeof rule.clash_mode === 'string' && !hasMode(rule, normalized)) continue;

    reachable.push(rule);
    if (isUnconditional(rule)) break;
  }

  const modeRules = reachable.filter((rule) => refersToMode(rule, normalized));
  if (modeRules.length === 0) {
    return normalized === DEFAULT_CLASH_MODE.toLowerCase() ? { kind: 'rules' } : { kind: 'named' };
  }

  const first = modeRules[0];
  const firstTarget = first.outbound;

  if (
    hasMode(first, normalized) &&
    isUnconditional(first) &&
    typeof firstTarget === 'string' &&
    routesTo(first, firstTarget)
  ) {
    const outbound = findOutbound(text, firstTarget);
    if (isPlainDirect(outbound)) return { kind: 'allDirect' };
    if (outbound?.type === 'block') return { kind: 'allBlock' };
    if (isProxyOutbound(outbound)) return { kind: 'allProxy', outbound: firstTarget };

    return { kind: 'allVia', outbound: firstTarget };
  }

  const targets = new Set<string>();
  for (const rule of modeRules) {
    if (!hasMode(rule, normalized) || typeof rule.outbound !== 'string' || !routesTo(rule, rule.outbound)) {
      return { kind: 'named' };
    }
    targets.add(rule.outbound);
  }

  if (targets.size !== 1) return { kind: 'named' };

  const [singleTarget] = targets;
  const outbound = findOutbound(text, singleTarget);
  if (isPlainDirect(outbound)) return { kind: 'conditionalDirect' };
  if (outbound?.type === 'block') return { kind: 'conditionalBlock' };
  if (isProxyOutbound(outbound)) return { kind: 'conditionalProxy', outbound: singleTarget };

  return { kind: 'conditionalVia', outbound: singleTarget };
}
