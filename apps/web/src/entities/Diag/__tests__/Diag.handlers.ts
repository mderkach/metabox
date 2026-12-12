import { http, HttpResponse } from 'msw';

import { isRecord } from '@shared/lib/isRecord';

import { DIAG_ENDPOINT } from '../api/Diag.endpoints';
import type {
  DiagnosticBundleWire,
  DiagnosticTraceEntryWire,
  DiagnosticTraceStatusWire,
  ReportWire,
  ServiceProbeReportWire,
  ServiceReportWire,
} from '../api/Diag.schema';
import {
  DIAG_REPORT_FIXTURE,
  createMockServiceProbeReport,
  createMockServiceReport,
  type ServiceProbeBody,
} from './Diag.fixture';
import {
  DIAGNOSTIC_BUNDLE_HEALTHY_FIXTURE,
  DIAGNOSTIC_TRACE_CAPTURED_ENTRIES,
  DIAGNOSTIC_TRACE_IDLE_FIXTURE,
} from './DiagBundle.fixture';

function toProbeBody(raw: unknown): ServiceProbeBody {
  if (!isRecord(raw)) return {};
  return {
    ...(typeof raw.etag === 'string' ? { etag: raw.etag } : {}),
    ...(typeof raw.index === 'number' ? { index: raw.index } : {}),
    ...(typeof raw.service === 'string' ? { service: raw.service } : {}),
    ...(typeof raw.draft === 'boolean' ? { draft: raw.draft } : {}),
    ...(typeof raw.direct === 'boolean' ? { direct: raw.direct } : {}),
  };
}

/** Without a node the outbound-through-node row is a skip, as in the daemon. */
function withoutProxy(report: ReportWire): ReportWire {
  return {
    checks: report.checks.map((check) =>
      check.name === 'proxy' ? { name: 'proxy', status: 'skipped', reason: 'proxy_unset' } : check
    ),
  };
}

const TRACE_MIN_SECONDS = 15;
const TRACE_DEFAULT_SECONDS = 60;
const TRACE_MAX_SECONDS = 300;

export interface DiagnosticMockOptions {
  bundle?: DiagnosticBundleWire;
  initialTrace?: DiagnosticTraceStatusWire;
  traceEntries?: DiagnosticTraceEntryWire[];
}

export function createDiagHandlers(
  report: ReportWire = DIAG_REPORT_FIXTURE,
  resolveService: (url: URL) => ServiceReportWire = createMockServiceReport,
  probeService: (body: ServiceProbeBody) => ServiceProbeReportWire = createMockServiceProbeReport,
  diagnostic: DiagnosticMockOptions = {}
) {
  let traceState: DiagnosticTraceStatusWire = { ...(diagnostic.initialTrace ?? DIAGNOSTIC_TRACE_IDLE_FIXTURE) };
  let traceEntries: DiagnosticTraceEntryWire[] = [...(diagnostic.traceEntries ?? DIAGNOSTIC_TRACE_CAPTURED_ENTRIES)];
  const baseBundle = diagnostic.bundle ?? DIAGNOSTIC_BUNDLE_HEALTHY_FIXTURE;

  return [
    http.get(DIAG_ENDPOINT.report(), ({ request }) => {
      const proxy = new URL(request.url).searchParams.get('proxy');

      return HttpResponse.json(proxy === null || proxy === '' ? withoutProxy(report) : report);
    }),
    http.get(DIAG_ENDPOINT.service(), ({ request }) => HttpResponse.json(resolveService(new URL(request.url)))),
    http.post(DIAG_ENDPOINT.serviceProbe(), async ({ request }) => {
      const raw: unknown = await request.json().catch(() => ({}));

      return HttpResponse.json(probeService(toProbeBody(raw)));
    }),
    http.get(DIAG_ENDPOINT.bundle(), ({ request }) => {
      const includeTrace = new URL(request.url).searchParams.get('trace') === 'true';
      const payload: DiagnosticBundleWire = includeTrace
        ? {
            ...baseBundle,
            trace:
              traceState.state === 'idle'
                ? { status: 'skipped', reason: 'no_trace_captured' }
                : { status: 'ok', meta: { ...traceState }, entries: traceEntries },
          }
        : baseBundle;

      return HttpResponse.json(payload, { headers: { 'Cache-Control': 'no-store' } });
    }),
    http.get(DIAG_ENDPOINT.trace(), () => HttpResponse.json(traceState, { headers: { 'Cache-Control': 'no-store' } })),
    http.post(DIAG_ENDPOINT.trace(), async ({ request }) => {
      if (traceState.state === 'recording') {
        return HttpResponse.json(
          { code: 'trace_in_progress', message: 'reproduction trace is already recording' },
          { status: 409 }
        );
      }

      const raw: unknown = await request.json().catch(() => ({}));
      const duration =
        isRecord(raw) && typeof raw.duration_seconds === 'number' && raw.duration_seconds > 0
          ? raw.duration_seconds
          : TRACE_DEFAULT_SECONDS;

      if (duration < TRACE_MIN_SECONDS || duration > TRACE_MAX_SECONDS) {
        return HttpResponse.json(
          { code: 'diag_query_invalid', message: 'trace duration must be between 15 and 300 seconds' },
          { status: 400 }
        );
      }

      traceEntries = [...(diagnostic.traceEntries ?? DIAGNOSTIC_TRACE_CAPTURED_ENTRIES)];
      traceState = {
        ...DIAGNOSTIC_TRACE_IDLE_FIXTURE,
        state: 'recording',
        duration_seconds: duration,
        elapsed_seconds: 1,
        remaining_seconds: Math.max(duration - 1, 0),
        started_at: new Date().toISOString(),
        entry_count: traceEntries.length,
        byte_size: 248,
        core_stream: 'active',
      };

      return HttpResponse.json(traceState, { headers: { 'Cache-Control': 'no-store' } });
    }),
    http.post(DIAG_ENDPOINT.traceStop(), () => {
      if (traceState.state === 'recording') {
        traceState = {
          ...traceState,
          state: 'captured',
          remaining_seconds: 0,
          stopped_at: new Date().toISOString(),
          core_stream: traceState.core_stream === 'active' ? 'stopped' : traceState.core_stream,
        };
      }

      return HttpResponse.json(traceState, { headers: { 'Cache-Control': 'no-store' } });
    }),
    http.delete(DIAG_ENDPOINT.trace(), () => {
      traceState = { ...DIAGNOSTIC_TRACE_IDLE_FIXTURE };
      traceEntries = [];

      return new HttpResponse(null, { status: 204, headers: { 'Cache-Control': 'no-store' } });
    }),
  ];
}
