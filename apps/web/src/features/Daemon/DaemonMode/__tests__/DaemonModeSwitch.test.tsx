import { renderWithQuery } from '@test/renderWithQuery';
import { server } from '@test/server';
import { screen, waitFor } from '@testing-library/react';
import { delay, http, HttpResponse } from 'msw';
import { beforeEach, describe, expect, it, vi } from 'vitest';

import { CONFIG_ENDPOINT } from '@entities/Config';
import { DAEMON_ENDPOINT } from '@entities/Daemon';
import {
  CLASH_CONFIGS_FIXTURE,
  DAEMON_STATUS_FIXTURE,
  SERVICE_RUNNING_FIXTURE,
} from '@entities/Daemon/__tests__/Daemon.fixture';
import { QueryClientInstance } from '@shared/api';

import { DaemonModeStore } from '../model';
import { DaemonModeSwitch } from '../ui/DaemonModeSwitch';

const CONFIG_WITH_ROUTE_MODES = JSON.stringify({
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

const CONFIG_WITH_DNS_MODE = JSON.stringify({
  outbounds: [{ type: 'direct', tag: 'direct' }],
  dns: { rules: [{ clash_mode: 'SafeDns', server: 'dns-direct' }] },
});

const CONFIG_WITHOUT_MODES = JSON.stringify({
  outbounds: [{ type: 'direct', tag: 'direct' }],
  route: { rules: [{ domain_suffix: ['example.com'], outbound: 'direct' }] },
});

describe('DaemonModeSwitch', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    QueryClientInstance.clear();
    DaemonModeStore.getState().clearSwitched();
    server.use(
      http.get(DAEMON_ENDPOINT.status(), () => HttpResponse.json(DAEMON_STATUS_FIXTURE)),
      http.get(DAEMON_ENDPOINT.service(), () => HttpResponse.json(SERVICE_RUNNING_FIXTURE)),
      http.get(CONFIG_ENDPOINT.config(), () => HttpResponse.text(CONFIG_WITH_ROUTE_MODES))
    );
  });

  it('shows the current runtime mode', async () => {
    server.use(http.get(DAEMON_ENDPOINT.clashConfigs(), () => HttpResponse.json(CLASH_CONFIGS_FIXTURE)));
    renderWithQuery(<DaemonModeSwitch />);

    expect(await screen.findByRole('combobox', { name: 'Режим Clash API: по правилам' })).toBeEnabled();
  });

  it('labels the mode by where its config rules lead', async () => {
    server.use(
      http.get(DAEMON_ENDPOINT.clashConfigs(), () => HttpResponse.json({ ...CLASH_CONFIGS_FIXTURE, mode: 'Global' }))
    );
    renderWithQuery(<DaemonModeSwitch inHeader />);

    expect(
      await screen.findByRole('combobox', { name: 'Режим маршрутизации: весь трафик через прокси «proxy»' })
    ).toBeEnabled();
  });

  it('shows the mode from the config rules by its name when no single outbound applies', async () => {
    server.use(
      http.get(CONFIG_ENDPOINT.config(), () => HttpResponse.text(CONFIG_WITH_DNS_MODE)),
      http.get(DAEMON_ENDPOINT.clashConfigs(), () =>
        HttpResponse.json({ ...CLASH_CONFIGS_FIXTURE, mode: 'SafeDns', 'mode-list': ['Rule', 'SafeDns'] })
      )
    );
    renderWithQuery(<DaemonModeSwitch inHeader />);

    expect(await screen.findByRole('combobox', { name: 'Режим маршрутизации: SafeDns' })).toBeInTheDocument();
  });

  it('omits the header switch when the running config has no clash_mode rules', async () => {
    server.use(
      http.get(CONFIG_ENDPOINT.config(), () => HttpResponse.text(CONFIG_WITHOUT_MODES)),
      http.get(DAEMON_ENDPOINT.clashConfigs(), () => HttpResponse.json(CLASH_CONFIGS_FIXTURE))
    );
    renderWithQuery(
      <>
        <DaemonModeSwitch inHeader />
        <DaemonModeSwitch />
      </>
    );

    expect(await screen.findByRole('combobox', { name: 'Режим Clash API: по правилам' })).toBeInTheDocument();
    await waitFor(() => {
      expect(screen.queryByRole('combobox', { name: /Режим маршрутизации/ })).not.toBeInTheDocument();
    });
  });

  it('omits the header switch when the runtime offers only one mode', async () => {
    server.use(
      http.get(DAEMON_ENDPOINT.clashConfigs(), () =>
        HttpResponse.json({ ...CLASH_CONFIGS_FIXTURE, 'mode-list': ['Rule'] })
      )
    );
    renderWithQuery(
      <>
        <DaemonModeSwitch inHeader />
        <DaemonModeSwitch />
      </>
    );

    expect(await screen.findByRole('combobox', { name: 'Режим Clash API: по правилам' })).toBeInTheDocument();
    expect(screen.queryByRole('combobox', { name: /Режим маршрутизации/ })).not.toBeInTheDocument();
  });

  it('instead of a choice names the reason when the mode is not read', async () => {
    server.use(
      http.get(DAEMON_ENDPOINT.clashConfigs(), () =>
        HttpResponse.json({ code: 'runtime_unavailable', message: 'sing-box runtime unavailable' }, { status: 502 })
      )
    );
    renderWithQuery(<DaemonModeSwitch />);

    expect(await screen.findByText('режим не прочитан: ядро не отвечает')).toBeInTheDocument();
    expect(screen.queryByRole('combobox')).not.toBeInTheDocument();
  });

  it('while the mode is being read shows a skeleton, not an empty choice', () => {
    server.use(http.get(DAEMON_ENDPOINT.clashConfigs(), async () => delay('infinite')));
    renderWithQuery(<DaemonModeSwitch />);

    expect(screen.queryByRole('combobox')).not.toBeInTheDocument();
    expect(screen.queryByText(/режим не прочитан/)).not.toBeInTheDocument();
  });
});
