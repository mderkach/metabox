export const DATAPLANE_ENDPOINT = {
  dataplane: () => '/api/dataplane',
  preview: () => '/api/dataplane/preview',
  applyState: (id: string) => `/api/dataplane/apply/${id}`,
  applyConfirm: (id: string) => `/api/dataplane/apply/${id}/confirm`,
} as const;
