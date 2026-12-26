import { http, HttpResponse } from 'msw';

import type { UpdatesWire } from '@shared/api/daemon.generated';
import { SCHEMA_FORK_VERSION } from '@shared/api/generated';

import { UPDATE_ENDPOINT } from '../api/Update.endpoints';

export const UPDATES_IDLE_FIXTURE: UpdatesWire = {
  enabled: false,
  route: { mode: 'direct' },
  channel: 'testing',
  feed_configured: true,
  package_manager_available: true,
  installed_metabox: '0.1.0',
  installed_core: SCHEMA_FORK_VERSION,
  pinned_core: SCHEMA_FORK_VERSION,
};

export function createUpdateHandlers(initial: Partial<UpdatesWire> = {}) {
  const state: UpdatesWire = { ...UPDATES_IDLE_FIXTURE, ...initial };

  return [http.get(UPDATE_ENDPOINT.updates(), () => HttpResponse.json(state))];
}
