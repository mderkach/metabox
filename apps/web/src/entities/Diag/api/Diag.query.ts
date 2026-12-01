import { queryOptions, skipToken, useMutation, useQuery } from '@tanstack/react-query';

import { CACHE_TIME, decodeResponse } from '@shared/api';

import { toDiagCheck, toDiagChecks, toServiceDiagReport, toServiceProbeReport } from '../model/Diag.adapter';
import { DIAG_STATUS } from '../model/Diag.model';
import {
  getDiagReport,
  getServiceDiag,
  probeServiceDiag,
  type ServiceDiagTarget,
  type ServiceProbeInput,
} from './Diag.api';
import { ReportSchema, ServiceProbeReportSchema, ServiceReportSchema, type CheckWire } from './Diag.schema';

/** A run the user asked for: the node and the mark of the "Check" press. */
export interface DiagRun {
  proxy: string;
  /** Unique for every press, including after returning to the screen: otherwise the key would match a run from the cache. */
  run: number;
}

export const DIAG_QUERY = {
  all: ['diag'] as const,
  lastRouting: () => [...DIAG_QUERY.all, 'last-routing'] as const,
  report: (target: DiagRun) => [...DIAG_QUERY.all, 'report', target.proxy, target.run] as const,
  service: (target: ServiceDiagTarget) =>
    [
      ...DIAG_QUERY.all,
      'service',
      target.etag ?? '',
      target.index ?? null,
      target.service ?? '',
      target.draft === true,
    ] as const,
} as const;

function lastRoutingOptions() {
  return queryOptions<CheckWire | null>({
    queryKey: DIAG_QUERY.lastRouting(),
    queryFn: skipToken,
    gcTime: CACHE_TIME.Minute,
    staleTime: Infinity,
  });
}

function toRoutingFailure(check: CheckWire | null) {
  return check?.status === DIAG_STATUS.Fail ? toDiagCheck(check) : undefined;
}

/** Reads the last completed check in this client without sending probe traffic. */
export function useLastRoutingFailure() {
  return useQuery({ ...lastRoutingOptions(), select: toRoutingFailure }).data;
}

/**
 * The press mark in the key: every "Check" is a new run, not a cache read.
 * There are no retries: a check failure is a report row, not an HTTP code, and
 * a retry would only send the packets again.
 */
export function getDiagOptions(target: DiagRun) {
  return queryOptions({
    queryKey: DIAG_QUERY.report(target),
    queryFn: async (context) => {
      const report = decodeResponse(ReportSchema, await getDiagReport(target.proxy, context), 'diag');
      const last = lastRoutingOptions();
      context.client.setQueryDefaults(last.queryKey, last);
      context.client.setQueryData(last.queryKey, report.checks.find((check) => check.name === 'routing_setup') ?? null);

      return report;
    },
    staleTime: CACHE_TIME.Minute,
    gcTime: CACHE_TIME.Minute,
    retry: false,
    meta: { showError: true, errorMessageKey: 'source.diag' },
  });
}

/** `null` means the check has not been run yet: the query does not run, there is no polling. */
export function useDiagReport(target: DiagRun | null) {
  return useQuery({
    ...getDiagOptions(target ?? { proxy: '', run: 0 }),
    enabled: target !== null,
    select: toDiagChecks,
  });
}

/** Read-only context and live observation query for a selected service rule. Sends no probe traffic. */
export function getServiceDiagOptions(target: ServiceDiagTarget) {
  return queryOptions({
    queryKey: DIAG_QUERY.service(target),
    queryFn: async (context) => decodeResponse(ServiceReportSchema, await getServiceDiag(target, context), 'diag'),
    staleTime: 0,
    gcTime: CACHE_TIME.Minute,
    retry: false,
    meta: { showError: true, errorMessageKey: 'source.diag' },
  });
}

export function useServiceDiag(target: ServiceDiagTarget | null) {
  return useQuery({
    ...getServiceDiagOptions(target ?? {}),
    enabled: target !== null,
    select: toServiceDiagReport,
  });
}

/** Explicit user-triggered mutation for running scoped route probes; never auto-runs. */
export function useServiceProbeMutation() {
  return useMutation({
    mutationFn: async (input: ServiceProbeInput) => {
      const wire = decodeResponse(ServiceProbeReportSchema, await probeServiceDiag(input), 'diag');
      return toServiceProbeReport(wire);
    },
    retry: false,
    meta: { showError: true, errorMessageKey: 'source.diag' },
  });
}
