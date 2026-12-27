/** Latency at which a node is considered unavailable: sing-box serves 65535. */
export const DELAY_TIMEOUT = 65_535;

/**
 * Boundary of "fast", milliseconds: the threshold at which a node switch is not
 * yet noticeable. Screens name it in the tone legend, otherwise 290 and 310 ms
 * of different color look like chance.
 */
export const DELAY_FAST = 300;

export const DELAY_STATE = {
  Fast: 'fast',
  Slow: 'slow',
  Failed: 'failed',
  Unknown: 'unknown',
} as const;

export type DelayState = (typeof DELAY_STATE)[keyof typeof DELAY_STATE];

/** Clash API group types: they have `all`, other nodes do not. */
export const GROUP_TYPES: ReadonlySet<string> = new Set(['Selector', 'URLTest', 'Fallback', 'LoadBalance']);

/** Lowercase config group types mapped to their Clash API display names. */
export const CONFIG_GROUP_TYPES: Readonly<Record<string, string>> = {
  selector: 'Selector',
  urltest: 'URLTest',
  fallback: 'Fallback',
  loadbalance: 'LoadBalance',
};

/** Built-in non-server outbound types in the sing-box config. */
export const CONFIG_NON_SERVER_TYPES: ReadonlySet<string> = new Set(['direct', 'block', 'reject', 'dns']);

const CONFIG_SERVER_DISPLAY_TYPES: Readonly<Record<string, string>> = {
  vless: 'VLESS',
  vmess: 'VMess',
  trojan: 'Trojan',
  shadowsocks: 'Shadowsocks',
  shadowsocksr: 'ShadowsocksR',
  hysteria: 'Hysteria',
  hysteria2: 'Hysteria2',
  tuic: 'TUIC',
  wireguard: 'WireGuard',
  socks: 'SOCKS',
  http: 'HTTP',
  ssh: 'SSH',
  shadowtls: 'ShadowTLS',
  anytls: 'AnyTLS',
  naive: 'Naive',
  tor: 'Tor',
  masque: 'MASQUE',
};

export function toGroupRuntimeType(configType: string): string | null {
  return CONFIG_GROUP_TYPES[configType] ?? null;
}

export function toServerDisplayType(type: string): string {
  return CONFIG_SERVER_DISPLAY_TYPES[type.toLowerCase()] ?? type;
}

export function isConfigServerType(configType: string): boolean {
  return (
    configType !== '' && !Object.hasOwn(CONFIG_GROUP_TYPES, configType) && !CONFIG_NON_SERVER_TYPES.has(configType)
  );
}

/**
 * Clash API service groups. They do not exist in the config, and switching
 * `GLOBAL` would send all traffic past the rules.
 */
export const SERVICE_GROUPS: ReadonlySet<string> = new Set(['GLOBAL', 'DIRECT', 'REJECT']);

export interface ProxyNode {
  name: string;
  type: string;
  /** `null` means the node was never checked. */
  delay: number | null;
  delayState: DelayState;
  selected: boolean;
}

/**
 * Result of a probe the panel ran. The fork answers a node that did not respond
 * with an error status and drops its history instead of storing `65535`, so a
 * failure is known only from the probe itself.
 */
export interface ProbeOutcome {
  name: string;
  failed: boolean;
  /** Applied config fingerprint at probe start. */
  configEtag?: string;
}

export interface ProxyGroup {
  name: string;
  type: string;
  /** The user picks a node only for a selector; a URL test decides on its own. */
  selectable: boolean;
  now: string | null;
  nodes: ProxyNode[];
  /** Whether the runtime snapshot explicitly supplied the `all` member list. */
  membersKnown: boolean;
  /** Raw member tags from `all`, including members absent from the proxy map. */
  rawMembers: readonly string[];
}

/** Grouping lives in the model: the optimistic selection update uses it too. */
export interface ProxyRuntime {
  groups: ProxyGroup[];
  standalone: ProxyNode[];
}

/**
 * When the subscription was updated. `never` means the runtime served the Go
 * zero date (`0001-01-01…`) or the epoch: the subscription was never loaded.
 * `unknown` means the string did not parse as a date; the schema does not check
 * the format.
 */
export type ProviderUpdate =
  | { kind: 'never' }
  | { kind: 'unknown'; raw: string }
  | { kind: 'at'; at: Date; raw: string };

export interface ProviderUsage {
  /** Upload + Download. */
  used: number;
  /** `0` means the subscription did not report a limit. */
  total: number;
}

export interface ProxyProvider {
  name: string;
  nodes: number;
  nodeNames: readonly string[];
  members: readonly { name: string; type: string }[];
  update: ProviderUpdate;
  /** `null` when the subscription did not send `subscription-userinfo` or it holds only zeros. */
  usage: ProviderUsage | null;
  /** `null` when the expiry is not reported. */
  expiresAt: Date | null;
}

/**
 * Where an outbound can be checked: groups, then nodes without repeats. Service
 * Clash API groups do not exist in the config, and an outbound through them says
 * nothing about the configured routing. The first one is the default target.
 */
export function toOutboundTargets(runtime: ProxyRuntime | undefined): string[] {
  if (runtime === undefined) {
    return [];
  }

  const names = [
    ...runtime.groups.map((group) => group.name),
    ...runtime.groups.flatMap((group) => group.nodes.map((node) => node.name)),
    ...runtime.standalone.map((node) => node.name),
  ];

  return [...new Set(names)].filter((name) => !SERVICE_GROUPS.has(name));
}
