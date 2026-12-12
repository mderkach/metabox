/** Dataplane diagnostics address. The daemon does not check an empty node: the `proxy` string arrives as a skip. */
export const DIAG_ENDPOINT = {
  report: () => '/api/diag',
  service: () => '/api/diag/service',
  serviceProbe: () => '/api/diag/service/probe',
  bundle: () => '/api/diag/bundle',
  trace: () => '/api/diag/trace',
  traceStop: () => '/api/diag/trace/stop',
} as const;
