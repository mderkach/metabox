import { useCallback, useMemo, useState } from 'react';

import {
  useClearDiagnosticTrace,
  useDiagnosticBundle,
  useDiagnosticTrace,
  useStartDiagnosticTrace,
  useStopDiagnosticTrace,
  type DiagnosticBundleRequest,
} from '@entities/Diag';

import { diagnosticBundleFilename, downloadDiagnosticBundle, formatDiagnosticBundle } from './DiagBundle.download';

const TRACE_DURATION_SHORT = 15;
const TRACE_DURATION_DEFAULT = 60;
const TRACE_DURATION_LONG = 180;
const TRACE_DURATION_MAX = 300;

export const TRACE_DURATION_OPTIONS = [
  TRACE_DURATION_SHORT,
  TRACE_DURATION_DEFAULT,
  TRACE_DURATION_LONG,
  TRACE_DURATION_MAX,
] as const;
export type TraceDurationSeconds = (typeof TRACE_DURATION_OPTIONS)[number];
const DEFAULT_TRACE_DURATION: TraceDurationSeconds = TRACE_DURATION_DEFAULT;

/**
 * Coordinates the optional bounded reproduction trace and the on-demand diagnostic bundle
 * preview so local download is enabled only for the exact preview matching the current toggle state.
 */
export function useDiagBundleWorkflow(proxy: string) {
  const trace = useDiagnosticTrace();
  const startTrace = useStartDiagnosticTrace();
  const stopTrace = useStopDiagnosticTrace();
  const clearTrace = useClearDiagnosticTrace();

  const [durationSeconds, setDurationSeconds] = useState<TraceDurationSeconds>(DEFAULT_TRACE_DURATION);
  const [includeTrace, setIncludeTrace] = useState(true);
  const [request, setRequest] = useState<DiagnosticBundleRequest | null>(null);

  const hasCapturedTrace = trace.data?.state === 'captured' || trace.data?.state === 'recording';
  const effectiveIncludeTrace = hasCapturedTrace && includeTrace;

  const bundleQuery = useDiagnosticBundle(request);

  const serialized = useMemo(
    () => (bundleQuery.data !== undefined ? formatDiagnosticBundle(bundleQuery.data) : null),
    [bundleQuery.data]
  );

  const previewMatchesCurrent =
    request !== null &&
    bundleQuery.data !== undefined &&
    !bundleQuery.isFetching &&
    request.params.trace === effectiveIncludeTrace &&
    (request.params.proxy ?? '') === proxy;

  const prepare = useCallback(() => {
    setRequest((prev) => ({
      params: { proxy, trace: effectiveIncludeTrace },
      run: (prev?.run ?? 0) + 1,
    }));
  }, [effectiveIncludeTrace, proxy]);

  const download = useCallback(() => {
    if (!previewMatchesCurrent || serialized === null) {
      return;
    }
    downloadDiagnosticBundle(serialized, diagnosticBundleFilename(bundleQuery.data.generated_at));
  }, [bundleQuery.data, previewMatchesCurrent, serialized]);

  return {
    trace,
    startTrace,
    stopTrace,
    clearTrace,
    durationSeconds,
    setDurationSeconds,
    includeTrace,
    setIncludeTrace,
    hasCapturedTrace,
    bundleQuery,
    serialized,
    previewMatchesCurrent,
    hasRequested: request !== null,
    prepare,
    download,
  };
}
