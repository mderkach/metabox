import { renderWithRouter } from '@test/renderWithRouter';
import { server } from '@test/server';
import { screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import i18next from 'i18next';
import { http, HttpResponse } from 'msw';
import { beforeEach, describe, expect, it } from 'vitest';

import { createAuthHandlers } from '@entities/Auth/__tests__/Auth.handlers';
import { DAEMON_ENDPOINT } from '@entities/Daemon';
import {
  DAEMON_STATUS_FIXTURE,
  SERVICE_DRIFT_FIXTURE,
  SERVICE_RUNNING_FIXTURE,
} from '@entities/Daemon/__tests__/Daemon.fixture';
import { UPDATE_ENDPOINT } from '@entities/Update';
import { createUpdateHandlers } from '@entities/Update/__tests__/Update.handlers';
import { SCHEMA_FORK_VERSION } from '@shared/api/generated';

import { AppSidebarBottomNav } from '../ui/AppSidebarBottomNav';
import { navigation } from './AppSidebar.fixture';

const MATCHING_SERVICE_FIXTURE = {
  ...SERVICE_RUNNING_FIXTURE,
  binary: SCHEMA_FORK_VERSION.replace(/^v/, ''),
};

describe('AppSidebarBottomNav', () => {
  beforeEach(() => {
    server.use(
      ...createAuthHandlers(),
      ...createUpdateHandlers(),
      http.get(DAEMON_ENDPOINT.status(), () => HttpResponse.json(DAEMON_STATUS_FIXTURE)),
      http.get(DAEMON_ENDPOINT.service(), () => HttpResponse.json(MATCHING_SERVICE_FIXTURE))
    );
  });

  it('leads to menu sections with labeled links, service ones in the "More" sheet', async () => {
    renderWithRouter(() => <AppSidebarBottomNav navigation={navigation} />);

    const nav = await screen.findByRole('navigation', { name: 'Разделы панели' });
    const links = within(nav).getAllByRole('link');

    expect(links.map((link) => link.getAttribute('href'))).toEqual(
      navigation.items.filter((item) => item.more !== true).map((item) => item.to)
    );
    expect(within(nav).getByRole('link', { name: 'Обзор' })).toBeInTheDocument();
    expect(within(nav).getByRole('link', { name: 'Маршруты' })).toHaveAttribute('href', '/config/simple');
    expect(within(nav).getByRole('link', { name: 'Соединения' })).toHaveAttribute('href', '/connections');
    expect(within(nav).getByRole('link', { name: 'Устройства' })).toHaveAttribute('href', '/devices');
  });

  it('puts How metabox works first in More and keeps five bottom links', async () => {
    const user = userEvent.setup();
    renderWithRouter(() => <AppSidebarBottomNav navigation={navigation} />);

    const nav = await screen.findByRole('navigation', { name: 'Разделы панели' });
    expect(within(nav).getAllByRole('link')).toHaveLength(5);
    await user.click(within(nav).getByRole('button', { name: 'Ещё' }));

    const sections = screen.getByRole('navigation', { name: 'Разделы' });
    expect(within(sections).getAllByRole('link')[0]).toHaveAccessibleName('Как работает metabox');
  });

  it('marks a stopped sing-box on the "More" item, not only inside its sheet', async () => {
    server.use(
      http.get(DAEMON_ENDPOINT.service(), () => HttpResponse.json({ ...MATCHING_SERVICE_FIXTURE, status: 'stopped' }))
    );
    renderWithRouter(() => <AppSidebarBottomNav navigation={navigation} />);

    const nav = await screen.findByRole('navigation', { name: 'Разделы панели' });

    expect(await within(nav).findByRole('button', { name: 'Ещё, ядро остановлено' })).toBeInTheDocument();
  });

  it('leaves the "More" item unmarked while sing-box runs', async () => {
    renderWithRouter(() => <AppSidebarBottomNav navigation={navigation} />);

    const nav = await screen.findByRole('navigation', { name: 'Разделы панели' });

    await waitFor(() => {
      expect(within(nav).getByRole('button', { name: 'Ещё' })).toBeInTheDocument();
    });
  });

  it.each([
    { language: 'en', navName: 'Panel sections', buttonName: 'More, core is older than the forms' },
    { language: 'ru', navName: 'Разделы панели', buttonName: 'Ещё, ядро старше форм' },
  ])(
    'marks the "More" button with an amber dot and accessible name when the core is older than the forms ($language)',
    async ({ language, navName, buttonName }) => {
      server.use(http.get(DAEMON_ENDPOINT.service(), () => HttpResponse.json(SERVICE_DRIFT_FIXTURE)));
      const previousLanguage = i18next.language;
      await i18next.changeLanguage(language);

      try {
        renderWithRouter(() => <AppSidebarBottomNav navigation={navigation} />);

        const nav = await screen.findByRole('navigation', { name: navName });
        const more = await within(nav).findByRole('button', { name: buttonName });
        // oxlint-disable-next-line testing-library/no-node-access -- the amber status dot is decorative and has no role
        expect(more.querySelector('.bg-signal-warn')).not.toBeNull();
      } finally {
        await i18next.changeLanguage(previousLanguage);
      }
    }
  );

  it('marks one section as current, even when the address is nested in it', async () => {
    renderWithRouter(() => <AppSidebarBottomNav navigation={navigation} />, { path: '/config/rule-set' });

    const nav = await screen.findByRole('navigation', { name: 'Разделы панели' });
    const current = within(nav).getAllByRole('link', { current: 'page' });

    expect(current).toHaveLength(1);
    expect(current[0]).toHaveAttribute('href', '/config/simple');
  });

  // The sixth and seventh columns do not fit at phone width: logs and
  // diagnostics open from "More", and the "More" item is marked while one of them is open.
  it('"More" leads to logs and diagnostics and closes on navigation', async () => {
    const user = userEvent.setup();

    renderWithRouter(() => <AppSidebarBottomNav navigation={navigation} />, { path: '/logs' });

    await user.click(await screen.findByRole('button', { name: 'Ещё' }));

    const sheet = await screen.findByRole('dialog', { name: 'Состояние и настройки' });
    const sections = within(sheet).getByRole('navigation', { name: 'Разделы' });

    expect(within(sections).getByRole('link', { name: 'Логи' })).toHaveAttribute('aria-current', 'page');

    await user.click(within(sections).getByRole('link', { name: 'Диагностика' }));

    await waitFor(() => {
      expect(screen.queryByRole('dialog', { name: 'Состояние и настройки' })).not.toBeInTheDocument();
    });
  });

  // A phone has no sidebar, and its footer must not vanish along with it.
  it('"More" opens a sheet with the service state, theme and language', async () => {
    const user = userEvent.setup();

    renderWithRouter(() => <AppSidebarBottomNav navigation={navigation} />);

    await user.click(await screen.findByRole('button', { name: 'Ещё' }));

    const sheet = await screen.findByRole('dialog', { name: 'Состояние и настройки' });

    expect(await within(sheet).findByText('ядро работает')).toBeInTheDocument();
    expect(within(sheet).queryByRole('combobox')).not.toBeInTheDocument();
    expect(within(sheet).getByRole('group', { name: 'Оформление' })).toBeInTheDocument();
    expect(within(sheet).getByRole('group', { name: 'Язык интерфейса' })).toBeInTheDocument();

    await user.click(within(sheet).getByRole('button', { name: 'Закрыть' }));

    await waitFor(() => {
      expect(screen.queryByRole('dialog', { name: 'Состояние и настройки' })).not.toBeInTheDocument();
    });
  });

  it('marks the "More" button with a primary dot when a panel update is available', async () => {
    server.use(
      http.get(UPDATE_ENDPOINT.updates(), () =>
        HttpResponse.json({
          enabled: false,
          route: { mode: 'direct' },
          channel: 'testing',
          feed_configured: true,
          package_manager_available: true,
          installed_metabox: '0.1.0',
          installed_core: '1.14.0-alpha.14-extended-2.10.2',
          checked_at: 1_760_000_000,
          metabox: { latest: '0.2.0-rc.1', source: 'feed' },
        })
      )
    );

    renderWithRouter(() => <AppSidebarBottomNav navigation={navigation} />);

    const nav = await screen.findByRole('navigation', { name: 'Разделы панели' });
    const more = await within(nav).findByRole('button', { name: 'Ещё, доступно обновление' });
    // oxlint-disable-next-line testing-library/no-node-access -- the update dot is decorative and has no role
    expect(more.querySelector('.bg-primary')).not.toBeNull();
  });
});
