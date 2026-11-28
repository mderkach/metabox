import { CONFIG_SECTION, readRules, readSectionNodes } from '@entities/Config';
import { isRecord } from '@shared/lib/isRecord';

export type OverviewModeEffect =
  | { kind: 'direct' }
  | { kind: 'via'; outbound: string }
  | { kind: 'conditional' }
  | { kind: 'unknown' };

const MODE_RULE_KEYS = new Set(['type', 'clash_mode', 'action', 'outbound']);
const PRE_ROUTING_ACTIONS = new Set(['route-options', 'sniff', 'resolve']);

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

/** A mode name does not determine the path. Only a reachable, unrestricted mode rule proves a common outbound. */
export function toOverviewModeEffect(text: string, mode: string): OverviewModeEffect {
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
    const outbound = readSectionNodes(text, CONFIG_SECTION.Outbounds)
      .filter(isRecord)
      .find((node) => node.tag === target);

    if (outbound?.type === 'direct' && (outbound.detour === undefined || outbound.detour === '')) {
      return { kind: 'direct' };
    }

    if (outbound !== undefined) return { kind: 'via', outbound: target };
  }

  return preceding.some((rule) => refersToMode(rule, normalized)) ? { kind: 'conditional' } : { kind: 'unknown' };
}
