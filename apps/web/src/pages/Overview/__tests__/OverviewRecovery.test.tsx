import { renderWithRouter } from '@test/renderWithRouter';
import { server } from '@test/server';
import { act, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { http, HttpResponse } from 'msw';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { CONFIG_ENDPOINT } from '@entities/Config';
import { ConnectionStore } from '@entities/Connection';
import { DAEMON_ENDPOINT, RuntimeStore } from '@entities/Daemon';
import {
  CLASH_CONFIGS_FIXTURE,
  DAEMON_STATUS_FIXTURE,
  OUTBOUND_SYSTEM_FIXTURE,
  RECOVERY_FIXTURE,
  SERVICE_RUNNING_FIXTURE,
  TRAFFIC_HISTORY_FIXTURE,
} from '@entities/Daemon/__tests__/Daemon.fixture';
import { createDataplaneMock } from '@entities/Dataplane/__tests__/Dataplane.handlers';
import { createDeviceHandlers } from '@entities/Device/__tests__/Device.handlers';
import { PROXY_ENDPOINT } from '@entities/Proxy';

import { OverviewScreen } from './OverviewScreen';

const STATUS_POLL_MS = 5000;
const MINIMAL_CONFIG = JSON.stringify({ outbounds: [{ type: 'direct', tag: 'direct' }] }, null, 2);
const REASON = RECOVERY_FIXTURE.reason;

function serveSharedRecovery(state: { present: boolean }) {
  server.use(
    http.get(CONFIG_ENDPOINT.versions(), () => HttpResponse.json({ versions: [] })),
    http.get(CONFIG_ENDPOINT.config(), () => HttpResponse.text(MINIMAL_CONFIG)),
    http.get(DAEMON_ENDPOINT.clashConfigs(), () => HttpResponse.json(CLASH_CONFIGS_FIXTURE)),
    http.get(DAEMON_ENDPOINT.service(), () => HttpResponse.json(SERVICE_RUNNING_FIXTURE)),
    http.get(DAEMON_ENDPOINT.history(), () => HttpResponse.json(TRAFFIC_HISTORY_FIXTURE)),
    http.get(PROXY_ENDPOINT.outbounds(), () => HttpResponse.json({})),
    http.get(PROXY_ENDPOINT.proxies(), () => HttpResponse.json({ proxies: {} })),
    http.get(PROXY_ENDPOINT.latency(), () => HttpResponse.json({ available: false, servers: [] })),
    http.get(DAEMON_ENDPOINT.status(), () =>
      HttpResponse.json({
        ...DAEMON_STATUS_FIXTURE,
        ...(state.present ? { recovery: RECOVERY_FIXTURE } : {}),
      })
    ),
    http.delete('/api/status/recovery', () => {
      state.present = false;
      return new HttpResponse(null, { status: 204 });
    }),
    ...createDataplaneMock().handlers,
    ...createDeviceHandlers()
  );
}

describe('overview recovery notice lifecycle across reopen and polling', () => {
  beforeEach(() => {
    ConnectionStore.getState().reset();
    RuntimeStore.getState().reset();
    RuntimeStore.getState().pushTraffic({ up: 8500, down: 43_400 });
    RuntimeStore.getState().pushSystem({ ...OUTBOUND_SYSTEM_FIXTURE, thermal: [] });
  });

  afterEach(() => {
    vi.useRealTimers();
  });

  it('reopens Overview with the dismissed recovery still cleared', async () => {
    const shared = { present: true };
    serveSharedRecovery(shared);
    const user = userEvent.setup();

    const first = renderWithRouter(OverviewScreen);
    const attention = await screen.findByRole('region', { name: /Требует внимания/ });
    expect(attention).toHaveTextContent(REASON);

    await user.click(within(attention).getByRole('button'));
    await waitFor(() => {
      expect(screen.queryByRole('region', { name: /Требует внимания/ })).not.toBeInTheDocument();
    });
    expect(shared.present).toBe(false);

    first.unmount();

    renderWithRouter(OverviewScreen);
    expect(await screen.findByRole('heading', { name: 'Обзор', level: 1 })).toBeInTheDocument();
    expect(screen.queryByRole('region', { name: /Требует внимания/ })).not.toBeInTheDocument();
  });

  it('clears the notice in an independent client on its next status poll', async () => {
    vi.useFakeTimers({ toFake: ['setInterval', 'clearInterval'] });
    const shared = { present: true };
    serveSharedRecovery(shared);

    renderWithRouter(OverviewScreen);
    const attention = await screen.findByRole('region', { name: /Требует внимания/ });
    expect(attention).toHaveTextContent(REASON);

    // Another client dismisses the recovery notice on the daemon before the next poll fires.
    shared.present = false;
    expect(screen.getByRole('region', { name: /Требует внимания/ })).toBeInTheDocument();

    await act(async () => {
      await vi.advanceTimersByTimeAsync(STATUS_POLL_MS);
    });

    await waitFor(() => {
      expect(screen.queryByRole('region', { name: /Требует внимания/ })).not.toBeInTheDocument();
    });
  });
});
