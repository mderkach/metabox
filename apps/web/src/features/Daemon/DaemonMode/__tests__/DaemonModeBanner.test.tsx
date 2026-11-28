import { renderWithQuery } from '@test/renderWithQuery';
import { server } from '@test/server';
import { screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { http, HttpResponse } from 'msw';
import { beforeEach, describe, expect, it } from 'vitest';

import { CONFIG_ENDPOINT } from '@entities/Config';
import { DAEMON_ENDPOINT } from '@entities/Daemon';
import {
  CLASH_CONFIGS_FIXTURE,
  DAEMON_STATUS_FIXTURE,
  SERVICE_FAILED_FIXTURE,
  SERVICE_RUNNING_FIXTURE,
} from '@entities/Daemon/__tests__/Daemon.fixture';

import { DaemonModeStore } from '../model';
import { DaemonModeBanner } from '../ui/DaemonModeBanner';

const ROUTED_CONFIG = JSON.stringify({
  outbounds: [
    { type: 'direct', tag: 'direct' },
    { type: 'selector', tag: 'proxy' },
  ],
  route: {
    rules: [
      { clash_mode: 'Direct', outbound: 'direct' },
      { clash_mode: 'Global', outbound: 'proxy' },
    ],
  },
});

const CUSTOM_DEFAULT_CONFIG = JSON.stringify({
  experimental: { clash_api: { default_mode: 'Office' } },
  outbounds: [
    { type: 'direct', tag: 'direct' },
    { type: 'vless', tag: 'office-vpn' },
  ],
  route: {
    rules: [
      { clash_mode: 'Direct', outbound: 'direct' },
      { clash_mode: 'Office', outbound: 'office-vpn' },
    ],
  },
});

describe('DaemonModeBanner', () => {
  beforeEach(() => {
    DaemonModeStore.getState().clearSwitched();
    server.use(
      http.get(DAEMON_ENDPOINT.status(), () => HttpResponse.json(DAEMON_STATUS_FIXTURE)),
      http.get(DAEMON_ENDPOINT.service(), () => HttpResponse.json(SERVICE_RUNNING_FIXTURE)),
      http.get(CONFIG_ENDPOINT.config(), () => HttpResponse.text(ROUTED_CONFIG))
    );
  });

  it('stays hidden in the default mode and appears when another mode is active', async () => {
    let mode = 'Direct';
    const patches: unknown[] = [];
    server.use(
      http.get(DAEMON_ENDPOINT.clashConfigs(), () => HttpResponse.json({ ...CLASH_CONFIGS_FIXTURE, mode })),
      http.patch(DAEMON_ENDPOINT.clashConfigs(), async ({ request }) => {
        const body: unknown = await request.json();
        patches.push(body);
        if (typeof body === 'object' && body !== null && 'mode' in body && typeof body.mode === 'string') {
          mode = body.mode;
        }
        return new HttpResponse(null, { status: 204 });
      })
    );
    DaemonModeStore.getState().markSwitched('Direct', Date.now());
    const user = userEvent.setup();

    renderWithQuery(
      <>
        <DaemonModeBanner />
        <main id='content' tabIndex={-1}>
          Экран
        </main>
      </>
    );

    expect(await screen.findByText('Правила маршрутизации отключены. Весь трафик идёт напрямую.')).toBeInTheDocument();
    expect(screen.getByText('· Включено только что.')).toBeInTheDocument();

    await user.click(screen.getByRole('button', { name: 'Вернуть «по правилам»' }));

    await waitFor(() => {
      expect(patches).toEqual([{ mode: 'Rule' }]);
      expect(screen.queryByRole('button', { name: 'Вернуть «по правилам»' })).not.toBeInTheDocument();
    });
    expect(screen.getByRole('main')).toHaveFocus();
  });

  it('respects a custom experimental.clash_api.default_mode and restores it', async () => {
    let mode = 'Rule';
    const patches: unknown[] = [];
    server.use(
      http.get(CONFIG_ENDPOINT.config(), () => HttpResponse.text(CUSTOM_DEFAULT_CONFIG)),
      http.get(DAEMON_ENDPOINT.clashConfigs(), () =>
        HttpResponse.json({ ...CLASH_CONFIGS_FIXTURE, mode, 'mode-list': ['Office', 'Rule', 'Direct'] })
      ),
      http.patch(DAEMON_ENDPOINT.clashConfigs(), async ({ request }) => {
        const body: unknown = await request.json();
        patches.push(body);
        if (typeof body === 'object' && body !== null && 'mode' in body && typeof body.mode === 'string') {
          mode = body.mode;
        }
        return new HttpResponse(null, { status: 204 });
      })
    );
    const user = userEvent.setup();

    renderWithQuery(<DaemonModeBanner />);

    expect(await screen.findByText('Режим маршрутизации: по правилам.')).toBeInTheDocument();
    await user.click(screen.getByRole('button', { name: 'Вернуть «Office»' }));

    await waitFor(() => {
      expect(patches).toEqual([{ mode: 'Office' }]);
      expect(screen.queryByRole('button', { name: 'Вернуть «Office»' })).not.toBeInTheDocument();
    });
  });

  it('stays hidden when the core is stopped', async () => {
    server.use(
      http.get(DAEMON_ENDPOINT.service(), () => HttpResponse.json(SERVICE_FAILED_FIXTURE)),
      http.get(DAEMON_ENDPOINT.clashConfigs(), () => HttpResponse.json({ ...CLASH_CONFIGS_FIXTURE, mode: 'Direct' }))
    );

    renderWithQuery(<DaemonModeBanner />);

    await waitFor(() => {
      expect(screen.queryByRole('button', { name: /Вернуть/ })).not.toBeInTheDocument();
    });
  });
});
