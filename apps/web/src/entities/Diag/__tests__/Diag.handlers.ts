import { http, HttpResponse } from 'msw';

import { isRecord } from '@shared/lib/isRecord';

import { DIAG_ENDPOINT } from '../api/Diag.endpoints';
import type { ReportWire, ServiceProbeReportWire, ServiceReportWire } from '../api/Diag.schema';
import {
  DIAG_REPORT_FIXTURE,
  createMockServiceProbeReport,
  createMockServiceReport,
  type ServiceProbeBody,
} from './Diag.fixture';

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

export function createDiagHandlers(
  report: ReportWire = DIAG_REPORT_FIXTURE,
  resolveService: (url: URL) => ServiceReportWire = createMockServiceReport,
  probeService: (body: ServiceProbeBody) => ServiceProbeReportWire = createMockServiceProbeReport
) {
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
  ];
}
