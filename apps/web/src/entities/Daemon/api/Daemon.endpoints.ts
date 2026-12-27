/**
 * Daemon API routes, including apply transactions and request-response `/api/clash/*` proxies.
 * Live streams arrive through the single `GET /api/events` SSE endpoint instead of proxied sockets.
 */
export const DAEMON_ENDPOINT = {
  status: () => '/api/status',
  recovery: () => '/api/status/recovery',
  events: () => '/api/events',
  history: () => '/api/history',
  service: () => '/api/service',
  serviceAction: (action: string) => `/api/service/${action}`,
  restart: () => '/api/daemon/restart',
  apply: () => '/api/apply',
  applyState: (id: string) => `/api/apply/${id}`,
  applyConfirm: (id: string) => `/api/apply/${id}/confirm`,
  clashConfigs: () => '/api/clash/configs',
} as const;
