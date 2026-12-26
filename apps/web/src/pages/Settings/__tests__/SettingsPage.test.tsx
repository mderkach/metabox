import { renderWithRouter } from '@test/renderWithRouter';
import { server } from '@test/server';
import { screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { http, HttpResponse } from 'msw';
import { afterEach, describe, expect, it, vi } from 'vitest';

import { ACCESS_ENDPOINT } from '@entities/Access';
import { createAccessHandlers } from '@entities/Access/__tests__/Access.handlers';
import { createAuthHandlers, OTHER_SESSIONS_FIXTURE } from '@entities/Auth/__tests__/Auth.handlers';
import { CONFIG_ENDPOINT, ConfigDocumentStore } from '@entities/Config';
import { DAEMON_ENDPOINT, useDaemonReachable } from '@entities/Daemon';
import { DAEMON_STATUS_FIXTURE, SERVICE_RUNNING_FIXTURE } from '@entities/Daemon/__tests__/Daemon.fixture';
import { DATAPLANE_ENDPOINT } from '@entities/Dataplane';
import { DATAPLANE_FIXTURE } from '@entities/Dataplane/__tests__/Dataplane.fixture';
import { createDataplaneMock } from '@entities/Dataplane/__tests__/Dataplane.handlers';
import { createMcpHandlers } from '@entities/Mcp/__tests__/Mcp.handlers';
import { UPDATE_ENDPOINT } from '@entities/Update';
import { SETTINGS_CORE } from '@features/Dataplane/DataplaneSettings/__tests__/DataplaneSettings.fixture';
import { DeviceRouteBar, useDeviceRouteTransaction } from '@features/Device/DeviceRoute';
import { DataplaneChangeSchema, type DataplaneWire } from '@shared/api/daemon.generated';

import { SettingsPage } from '../ui/SettingsPage';

const PRESERVED_MODEL: DataplaneWire['model'] = {
  ...DATAPLANE_FIXTURE.model,
  source_ip_exclude: ['192.168.1.42'],
  source_mac_exclude: ['AA:BB:CC:00:01:99'],
  wan_direct_cidr: ['198.51.100.0/24'],
  ipv6: true,
  lan_interface: ['br-lan', 'br-retired'],
};

const POLL_STEP_MS = 5000;
const CONFIRM_WINDOW_MS = 60_000;
const waitReal = globalThis.setTimeout;

async function advanceClock(ms: number) {
  for (let elapsed = 0; elapsed < ms; elapsed += POLL_STEP_MS) {
    await vi.advanceTimersByTimeAsync(POLL_STEP_MS);
    await new Promise<void>((resolve) => {
      waitReal(resolve, 0);
    });
  }
}

function SettingsWithDeviceRouteBar() {
  const tx = useDeviceRouteTransaction();
  const reachable = useDaemonReachable();

  return (
    <>
      {!reachable && <div role='alert'>Демон metaboxd недоступен</div>}
      <DeviceRouteBar transaction={tx.transaction} isConfirming={tx.isConfirming} onConfirm={tx.confirm} />
      <SettingsPage
        devicesTo='/devices'
        simpleTo='/config/simple'
        inboundsTo={{ to: '/config/$section', params: { section: 'inbounds' } }}
        routeTo={{ to: '/config/$section', params: { section: 'route' } }}
      />
    </>
  );
}

function serveSettingsScreen(initialModel: DataplaneWire['model'] = PRESERVED_MODEL) {
  const dataplane = createDataplaneMock({ ...DATAPLANE_FIXTURE, model: initialModel });
  server.use(
    ...createAccessHandlers(),
    ...createAuthHandlers(),
    ...createMcpHandlers(),
    ...dataplane.handlers,
    http.get(DAEMON_ENDPOINT.status(), () => HttpResponse.json({ ...DAEMON_STATUS_FIXTURE, ...dataplane.status() })),
    http.get(DAEMON_ENDPOINT.service(), () => HttpResponse.json(SERVICE_RUNNING_FIXTURE)),
    http.get(CONFIG_ENDPOINT.config(), () => HttpResponse.text(SETTINGS_CORE, { headers: { ETag: 'saved-core' } })),
    http.get(UPDATE_ENDPOINT.updates(), () =>
      HttpResponse.json({
        enabled: false,
        route: { mode: 'direct' },
        channel: 'testing',
        feed_configured: true,
        package_manager_available: true,
        installed_metabox: DAEMON_STATUS_FIXTURE.version,
        installed_core: DAEMON_STATUS_FIXTURE.core.version,
        pinned_core: DAEMON_STATUS_FIXTURE.core.version,
      })
    )
  );
  return dataplane;
}

describe('settings screen', () => {
  afterEach(() => {
    vi.useRealTimers();
    vi.restoreAllMocks();
    ConfigDocumentStore.getState().reset();
  });

  // Each section is complete on its own, without a dialog or a wizard.
  it('shows access, agents and system as sections of one screen', async () => {
    serveSettingsScreen(DATAPLANE_FIXTURE.model);

    renderWithRouter(SettingsWithDeviceRouteBar);

    expect(await screen.findByRole('heading', { level: 2, name: 'Доступ' })).toBeInTheDocument();
    expect(screen.getByRole('heading', { level: 2, name: 'Агенты' })).toBeInTheDocument();
    expect(screen.getByRole('heading', { level: 2, name: 'Система' })).toBeInTheDocument();
    expect(await screen.findByLabelText('Новый пароль')).toBeInTheDocument();
    expect(await screen.findByRole('heading', { level: 3, name: 'Адреса и HTTPS' })).toBeInTheDocument();
    expect(await screen.findByRole('button', { name: 'Включить' })).toBeInTheDocument();
    expect(await screen.findByText('работает')).toBeInTheDocument();
  });

  it('hides the listeners card on 404 not_found without breaking Settings → Access', async () => {
    serveSettingsScreen(DATAPLANE_FIXTURE.model);
    server.use(
      http.get(ACCESS_ENDPOINT.state(), () =>
        HttpResponse.json({ code: 'not_found', message: 'not found' }, { status: 404 })
      )
    );

    renderWithRouter(SettingsWithDeviceRouteBar);

    expect(await screen.findByLabelText('Новый пароль')).toBeInTheDocument();
    expect(screen.getByRole('heading', { level: 2, name: 'Доступ' })).toBeInTheDocument();
    expect(screen.queryByRole('heading', { level: 3, name: 'Адреса и HTTPS' })).not.toBeInTheDocument();
  });

  it('reviews the exact VLAN and DNS candidate, confirms it through the shared bar, and preserves fields owned elsewhere', async () => {
    vi.spyOn(window, 'scrollTo').mockImplementation(() => undefined);
    serveSettingsScreen(PRESERVED_MODEL);
    const previews: { base: string | null; model: unknown }[] = [];
    const writes: { base: string | null; model: unknown }[] = [];
    const pendingReads: Promise<void>[] = [];
    const recordRequest = ({ request }: { request: Request }) => {
      const { pathname } = new URL(request.url);
      if (request.method === 'POST' && pathname === DATAPLANE_ENDPOINT.preview()) {
        const cloned = request.clone();
        pendingReads.push(
          cloned.json().then((json) => {
            const body = DataplaneChangeSchema.parse(json);
            previews.push({ base: request.headers.get('If-Match'), model: body.model });
          })
        );
      }
      if (request.method === 'PUT' && pathname === DATAPLANE_ENDPOINT.dataplane()) {
        const cloned = request.clone();
        pendingReads.push(
          cloned.json().then((json) => {
            const body = DataplaneChangeSchema.parse(json);
            writes.push({ base: request.headers.get('If-Match'), model: body.model });
          })
        );
      }
    };
    server.events.on('request:start', recordRequest);

    try {
      const user = userEvent.setup();
      renderWithRouter(SettingsWithDeviceRouteBar);

      const region = within(await screen.findByRole('region', { name: 'Перехват трафика' }));
      const edit = await region.findByRole('button', { name: 'Изменить настройки' });
      await waitFor(() => {
        expect(edit).toBeEnabled();
      });
      edit.focus();
      await user.keyboard('{Enter}');

      expect(region.getByRole('switch', { name: 'Автоматический перехват' })).toHaveFocus();
      expect(region.getByRole('checkbox', { name: 'lan · br-lan' })).toBeChecked();
      expect(region.getByRole('checkbox', { name: 'br-retired' })).toBeChecked();
      expect(region.getByRole('checkbox', { name: 'offline · br-offline' })).toHaveAttribute('aria-disabled', 'true');
      expect(region.getByRole('checkbox', { name: 'unclassified · eth2.30' })).toHaveAttribute('aria-disabled', 'true');
      expect(region.queryByRole('checkbox', { name: /wan · eth1/ })).not.toBeInTheDocument();
      expect(region.queryByRole('checkbox', { name: /loopback · lo/ })).not.toBeInTheDocument();

      const guest = region.getByRole('checkbox', { name: 'guest · br-guest.20' });
      const dns = region.getByRole('switch', { name: 'Перенаправлять DNS на роутер' });
      await user.click(guest);
      await user.click(dns);

      const review = region.getByRole('button', { name: 'Проверить изменения' });
      review.focus();
      await user.keyboard('{Enter}');

      const preview = await screen.findByRole('dialog', { name: 'Проверка настроек перехвата' });
      expect(within(preview).getByRole('heading', { name: 'Проверка настроек перехвата' })).toHaveFocus();
      expect(preview).toHaveTextContent('br-retired');
      expect(preview).toHaveTextContent('Изменение локальных сетей может отключить это устройство.');
      expect(preview).toHaveTextContent('br-guest.20');
      await waitFor(() => {
        expect(within(preview).getByRole('button', { name: 'Применить временно' })).toBeEnabled();
      });
      expect(writes).toHaveLength(0);

      await user.keyboard('{Escape}');
      await waitFor(() => {
        expect(screen.queryByRole('dialog', { name: 'Проверка настроек перехвата' })).not.toBeInTheDocument();
      });
      expect(review).toHaveFocus();
      expect(guest).toBeChecked();
      expect(dns).not.toBeChecked();

      await user.click(review);
      const secondPreview = await screen.findByRole('dialog', { name: 'Проверка настроек перехвата' });
      const start = within(secondPreview).getByRole('button', { name: 'Применить временно' });
      await waitFor(() => {
        expect(start).toBeEnabled();
      });
      const expectedCandidate = {
        base: '"dataplane-1"',
        model: {
          ...PRESERVED_MODEL,
          dns_hijack: false,
          lan_interface: ['br-lan', 'br-retired', 'br-guest.20'],
        },
      };
      await Promise.all(pendingReads);
      expect(previews.at(-1)).toEqual(expectedCandidate);

      await user.click(start);
      const progress = await screen.findByRole('region', { name: 'Смена перехвата' });
      await waitFor(() => {
        expect(progress).toHaveFocus();
      });
      await Promise.all(pendingReads);
      expect(writes).toEqual([expectedCandidate]);

      await user.tab();
      const keep = within(progress).getByRole('button', { name: 'Связь есть, оставить' });
      expect(keep).toHaveFocus();
      await user.keyboard('{Enter}');

      await waitFor(() => {
        expect(screen.queryByRole('button', { name: 'Связь есть, оставить' })).not.toBeInTheDocument();
      });

      await user.click(region.getByRole('button', { name: 'Изменить настройки' }));
      expect(region.getByRole('checkbox', { name: 'guest · br-guest.20' })).toBeChecked();
      expect(region.getByRole('switch', { name: 'Перенаправлять DNS на роутер' })).not.toBeChecked();
    } finally {
      server.events.removeListener('request:start', recordRequest);
    }
  });

  it('restores saved settings when the daemon confirmation deadline expires', async () => {
    vi.useFakeTimers({ shouldAdvanceTime: true });
    vi.spyOn(window, 'scrollTo').mockImplementation(() => undefined);
    serveSettingsScreen(PRESERVED_MODEL);

    const user = userEvent.setup({ advanceTimers: vi.advanceTimersByTime });
    renderWithRouter(SettingsWithDeviceRouteBar);

    const region = within(await screen.findByRole('region', { name: 'Перехват трафика' }));
    const edit = await region.findByRole('button', { name: 'Изменить настройки' });
    await waitFor(() => {
      expect(edit).toBeEnabled();
    });
    await user.click(edit);
    await user.click(region.getByRole('switch', { name: 'Перенаправлять DNS на роутер' }));
    await user.click(region.getByRole('button', { name: 'Проверить изменения' }));

    const preview = await screen.findByRole('dialog', { name: 'Проверка настроек перехвата' });
    const start = within(preview).getByRole('button', { name: 'Применить временно' });
    await waitFor(() => {
      expect(start).toBeEnabled();
    });
    expect(preview).not.toHaveTextContent('Изменение локальных сетей может отключить это устройство.');
    await user.click(start);

    expect(await screen.findByRole('button', { name: 'Связь есть, оставить' })).toBeInTheDocument();
    await advanceClock(CONFIRM_WINDOW_MS + 1000);

    const progress = await screen.findByRole('region', { name: 'Смена перехвата' });
    expect(
      await within(progress).findByText('Подтверждения не было — прежняя настройка возвращена')
    ).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Связь есть, оставить' })).not.toBeInTheDocument();

    await user.click(region.getByRole('button', { name: 'Изменить настройки' }));
    expect(region.getByRole('switch', { name: 'Перенаправлять DNS на роутер' })).toBeChecked();
    expect(region.getByRole('checkbox', { name: 'guest · br-guest.20' })).not.toBeChecked();
  });

  it('reports a failed rollback without claiming the previous settings were restored', async () => {
    vi.spyOn(window, 'scrollTo').mockImplementation(() => undefined);
    serveSettingsScreen(PRESERVED_MODEL);
    server.use(
      http.get(DATAPLANE_ENDPOINT.applyState(':id'), ({ params }) =>
        HttpResponse.json({
          id: String(params.id),
          phase: 'failed',
          window: 0,
          reason_code: 'rollback_failed',
          reason: 'Mock service did not start after rollback',
        })
      )
    );

    const user = userEvent.setup();
    renderWithRouter(SettingsWithDeviceRouteBar);

    const region = within(await screen.findByRole('region', { name: 'Перехват трафика' }));
    const edit = await region.findByRole('button', { name: 'Изменить настройки' });
    await waitFor(() => {
      expect(edit).toBeEnabled();
    });
    await user.click(edit);
    await user.click(region.getByRole('switch', { name: 'Перенаправлять DNS на роутер' }));
    await user.click(region.getByRole('button', { name: 'Проверить изменения' }));

    const preview = await screen.findByRole('dialog', { name: 'Проверка настроек перехвата' });
    const start = within(preview).getByRole('button', { name: 'Применить временно' });
    await waitFor(() => {
      expect(start).toBeEnabled();
    });
    await user.click(start);

    const progress = await screen.findByRole('region', { name: 'Смена перехвата' });
    expect(
      await within(progress).findByText(
        /откат не удался\. Прежние настройки перехвата не восстановлены или ядро с ними не запустилось/
      )
    ).toBeInTheDocument();
    expect(
      within(progress).queryByText('Подтверждения не было — прежняя настройка возвращена')
    ).not.toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Связь есть, оставить' })).not.toBeInTheDocument();

    await user.click(region.getByRole('button', { name: 'Изменить настройки' }));
    expect(region.getByRole('switch', { name: 'Перенаправлять DNS на роутер' })).not.toBeChecked();
  });

  it('does not claim rollback from the browser countdown when contact with the daemon is lost', async () => {
    vi.useFakeTimers({ shouldAdvanceTime: true });
    vi.spyOn(window, 'scrollTo').mockImplementation(() => undefined);
    const dataplane = serveSettingsScreen(PRESERVED_MODEL);
    const unavailable = () => new HttpResponse('Mock gateway unavailable', { status: 503 });
    server.use(
      http.get(DATAPLANE_ENDPOINT.applyState(':id'), unavailable),
      http.get(DAEMON_ENDPOINT.status(), () => {
        const status = dataplane.status();
        return 'dataplane_transaction' in status ? unavailable() : HttpResponse.json(DAEMON_STATUS_FIXTURE);
      })
    );

    const user = userEvent.setup({ advanceTimers: vi.advanceTimersByTime });
    renderWithRouter(SettingsWithDeviceRouteBar);

    const region = within(await screen.findByRole('region', { name: 'Перехват трафика' }));
    const edit = await region.findByRole('button', { name: 'Изменить настройки' });
    await waitFor(() => {
      expect(edit).toBeEnabled();
    });
    await user.click(edit);
    await user.click(region.getByRole('switch', { name: 'Перенаправлять DNS на роутер' }));
    await user.click(region.getByRole('button', { name: 'Проверить изменения' }));

    const preview = await screen.findByRole('dialog', { name: 'Проверка настроек перехвата' });
    const start = within(preview).getByRole('button', { name: 'Применить временно' });
    await waitFor(() => {
      expect(start).toBeEnabled();
    });
    await user.click(start);

    // Wait for status to record the active transaction before contact drops on subsequent polls.
    let statusReturnedTxOnce = false;
    server.use(
      http.get(DAEMON_ENDPOINT.status(), () => {
        const status = dataplane.status();
        if ('dataplane_transaction' in status && !statusReturnedTxOnce) {
          statusReturnedTxOnce = true;
          return HttpResponse.json({ ...DAEMON_STATUS_FIXTURE, ...status });
        }
        return 'dataplane_transaction' in status ? unavailable() : HttpResponse.json(DAEMON_STATUS_FIXTURE);
      })
    );

    expect(await screen.findByRole('button', { name: 'Связь есть, оставить' })).toBeInTheDocument();
    await advanceClock(CONFIRM_WINDOW_MS + 1000);

    expect(await screen.findByRole('alert')).toHaveTextContent('Демон metaboxd недоступен');
    expect(screen.queryByText('Подтверждения не было — прежняя настройка возвращена')).not.toBeInTheDocument();
    expect(screen.getByRole('region', { name: 'Смена перехвата' })).toBeInTheDocument();
  });

  it('setting a first password lists active sessions and ends another session with focus on the list', async () => {
    const user = userEvent.setup();
    serveSettingsScreen(DATAPLANE_FIXTURE.model);
    server.use(...createAuthHandlers({ others: OTHER_SESSIONS_FIXTURE }));

    renderWithRouter(SettingsWithDeviceRouteBar);

    const newPassword = await screen.findByLabelText('Новый пароль');
    await user.type(newPassword, 'correct horse');
    await user.type(screen.getByLabelText('Новый пароль ещё раз'), 'correct horse');
    await user.click(screen.getByRole('button', { name: 'Сохранить' }));

    const sessions = await screen.findByRole('list', { name: 'Сессии' });
    expect(within(sessions).getByText('Этот браузер')).toBeInTheDocument();
    expect(within(sessions).getByText('192.168.1.23')).toBeInTheDocument();

    await user.click(within(sessions).getByRole('button', { name: 'Завершить сессию с 192.168.1.23' }));

    await waitFor(() => {
      expect(within(sessions).queryByText('192.168.1.23')).not.toBeInTheDocument();
      expect(sessions).toHaveFocus();
    });
  });
});
