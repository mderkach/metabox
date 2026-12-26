export const UPDATE_ENDPOINT = {
  updates: () => '/api/updates',
  settings: () => '/api/updates/settings',
  check: () => '/api/updates/check',
  core: () => '/api/updates/core',
  coreState: (id: string) => `/api/updates/core/${id}`,
  coreConfirm: (id: string) => `/api/updates/core/${id}/confirm`,
  panel: () => '/api/updates/panel',
} as const;
