export const DATAPLANE_ENDPOINT = {
  dataplane: () => '/api/dataplane',
  networks: () => '/api/dataplane/networks',
  preview: () => '/api/dataplane/preview',
  applyState: (id: string) => `/api/dataplane/apply/${id}`,
  applyConfirm: (id: string) => `/api/dataplane/apply/${id}/confirm`,
} as const;
