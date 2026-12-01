import type { AxiosRequestConfig } from 'axios';

import { ApiClientInstance } from '@shared/api';

import { DIAG_ENDPOINT } from './Diag.endpoints';
import type { ReportWire, ServiceProbeReportWire, ServiceReportWire } from './Diag.schema';

export interface ServiceDiagTarget {
  etag?: string;
  /** Zero-based index inside the daemon's `route.rules` array. */
  index?: number;
  service?: string;
  draft?: boolean;
}

export interface ServiceProbeInput extends ServiceDiagTarget {
  direct?: boolean;
}

/**
 * A run sends packets from the router and leaves lines in the sing-box log: a
 * connection to the redirect port and a node probe. So it runs only on a user
 * action.
 */
export async function getDiagReport(proxy: string, config?: AxiosRequestConfig): Promise<ReportWire> {
  return ApiClientInstance.get<ReportWire>(DIAG_ENDPOINT.report(), {
    ...config,
    params: proxy === '' ? undefined : { proxy },
  });
}

/** Read-only service rule resolution and live observations; sends no probe traffic. */
export async function getServiceDiag(
  target: ServiceDiagTarget,
  config?: AxiosRequestConfig
): Promise<ServiceReportWire> {
  return ApiClientInstance.get<ServiceReportWire>(DIAG_ENDPOINT.service(), {
    ...config,
    params: {
      ...(target.etag !== undefined && target.etag !== '' ? { etag: target.etag } : {}),
      ...(target.index !== undefined ? { index: target.index } : {}),
      ...(target.service !== undefined && target.service !== '' ? { service: target.service } : {}),
      ...(target.draft === true ? { draft: true } : {}),
    },
  });
}

/** User-initiated scoped route probes; never runs automatically or falls back to direct. */
export async function probeServiceDiag(
  input: ServiceProbeInput,
  config?: AxiosRequestConfig
): Promise<ServiceProbeReportWire> {
  return ApiClientInstance.post<ServiceProbeReportWire>(
    DIAG_ENDPOINT.serviceProbe(),
    {
      ...(input.etag !== undefined && input.etag !== '' ? { etag: input.etag } : {}),
      ...(input.index !== undefined ? { index: input.index } : {}),
      ...(input.service !== undefined && input.service !== '' ? { service: input.service } : {}),
      ...(input.draft === true ? { draft: true } : {}),
      ...(input.direct === true ? { direct: true } : {}),
    },
    config
  );
}
