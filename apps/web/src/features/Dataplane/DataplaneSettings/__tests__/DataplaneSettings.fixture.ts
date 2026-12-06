import { server } from '@test/server';
import { http, HttpResponse } from 'msw';

import { CONFIG_ENDPOINT } from '@entities/Config';
import { DAEMON_ENDPOINT } from '@entities/Daemon';
import { DAEMON_STATUS_FIXTURE } from '@entities/Daemon/__tests__/Daemon.fixture';
import { DATAPLANE_FIXTURE } from '@entities/Dataplane/__tests__/Dataplane.fixture';
import { createDataplaneMock } from '@entities/Dataplane/__tests__/Dataplane.handlers';
import type { DataplaneWire } from '@shared/api/daemon.generated';

export const SETTINGS_CORE = JSON.stringify({
  inbounds: [
    { type: 'redirect', tag: 'traffic-tcp', listen: '0.0.0.0', listen_port: 5331 },
    { type: 'tproxy', tag: 'traffic-udp', listen: '0.0.0.0', listen_port: 5332, network: 'udp' },
    { type: 'direct', tag: 'dns-local', listen: '127.0.0.1', listen_port: 5333, network: 'udp' },
  ],
  route: { default_mark: 100, rules: [{ inbound: ['dns-local'], action: 'hijack-dns' }] },
});

export const SETTINGS_DISABLED: DataplaneWire = {
  ...DATAPLANE_FIXTURE,
  applied: false,
  model: { ...DATAPLANE_FIXTURE.model, enabled: false },
};

export function serveSettings(initial: DataplaneWire = DATAPLANE_FIXTURE, savedText = SETTINGS_CORE) {
  const dataplane = createDataplaneMock(initial);
  server.use(
    ...dataplane.handlers,
    http.get(DAEMON_ENDPOINT.status(), () => HttpResponse.json({ ...DAEMON_STATUS_FIXTURE, ...dataplane.status() })),
    http.get(CONFIG_ENDPOINT.config(), () => HttpResponse.text(savedText, { headers: { ETag: 'saved-core' } }))
  );
  return dataplane;
}
