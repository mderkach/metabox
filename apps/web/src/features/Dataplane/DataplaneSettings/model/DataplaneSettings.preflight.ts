import { effectiveDnsTag, onlyKeys, strings } from '@entities/Config';
import { ACL_MODE, type DataplaneModel } from '@entities/Dataplane';
import { isRecord } from '@shared/lib/isRecord';
import { hasDuplicateJsoncKeys, parseJsonc } from '@shared/lib/jsonc';

export type SettingsEnableIssue =
  | { kind: 'config' | 'sources' }
  | { kind: 'redirect' | 'tproxy' | 'dns' | 'bypass'; expected: number; observed: readonly number[] };

const WILDCARD_LISTEN = ['0.0.0.0', '::'];
const DNS_LISTEN = [...WILDCARD_LISTEN, '127.0.0.1'];
const MAX_PORT = 65_535;

function validPort(port: number): boolean {
  return Number.isInteger(port) && port > 0 && port <= MAX_PORT;
}

function supportsUdp(network: unknown): boolean {
  return network === undefined || network === '' || strings(network).includes('udp');
}

function observesPorts(inbounds: readonly Record<string, unknown>[], type: string): number[] {
  return inbounds.flatMap((inbound) =>
    inbound.type === type && typeof inbound.listen_port === 'number' ? [inbound.listen_port] : []
  );
}

function hijacksDns(rules: unknown, tag: string): boolean {
  if (!Array.isArray(rules)) return false;

  return rules.some(
    (rule: unknown) =>
      isRecord(rule) &&
      rule.action === 'hijack-dns' &&
      ((onlyKeys(rule, 'inbound', 'action') && strings(rule.inbound).includes(tag)) ||
        (onlyKeys(rule, 'protocol', 'action') && strings(rule.protocol).includes('dns')))
  );
}

/** Inspect the saved file, not the local config draft; unrelated manual configuration is allowed. */
export function settingsEnableIssues(savedText: string, model: DataplaneModel): SettingsEnableIssue[] {
  const issues: SettingsEnableIssue[] = [];
  if (model.aclMode === ACL_MODE.Listed && model.sourceIp.length === 0 && model.sourceMac.length === 0) {
    issues.push({ kind: 'sources' });
  }

  const { value, failure } = parseJsonc(savedText);
  if (failure !== null || !isRecord(value) || hasDuplicateJsoncKeys(savedText)) {
    return [...issues, { kind: 'config' }];
  }

  const inbounds = Array.isArray(value.inbounds) ? value.inbounds.filter(isRecord) : [];
  const route = isRecord(value.route) ? value.route : {};

  for (const [kind, expected] of [
    ['redirect', model.redirectPort],
    ['tproxy', model.tproxyPort],
  ] as const) {
    const listener = inbounds.some(
      (inbound) =>
        validPort(expected) &&
        inbound.type === kind &&
        inbound.listen_port === expected &&
        typeof inbound.listen === 'string' &&
        WILDCARD_LISTEN.includes(inbound.listen) &&
        (kind !== 'tproxy' || supportsUdp(inbound.network))
    );
    if (!listener) issues.push({ kind, expected, observed: observesPorts(inbounds, kind) });
  }

  const dnsListener = inbounds.some((inbound, index) => {
    const tag = effectiveDnsTag({ tag: typeof inbound.tag === 'string' ? inbound.tag : undefined }, index);
    return (
      validPort(model.dnsPort) &&
      inbound.type === 'direct' &&
      inbound.listen_port === model.dnsPort &&
      (inbound.listen === undefined || (typeof inbound.listen === 'string' && DNS_LISTEN.includes(inbound.listen))) &&
      supportsUdp(inbound.network) &&
      hijacksDns(route.rules, tag)
    );
  });
  if (!dnsListener) issues.push({ kind: 'dns', expected: model.dnsPort, observed: observesPorts(inbounds, 'direct') });

  if (route.default_mark !== model.selfMark || model.selfMark === 0) {
    issues.push({
      kind: 'bypass',
      expected: model.selfMark,
      observed: typeof route.default_mark === 'number' ? [route.default_mark] : [],
    });
  }

  return issues;
}
