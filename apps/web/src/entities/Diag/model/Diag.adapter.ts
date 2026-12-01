import type {
  CheckWire,
  ReportWire,
  ServiceObservationsWire,
  ServiceProbeReportWire,
  ServiceProbeResultWire,
  ServiceReportWire,
  ServiceRuleContextWire,
} from '../api/Diag.schema';
import {
  DIAG_STATUS,
  isCheckStatus,
  isProbeStatus,
  isServiceObservationStatus,
  isServiceTargetStatus,
  PROBE_STATUS_VALUE,
  SERVICE_OBS_STATUS,
  SERVICE_STATUS,
  type DiagCheck,
  type ServiceDiagReport,
  type ServiceObservations,
  type ServiceProbeReport,
  type ServiceProbeResult,
  type ServiceRuleContext,
} from './Diag.model';

function nonEmptyOrNull(value: string | undefined): string | null {
  return value === undefined || value === '' ? null : value;
}

/**
 * An unfamiliar status is read as a failure: a check whose outcome the panel
 * did not understand cannot be shown as passed.
 */
export function toDiagCheck(wire: CheckWire): DiagCheck {
  return {
    name: wire.name,
    status: isCheckStatus(wire.status) ? wire.status : DIAG_STATUS.Fail,
    reason: nonEmptyOrNull(wire.reason),
    detail: nonEmptyOrNull(wire.detail),
    missing: wire.missing ?? [],
    delayMs: wire.delay_ms ?? null,
  };
}

/** The daemon order is kept: it is fixed, from ports to the internet exit. */
export function toDiagChecks(wire: ReportWire): DiagCheck[] {
  return wire.checks.map(toDiagCheck);
}

function toServiceRuleContext(wire: ServiceRuleContextWire): ServiceRuleContext {
  return {
    index: wire.index,
    etag: wire.etag,
    name: nonEmptyOrNull(wire.name),
    services: wire.services,
    action: wire.action,
    outbound: nonEmptyOrNull(wire.outbound),
    outboundType: nonEmptyOrNull(wire.outbound_type),
    activeNode: nonEmptyOrNull(wire.active_node),
    dnsServer: nonEmptyOrNull(wire.dns_server),
    dnsServerType: nonEmptyOrNull(wire.dns_server_type),
    dnsDetour: nonEmptyOrNull(wire.dns_detour),
  };
}

function toServiceObservations(wire: ServiceObservationsWire): ServiceObservations {
  return {
    status: isServiceObservationStatus(wire.status) ? wire.status : SERVICE_OBS_STATUS.RuntimeUnavailable,
    observedAt: nonEmptyOrNull(wire.observed_at),
    runtimeRule: nonEmptyOrNull(wire.runtime_rule),
    detail: nonEmptyOrNull(wire.detail),
    matches: wire.matches.map((item) => ({
      connectionId: item.connection_id,
      host: item.host,
      network: item.network,
      sourceIp: item.source_ip,
      deviceName: nonEmptyOrNull(item.device_name),
      rule: item.rule,
      action: item.action,
      chain: item.chain,
      observedOutbound: nonEmptyOrNull(item.observed_outbound),
      startedAt: item.started_at,
      upload: item.upload,
      download: item.download,
    })),
  };
}

export function toServiceDiagReport(wire: ServiceReportWire): ServiceDiagReport {
  return {
    status: isServiceTargetStatus(wire.status) ? wire.status : SERVICE_STATUS.Missing,
    reason: nonEmptyOrNull(wire.reason),
    currentEtag: nonEmptyOrNull(wire.current_etag),
    rule: wire.rule === undefined ? null : toServiceRuleContext(wire.rule),
    observations: wire.observations === undefined ? null : toServiceObservations(wire.observations),
  };
}

function toServiceProbeResult(wire: ServiceProbeResultWire): ServiceProbeResult {
  return {
    scope: wire.scope,
    protocol: wire.protocol,
    // Unknown statuses degrade conservatively to `unknown` rather than claiming observed.
    status: isProbeStatus(wire.status) ? wire.status : PROBE_STATUS_VALUE.Unknown,
    method: wire.method,
    source: wire.source,
    target: nonEmptyOrNull(wire.target),
    path: nonEmptyOrNull(wire.path),
    observed: nonEmptyOrNull(wire.observed),
    delayMs: wire.delay_ms ?? null,
    attribution: wire.attribution,
    reason: nonEmptyOrNull(wire.reason),
    detail: nonEmptyOrNull(wire.detail),
  };
}

export function toServiceProbeReport(wire: ServiceProbeReportWire): ServiceProbeReport {
  return {
    target: toServiceDiagReport(wire.target),
    checkedAt: nonEmptyOrNull(wire.checked_at),
    probes: wire.probes.map(toServiceProbeResult),
    directProbes: (wire.direct_probes ?? []).map(toServiceProbeResult),
  };
}
