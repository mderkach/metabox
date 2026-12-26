import { renderWithRouter } from '@test/renderWithRouter';
import { server } from '@test/server';
import { screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import i18next from 'i18next';
import { http, HttpResponse } from 'msw';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';

import { createAuthHandlers } from '@entities/Auth/__tests__/Auth.handlers';
import { DAEMON_ENDPOINT } from '@entities/Daemon';
import {
  DAEMON_STATUS_FIXTURE,
  SERVICE_DRIFT_FIXTURE,
  SERVICE_RUNNING_FIXTURE,
  SERVICE_UNREAD_FIXTURE,
} from '@entities/Daemon/__tests__/Daemon.fixture';
import { createUpdateHandlers } from '@entities/Update/__tests__/Update.handlers';

import { AppSidebar } from '../ui/AppSidebar';
import { navigation } from './AppSidebar.fixture';

describe('AppSidebar', () => {
  beforeEach(() => {
    server.use(...createAuthHandlers(), ...createUpdateHandlers());
  });

  afterEach(() => {
    window.localStorage.clear();
  });

  it('puts Overview first in the main sections and Help outside them', async () => {
    server.use(
      http.get(DAEMON_ENDPOINT.status(), () => HttpResponse.json(DAEMON_STATUS_FIXTURE)),
      http.get(DAEMON_ENDPOINT.service(), () => HttpResponse.json(SERVICE_RUNNING_FIXTURE))
    );
    renderWithRouter(() => <AppSidebar navigation={navigation} />, { path: '/overview' });

    const nav = await screen.findByRole('navigation', { name: 'Разделы панели' });
    expect(within(nav).getAllByRole('link')[0]).toHaveAccessibleName('Обзор');
    expect(within(nav).queryByRole('link', { name: 'Справка' })).not.toBeInTheDocument();
    const help = screen.getByRole('link', { name: 'Справка' });
    expect(help).toHaveAttribute('href', '/how-it-works');
    expect(help).not.toHaveAttribute('aria-current');
  });

  // Regression: react-query keeps the last successful service value, and without
  // the daemon availability check the dot would stay green on top of the
  // "metabox is not responding" banner.
  it('the daemon does not respond: the service dot shows "unknown", not the last successful value', async () => {
    server.use(
      http.get(DAEMON_ENDPOINT.status(), () => new HttpResponse(null, { status: 503 })),
      http.get(DAEMON_ENDPOINT.service(), () => HttpResponse.json(SERVICE_RUNNING_FIXTURE))
    );

    renderWithRouter(() => <AppSidebar navigation={navigation} />);

    expect(await screen.findByText('состояние ядра неизвестно')).toBeInTheDocument();
    expect(screen.queryByText('ядро работает')).not.toBeInTheDocument();
  });

  // Details of the mismatch are in the configuration section, and the fact itself is visible from any screen.
  it('a sing-box mismatch with the form schema is marked in the footer', async () => {
    server.use(
      http.get(DAEMON_ENDPOINT.status(), () => HttpResponse.json(DAEMON_STATUS_FIXTURE)),
      http.get(DAEMON_ENDPOINT.service(), () => HttpResponse.json(SERVICE_DRIFT_FIXTURE))
    );

    renderWithRouter(() => <AppSidebar navigation={navigation} />);

    expect(await screen.findByText('ядро старше форм')).toBeInTheDocument();
  });

  it('the daemon responds: the service dot shows the service state', async () => {
    server.use(
      http.get(DAEMON_ENDPOINT.status(), () => HttpResponse.json(DAEMON_STATUS_FIXTURE)),
      http.get(DAEMON_ENDPOINT.service(), () => HttpResponse.json(SERVICE_RUNNING_FIXTURE))
    );

    renderWithRouter(() => <AppSidebar navigation={navigation} />);

    expect(await screen.findByText('ядро работает')).toBeInTheDocument();
  });

  // A daemon that did not read procd serves `stopped` with a reason code: that is not a stop.
  it('an unread service state shows "unknown", not "stopped"', async () => {
    server.use(
      http.get(DAEMON_ENDPOINT.status(), () => HttpResponse.json(DAEMON_STATUS_FIXTURE)),
      http.get(DAEMON_ENDPOINT.service(), () => HttpResponse.json(SERVICE_UNREAD_FIXTURE))
    );

    renderWithRouter(() => <AppSidebar navigation={navigation} />);

    expect(await screen.findByText('состояние ядра неизвестно')).toBeInTheDocument();
    expect(screen.queryByText('ядро остановлено')).not.toBeInTheDocument();
  });

  // The Clash API mode is switched on "Overview", the shell does not show it.
  it('there is no Clash API mode in the footer', async () => {
    server.use(
      http.get(DAEMON_ENDPOINT.status(), () => HttpResponse.json(DAEMON_STATUS_FIXTURE)),
      http.get(DAEMON_ENDPOINT.service(), () => HttpResponse.json(SERVICE_RUNNING_FIXTURE))
    );

    renderWithRouter(() => <AppSidebar navigation={navigation} />);

    expect(await screen.findByText('ядро работает')).toBeInTheDocument();
    expect(screen.queryByRole('combobox')).not.toBeInTheDocument();
  });

  // Rare settings live on their screen, the footer keeps theme, language, logout and the service.
  it('leads to the settings screen instead of keeping password and MCP buttons in the footer', async () => {
    server.use(
      http.get(DAEMON_ENDPOINT.status(), () => HttpResponse.json(DAEMON_STATUS_FIXTURE)),
      http.get(DAEMON_ENDPOINT.service(), () => HttpResponse.json(SERVICE_RUNNING_FIXTURE))
    );

    renderWithRouter(() => <AppSidebar navigation={navigation} />);

    expect(await screen.findByRole('link', { name: 'Настройки' })).toHaveAttribute('href', '/settings');
    expect(screen.queryByRole('button', { name: /пароль/i })).not.toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Доступ MCP' })).not.toBeInTheDocument();
  });

  it.each([
    { language: 'en', coreLabel: 'core', statusLabel: 'core is running', collapseLabel: 'Collapse the sidebar' },
    { language: 'ru', coreLabel: 'ядро', statusLabel: 'ядро работает', collapseLabel: 'Свернуть панель' },
  ])(
    'shows the full core version in the expanded footer and in the collapsed indicator ($language)',
    async ({ language, coreLabel, statusLabel, collapseLabel }) => {
      server.use(
        http.get(DAEMON_ENDPOINT.status(), () => HttpResponse.json(DAEMON_STATUS_FIXTURE)),
        http.get(DAEMON_ENDPOINT.service(), () => HttpResponse.json(SERVICE_RUNNING_FIXTURE))
      );
      const previousLanguage = i18next.language;
      await i18next.changeLanguage(language);
      const user = userEvent.setup();

      try {
        renderWithRouter(() => <AppSidebar navigation={navigation} />);

        const version = SERVICE_RUNNING_FIXTURE.binary;
        expect(await screen.findByText(coreLabel)).toBeInTheDocument();
        expect(screen.getByText(version)).toBeInTheDocument();

        await user.click(screen.getByRole('button', { name: collapseLabel }));

        const expected = `${statusLabel} · ${coreLabel} ${version}`;
        expect(screen.getByRole('button', { name: expected })).toBeInTheDocument();
        expect(screen.getByTitle(expected)).toBeInTheDocument();
      } finally {
        await i18next.changeLanguage(previousLanguage);
      }
    }
  );
});
