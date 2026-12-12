import { queryOptions, skipToken, useMutation, useQuery, useQueryClient } from '@tanstack/react-query';

import { CACHE_TIME, decodeResponse } from '@shared/api';
import { MS_IN_SECOND } from '@shared/lib/time';

import { toDiagCheck, toDiagChecks, toServiceDiagReport, toServiceProbeReport } from '../model/Diag.adapter';
import { DIAG_STATUS } from '../model/Diag.model';
import {
  clearDiagnosticTrace,
  getDiagReport,
  getDiagnosticBundle,
  getDiagnosticTrace,
  getServiceDiag,
  probeServiceDiag,
  startDiagnosticTrace,
  stopDiagnosticTrace,
  type DiagnosticBundleParams,
  type ServiceDiagTarget,
  type ServiceProbeInput,
} from './Diag.api';
import {
  DiagnosticBundleSchema,
  DiagnosticTraceStatusSchema,
  ReportSchema,
  ServiceProbeReportSchema,
  ServiceReportSchema,
  type CheckWire,
  type DiagnosticTraceStatusWire,
} from './Diag.schema';

/** A run the user asked for: the node and the mark of the "Check" press. */
export interface DiagRun {
  proxy: string;
  /** Unique for every press, including after returning to the screen: otherwise the key would match a run from the cache. */
  run: number;
}

const DEFAULT_BUNDLE_LINES = 200;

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
  bundle: (params: DiagnosticBundleParams, run: number) =>
    [
      ...DIAG_QUERY.all,
      'bundle',
      params.proxy ?? '',
      params.lines ?? DEFAULT_BUNDLE_LINES,
      params.level ?? '',
      params.trace === true,
      run,
    ] as const,
  trace: () => [...DIAG_QUERY.all, 'trace'] as const,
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

/** Reads the bounded reproduction trace status; polls every second while recording. */
export function useDiagnosticTrace() {
  return useQuery<DiagnosticTraceStatusWire>({
    queryKey: DIAG_QUERY.trace(),
    queryFn: async (context) => decodeResponse(DiagnosticTraceStatusSchema, await getDiagnosticTrace(context), 'diag'),
    staleTime: 0,
    gcTime: CACHE_TIME.Minute,
    retry: false,
    refetchInterval: (query) => (query.state.data?.state === 'recording' ? MS_IN_SECOND : false),
    meta: { showError: false },
  });
}

/** Starts a bounded reproduction trace and updates the cached trace status immediately. */
export function useStartDiagnosticTrace() {
  const client = useQueryClient();

  return useMutation({
    mutationFn: async (durationSeconds: number) =>
      decodeResponse(DiagnosticTraceStatusSchema, await startDiagnosticTrace(durationSeconds), 'diag'),
    onSuccess: (status) => {
      client.setQueryData(DIAG_QUERY.trace(), status);
    },
    retry: false,
    meta: { showError: true, errorMessageKey: 'source.diag' },
  });
}

/** Stops an active reproduction trace immediately and updates cached trace status. */
export function useStopDiagnosticTrace() {
  const client = useQueryClient();

  return useMutation({
    mutationFn: async () => decodeResponse(DiagnosticTraceStatusSchema, await stopDiagnosticTrace(), 'diag'),
    onSuccess: (status) => {
      client.setQueryData(DIAG_QUERY.trace(), status);
    },
    retry: false,
    meta: { showError: true, errorMessageKey: 'source.diag' },
  });
}

/** Clears and releases the in-memory trace buffer. */
export function useClearDiagnosticTrace() {
  const client = useQueryClient();

  return useMutation({
    mutationFn: async () => {
      await clearDiagnosticTrace();
    },
    onSuccess: async () => {
      await client.invalidateQueries({ queryKey: DIAG_QUERY.trace() });
    },
    retry: false,
    meta: { showError: true, errorMessageKey: 'source.diag' },
  });
}

export interface DiagnosticBundleRequest {
  params: DiagnosticBundleParams;
  run: number;
}

/** Fetches a read-only diagnostic bundle only when the operator explicitly requests a preview. */
export function useDiagnosticBundle(request: DiagnosticBundleRequest | null) {
  return useQuery({
    queryKey: DIAG_QUERY.bundle(request?.params ?? {}, request?.run ?? 0),
    queryFn: async (context) =>
      decodeResponse(DiagnosticBundleSchema, await getDiagnosticBundle(request?.params ?? {}, context), 'diag'),
    enabled: request !== null,
    staleTime: Infinity,
    gcTime: CACHE_TIME.Minute,
    retry: false,
    meta: { showError: true, errorMessageKey: 'source.diag' },
  });
}
