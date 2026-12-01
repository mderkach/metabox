import {
  CHECK_NAME,
  CHECK_REASON,
  CHECK_STATUS,
  PROBE_ATTRIBUTION,
  PROBE_METHOD,
  PROBE_PROTOCOL,
  PROBE_REASON,
  PROBE_SCOPE,
  PROBE_STATUS,
  SERVICE_OBSERVATION_STATUS,
  SERVICE_TARGET_REASON,
  SERVICE_TARGET_STATUS,
} from '../api/Diag.schema';

export type CheckName = (typeof CHECK_NAME)[number];

export type CheckStatus = (typeof CHECK_STATUS)[number];

export type CheckReason = (typeof CHECK_REASON)[number];

export type ServiceTargetStatus = (typeof SERVICE_TARGET_STATUS)[number];

export type ServiceTargetReason = (typeof SERVICE_TARGET_REASON)[number];

export type ServiceObservationStatus = (typeof SERVICE_OBSERVATION_STATUS)[number];

export type ProbeScope = (typeof PROBE_SCOPE)[number];

export type ProbeProtocol = (typeof PROBE_PROTOCOL)[number];

export type ProbeStatus = (typeof PROBE_STATUS)[number];

export type ProbeMethod = (typeof PROBE_METHOD)[number];

export type ProbeAttribution = (typeof PROBE_ATTRIBUTION)[number];

export type ProbeReason = (typeof PROBE_REASON)[number];

export const PROBE_STATUS_VALUE = {
  Observed: 'observed',
  Unknown: 'unknown',
  Unavailable: 'unavailable',
} as const satisfies Record<string, ProbeStatus>;

export const PROBE_SCOPE_VALUE = {
  RouterRouted: 'router_routed',
  RouterDirect: 'router_direct',
} as const satisfies Record<string, ProbeScope>;

export const PROBE_PROTOCOL_VALUE = {
  TcpHttps: 'tcp_https',
  UdpStun: 'udp_stun',
  Dns: 'dns',
} as const satisfies Record<string, ProbeProtocol>;

export const PROBE_ATTRIBUTION_VALUE = {
  ExactService: 'exact_service',
  IpReflectorOnly: 'ip_reflector_only',
  Unproven: 'unproven',
} as const satisfies Record<string, ProbeAttribution>;

export const DIAG_STATUS = {
  Ok: 'ok',
  Fail: 'fail',
  Skipped: 'skipped',
} as const satisfies Record<string, CheckStatus>;

export const SERVICE_STATUS = {
  Resolved: 'resolved',
  Missing: 'missing',
  Stale: 'stale',
  Ambiguous: 'ambiguous',
  DraftOnly: 'draft_only',
} as const satisfies Record<string, ServiceTargetStatus>;

export const SERVICE_OBS_STATUS = {
  Matched: 'matched',
  None: 'none',
  Ambiguous: 'ambiguous',
  NotCounted: 'not_counted',
  RuntimeUnavailable: 'runtime_unavailable',
  RevisionUnverified: 'revision_unverified',
} as const satisfies Record<string, ServiceObservationStatus>;

export interface DiagCheck {
  /** A string, not `CheckName`: a check the panel does not know is shown as it came. */
  name: string;
  status: CheckStatus;
  /** `null` when `ok`. A string, not `CheckReason`: an unfamiliar code is shown as is. */
  reason: string | null;
  /** Detail in the daemon's language: a port, the original error; goes under the panel text, not instead of it. */
  detail: string | null;
  /** Missing nft chains for `chains_missing`. */
  missing: string[];
  /** Latency in milliseconds for `ok` on the exit through a node and the direct exit. */
  delayMs: number | null;
}

export interface ServiceRuleContext {
  /** Zero-based index inside the daemon's `route.rules`. */
  index: number;
  etag: string;
  name: string | null;
  services: string[];
  action: string;
  outbound: string | null;
  outboundType: string | null;
  activeNode: string | null;
  dnsServer: string | null;
  dnsServerType: string | null;
  dnsDetour: string | null;
}

export interface ServiceObservation {
  connectionId: string;
  host: string;
  network: string;
  sourceIp: string;
  deviceName: string | null;
  rule: string;
  action: string;
  chain: string[];
  observedOutbound: string | null;
  startedAt: string;
  upload: number;
  download: number;
}

export interface ServiceObservations {
  status: ServiceObservationStatus;
  observedAt: string | null;
  runtimeRule: string | null;
  detail: string | null;
  matches: ServiceObservation[];
}

export interface ServiceDiagReport {
  status: ServiceTargetStatus;
  reason: string | null;
  currentEtag: string | null;
  rule: ServiceRuleContext | null;
  observations: ServiceObservations | null;
}

export interface ServiceProbeResult {
  scope: string;
  protocol: string;
  status: ProbeStatus;
  method: string;
  source: string;
  target: string | null;
  path: string | null;
  observed: string | null;
  delayMs: number | null;
  attribution: string;
  reason: string | null;
  detail: string | null;
}

export interface ServiceProbeReport {
  target: ServiceDiagReport;
  checkedAt: string | null;
  probes: ServiceProbeResult[];
  directProbes: ServiceProbeResult[];
}

export function isCheckName(value: string): value is CheckName {
  return CHECK_NAME.some((name) => name === value);
}

export function isCheckReason(value: string): value is CheckReason {
  return CHECK_REASON.some((reason) => reason === value);
}

export function isCheckStatus(value: string): value is CheckStatus {
  return CHECK_STATUS.some((status) => status === value);
}

export function isServiceTargetStatus(value: string): value is ServiceTargetStatus {
  return SERVICE_TARGET_STATUS.some((status) => status === value);
}

export function isServiceTargetReason(value: string): value is ServiceTargetReason {
  return SERVICE_TARGET_REASON.some((reason) => reason === value);
}

export function isServiceObservationStatus(value: string): value is ServiceObservationStatus {
  return SERVICE_OBSERVATION_STATUS.some((status) => status === value);
}

export function isProbeStatus(value: string): value is ProbeStatus {
  return PROBE_STATUS.some((status) => status === value);
}

export function isProbeProtocol(value: string): value is ProbeProtocol {
  return PROBE_PROTOCOL.some((protocol) => protocol === value);
}

export function isProbeScope(value: string): value is ProbeScope {
  return PROBE_SCOPE.some((scope) => scope === value);
}

export function isProbeMethod(value: string): value is ProbeMethod {
  return PROBE_METHOD.some((method) => method === value);
}

export function isProbeReason(value: string): value is ProbeReason {
  return PROBE_REASON.some((reason) => reason === value);
}

export function isProbeAttribution(value: string): value is ProbeAttribution {
  return PROBE_ATTRIBUTION.some((attribution) => attribution === value);
}
