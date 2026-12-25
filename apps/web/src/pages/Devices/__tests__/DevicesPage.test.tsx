import { linkOptions } from '@tanstack/react-router';
import { renderWithRouter } from '@test/renderWithRouter';
import { server } from '@test/server';
import { act, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { http, HttpResponse } from 'msw';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { ConfigDocumentStore } from '@entities/Config';
import { CONFIG_ENDPOINT } from '@entities/Config';
import { ConnectionStore } from '@entities/Connection';
import { CONNECTIONS_FIXTURE } from '@entities/Connection/__tests__/Connection.fixture';
import { DAEMON_ENDPOINT, SERVICE_STATUS } from '@entities/Daemon';
import { DAEMON_STATUS_FIXTURE } from '@entities/Daemon/__tests__/Daemon.fixture';
import { createStatefulDaemonHandlers } from '@entities/Daemon/__tests__/Daemon.handlers';
import { DATAPLANE_ENDPOINT, getDataplaneOptions } from '@entities/Dataplane';
import { DATAPLANE_FIXTURE } from '@entities/Dataplane/__tests__/Dataplane.fixture';
import { createDataplaneMock } from '@entities/Dataplane/__tests__/Dataplane.handlers';
import { DEVICE_ENDPOINT, getDevicesOptions } from '@entities/Device';
import { DEVICES_FIXTURE } from '@entities/Device/__tests__/Device.fixture';
import { createDeviceHandlers } from '@entities/Device/__tests__/Device.handlers';
import { createStatefulProxyHandlers } from '@entities/Proxy/__tests__/Proxy.handlers';
import { DeviceRouteBar, useDeviceRouteTransaction } from '@features/Device/DeviceRoute';
import { MS_IN_SECOND, SECONDS_IN_HOUR, SECONDS_IN_MINUTE } from '@shared/lib/time';

import { DevicesPage } from '../ui/DevicesPage';

function serveDataplane(initial = DATAPLANE_FIXTURE) {
  const mock = createDataplaneMock(initial);

  server.use(...createStatefulDaemonHandlers(mock.status), ...mock.handlers);
}

/** Base UI draws the toggle as a `span`: unavailability is visible by `aria-disabled`, not by `disabled`. */
function isLocked(toggle: HTMLElement): boolean {
  return toggle.getAttribute('aria-disabled') === 'true';
}

async function readySwitch(device: string): Promise<HTMLElement> {
  const toggle = await screen.findByRole('switch', { name: `Перехват трафика: ${device}` });

  await waitFor(() => {
    expect(isLocked(toggle)).toBe(false);
  });

  return toggle;
}

async function readySwitchChecked(device: string): Promise<HTMLElement> {
  const toggle = await screen.findByRole('switch', { name: `Перехват трафика: ${device}` });

  await waitFor(() => {
    expect(toggle).toBeChecked();
  });

  return toggle;
}

/** The confirmation bar lives in the shell: the screen is rendered next to it, as the shell does. */
function DevicesWithRouteBar({
  focusedAddress,
  openDetails,
}: {
  focusedAddress?: string | undefined;
  openDetails?: boolean;
}) {
  const route = useDeviceRouteTransaction();

  return (
    <>
      <DevicesPage
        connectionLink={(source) => linkOptions({ to: '/connections', search: { source } })}
        addRuleLink={(device) => linkOptions({ to: '/config/simple', search: { device, from: 'devices' } })}
        focusedAddress={focusedAddress}
        openDetails={openDetails}
      />
      <DeviceRouteBar transaction={route.transaction} isConfirming={route.isConfirming} onConfirm={route.confirm} />
    </>
  );
}

function renderScreen(focusedAddress?: string, openDetails = false) {
  return renderWithRouter(() => <DevicesWithRouteBar focusedAddress={focusedAddress} openDetails={openDetails} />, {
    path: '/devices',
  });
}

async function readyApply(dialog: HTMLElement) {
  const button = within(dialog).getByRole('button', { name: /^Применить$/ });
  await waitFor(() => {
    expect(button).toBeEnabled();
  });
  return button;
}

function rowOf(label: string): HTMLElement {
  const row = screen.getAllByRole('row').find((item) => within(item).queryByText(label) !== null);

  if (row === undefined) {
    throw new Error(`Строки «${label}» нет в таблице`);
  }

  return row;
}

/** End of the dynamic lease from the fixture, in milliseconds. */
const LEASE_END = DEVICES_FIXTURE.devices[0].lease_expires * MS_IN_SECOND;

describe('devices screen', () => {
  beforeEach(() => {
    serveDataplane();
  });

  afterEach(() => {
    vi.useRealTimers();
  });

  it('shows devices with label, address, MAC, lease and network', async () => {
    server.use(...createDeviceHandlers());

    renderScreen();

    await screen.findByText('Ноутбук');

    const laptop = rowOf('Ноутбук');

    expect(within(laptop).getByText('192.168.1.60')).toBeInTheDocument();
    expect(within(laptop).getByText('aa:bb:cc:00:00:70')).toBeInTheDocument();
    expect(within(laptop).getByText('постоянный')).toBeInTheDocument();
    expect(within(laptop).getByText('в сети')).toBeInTheDocument();
    expect(screen.queryByRole('columnheader', { name: 'Откуда имя' })).not.toBeInTheDocument();

    // Without a name the device is labeled by address, without an address it is named so in words.
    expect(within(rowOf('aa:bb:cc:00:00:40')).getAllByText('192.168.1.36')).toHaveLength(2);
    expect(within(rowOf('Принтер')).getByText('без адреса')).toBeInTheDocument();
    expect(screen.getByText('5 устройств')).toBeInTheDocument();
  });

  it('focuses the linked device row by address after the list loads', async () => {
    server.use(...createDeviceHandlers());

    renderScreen('192.168.1.60');

    const row = await screen.findByRole('row', { current: 'location' });
    expect(within(row).getByText('Ноутбук')).toBeInTheDocument();
    expect(row).toHaveFocus();
  });

  it('names the name source at the name itself, not in a separate column', async () => {
    server.use(...createDeviceHandlers());

    renderScreen();

    expect(await screen.findByRole('button', { name: 'Переименовать Ноутбук' })).toHaveAccessibleDescription(
      'имя задано в панели'
    );
    expect(screen.getByRole('button', { name: 'Переименовать tv-living' })).toHaveAccessibleDescription(
      'постоянное имя на роутере'
    );
    expect(screen.getByRole('button', { name: 'Переименовать iphone-guest' })).toHaveAccessibleDescription(
      'имя сообщило устройство'
    );
    expect(within(rowOf('iphone-guest')).getByText('iphone-guest')).toHaveAttribute('title', 'имя сообщило устройство');
    // Without a name there is nothing to explain: the row is labeled by address.
    expect(screen.getByRole('button', { name: 'Переименовать 192.168.1.36' })).not.toHaveAccessibleDescription();
  });

  it('for a dynamic lease shows the remaining term, for a static one and without a lease it does not', async () => {
    vi.useFakeTimers({ toFake: ['Date'] });
    vi.setSystemTime(LEASE_END - (3 * SECONDS_IN_HOUR + 10 * SECONDS_IN_MINUTE) * MS_IN_SECOND);
    server.use(...createDeviceHandlers());

    renderScreen();

    await screen.findByText('Ноутбук');

    const dynamic = rowOf('iphone-guest');

    expect(within(dynamic).getByText('временный')).toHaveAttribute(
      'title',
      'Адрес выдан роутером на время и после срока аренды может смениться'
    );
    expect(within(dynamic).getByText('3 ч')).toHaveAttribute('datetime', new Date(LEASE_END).toISOString());
    expect(within(rowOf('Ноутбук')).getByText('постоянный')).toHaveAttribute(
      'title',
      'Адрес закреплён за устройством в настройках DHCP роутера'
    );
    expect(within(rowOf('Ноутбук')).queryByText(/^ещё/)).not.toBeInTheDocument();
    expect(within(rowOf('Принтер')).getByText('временный')).toBeInTheDocument();
    expect(within(rowOf('Принтер')).queryByText(/^ещё/)).not.toBeInTheDocument();
  });

  it('links to the device connections filtered by its address', async () => {
    server.use(...createDeviceHandlers());

    renderScreen();

    const link = await screen.findByRole('link', { name: 'Соединения устройства Ноутбук' });

    expect(link).toHaveAttribute('href', '/connections?source=192.168.1.60');
    // There is no way to jump to the connections of a device without an address: the filter goes by IP.
    expect(within(rowOf('Принтер')).queryByRole('link')).not.toBeInTheDocument();
  });

  it('renames a device and takes the list from the response instead of rereading it', async () => {
    const reads = vi.fn<() => void>();
    const renamed = vi.fn<(mac: string, body: unknown) => void>();
    const user = userEvent.setup();

    // Spies stand first and answer nothing: the request goes on to the daemon mock.
    server.use(
      http.get(DEVICE_ENDPOINT.devices(), () => {
        reads();
      }),
      http.put(DEVICE_ENDPOINT.device('*'), async ({ request }) => {
        renamed(new URL(request.url).pathname, await request.clone().json());
      }),
      ...createDeviceHandlers()
    );

    renderScreen();

    await user.click(await screen.findByRole('button', { name: 'Переименовать iphone-guest' }));

    const field = screen.getByRole('textbox', { name: 'Своё имя для iphone-guest' });

    expect(field).toHaveFocus();
    expect(field).toHaveValue('iphone-guest');
    await user.clear(field);
    await user.type(field, 'Телефон гостя');
    await user.click(screen.getByRole('button', { name: 'Сохранить' }));

    expect(await screen.findByText('Телефон гостя')).toBeInTheDocument();
    expect(renamed).toHaveBeenCalledWith('/api/devices/aa%3Abb%3Acc%3A00%3A01%3A04', { name: 'Телефон гостя' });
    expect(screen.getByRole('button', { name: 'Переименовать Телефон гостя' })).toHaveAccessibleDescription(
      'имя задано в панели'
    );
    expect(reads).toHaveBeenCalledTimes(1);
    expect(screen.getByRole('status', { name: 'Результат действия' })).toHaveTextContent(
      'Устройство теперь подписано «Телефон гостя»'
    );
  });

  it('the lease name button clears its own name, and the label returns to the address', async () => {
    const renamed = vi.fn<(body: unknown) => void>();
    const user = userEvent.setup();

    server.use(
      http.put(DEVICE_ENDPOINT.device('*'), async ({ request }) => {
        renamed(await request.clone().json());
      }),
      ...createDeviceHandlers()
    );
    renderScreen();

    await user.click(await screen.findByRole('button', { name: 'Переименовать Ноутбук' }));
    expect(screen.getByRole('textbox', { name: 'Своё имя для Ноутбук' })).toHaveValue('Ноутбук');
    await user.click(screen.getByRole('button', { name: 'Вернуть имя из аренды' }));

    await waitFor(() => {
      expect(screen.queryByText('Ноутбук')).not.toBeInTheDocument();
    });
    expect(renamed).toHaveBeenCalledWith({ name: '' });
    expect(
      within(rowOf('aa:bb:cc:00:00:70')).getByRole('button', { name: 'Переименовать 192.168.1.60' })
    ).not.toHaveAccessibleDescription();
  });

  it('saving the untouched lease name sends nothing and closes the form', async () => {
    const renamed = vi.fn<() => void>();
    const user = userEvent.setup();

    server.use(
      http.put(DEVICE_ENDPOINT.device('*'), () => {
        renamed();
      }),
      ...createDeviceHandlers()
    );
    renderScreen();

    await user.click(await screen.findByRole('button', { name: 'Переименовать tv-living' }));

    const field = screen.getByRole('textbox', { name: 'Своё имя для tv-living' });

    expect(field).toHaveValue('tv-living');
    expect(screen.queryByRole('button', { name: 'Вернуть имя из аренды' })).not.toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Сохранить' })).toBeDisabled();

    await user.type(field, ' ');
    await user.click(screen.getByRole('button', { name: 'Сохранить' }));

    expect(screen.queryByRole('textbox', { name: /^Своё имя/ })).not.toBeInTheDocument();
    expect(renamed).not.toHaveBeenCalled();
  });

  it('does not send a name longer than the daemon ceiling and names the reason', async () => {
    const renamed = vi.fn<() => void>();
    const user = userEvent.setup();

    server.use(
      http.put(DEVICE_ENDPOINT.device('*'), () => {
        renamed();
      }),
      ...createDeviceHandlers()
    );
    renderScreen();

    await user.click(await screen.findByRole('button', { name: 'Переименовать tv-living' }));
    await user.type(screen.getByRole('textbox', { name: 'Своё имя для tv-living' }), 'x'.repeat(65));

    expect(await screen.findByRole('alert')).toHaveTextContent('Не длиннее 64 символов');

    await user.click(screen.getByRole('button', { name: 'Сохранить' }));

    expect(renamed).not.toHaveBeenCalled();
  });

  it('Escape cancels the edit and restores the row', async () => {
    const user = userEvent.setup();

    server.use(...createDeviceHandlers());
    renderScreen();

    await user.click(await screen.findByRole('button', { name: 'Переименовать tv-living' }));
    await user.keyboard('{Escape}');

    expect(screen.queryByRole('textbox', { name: /^Своё имя/ })).not.toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Переименовать tv-living' })).toBeInTheDocument();
  });

  it('an empty daemon response is called emptiness, not loading', async () => {
    server.use(http.get(DEVICE_ENDPOINT.devices(), () => HttpResponse.json({ devices: [] })));

    renderScreen();

    expect(await screen.findByText('Устройств не найдено')).toBeInTheDocument();
    expect(screen.queryByRole('table')).not.toBeInTheDocument();
  });

  it('a daemon failure shows the reason and a retry, not an empty list', async () => {
    server.use(
      http.get(DEVICE_ENDPOINT.devices(), () =>
        HttpResponse.json({ code: 'internal', message: 'uci не ответил' }, { status: 500 })
      )
    );

    renderScreen();

    expect(await screen.findByText('Не удалось получить список устройств')).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Повторить' })).toBeInTheDocument();
    expect(screen.queryByText('Устройств не найдено')).not.toBeInTheDocument();
  });

  describe('"via sing-box" toggle', () => {
    it('shows the device as enabled by MAC in any case and by an address from source_ip', async () => {
      server.use(...createDeviceHandlers());
      renderScreen();

      expect(await screen.findByRole('switch', { name: 'Перехват трафика: iphone-guest' })).toBeChecked();
      expect(await screen.findByRole('switch', { name: 'Перехват трафика: tv-living' })).toBeChecked();
      expect(screen.getByRole('switch', { name: 'Перехват трафика: Ноутбук' })).not.toBeChecked();

      expect(within(rowOf('iphone-guest')).getByText('по MAC')).toBeInTheDocument();
      expect(screen.getByRole('switch', { name: 'Перехват трафика: iphone-guest' })).toHaveAccessibleDescription(
        'MAC устройства записан в список перехвата'
      );
      expect(within(rowOf('tv-living')).getByText('по адресу')).toBeInTheDocument();
      expect(screen.getByRole('switch', { name: 'Перехват трафика: Ноутбук' })).not.toHaveAccessibleDescription();
    });

    it('shows a device from a source_ip subnet as enabled, available and names the subnet', async () => {
      server.use(...createDeviceHandlers());
      serveDataplane({
        ...DATAPLANE_FIXTURE,
        model: {
          ...DATAPLANE_FIXTURE.model,
          source_ip: [
            '192.168.1.36/32',
            '192.168.1.60/31',
            '192.168.1.64/29',
            '192.168.1.112/28',
            '192.168.1.128/26',
            '192.168.1.192/27',
          ],
          source_mac: [],
        },
      });
      renderScreen();

      const laptop = await readySwitchChecked('Ноутбук');

      await waitFor(() => {
        expect(isLocked(laptop)).toBe(false);
      });
      expect(within(rowOf('Ноутбук')).getByText('по подсети 192.168.1.60/31')).toBeInTheDocument();
      expect(laptop).toHaveAccessibleDescription(
        'Устройство входит в подсеть 192.168.1.60/31 из списка перехвата. Выключение исключит его из подсети.'
      );
      expect(screen.getByRole('switch', { name: 'Перехват трафика: iphone-guest' })).toBeChecked();
      expect(screen.getByRole('switch', { name: 'Перехват трафика: tv-living' })).toBeChecked();

      // A /32 host does not count as a subnet: its toggle clears it.
      const host = await readySwitch('192.168.1.36');

      expect(host).toBeChecked();
      expect(within(rowOf('aa:bb:cc:00:00:40')).getByText('по адресу')).toBeInTheDocument();
      expect(screen.getByRole('switch', { name: 'Перехват трафика: Принтер' })).not.toBeChecked();
    });

    it('after the warning sends a model with the MAC in source_mac and opens the confirmation window', async () => {
      const changed = vi.fn<(body: unknown) => void>();
      const user = userEvent.setup();

      server.use(
        http.put(DATAPLANE_ENDPOINT.dataplane(), async ({ request }) => {
          changed(await request.clone().json());
        }),
        ...createDeviceHandlers()
      );
      renderScreen();

      await user.click(await readySwitch('192.168.1.36'));

      const dialog = await screen.findByRole('alertdialog', {
        name: 'Включить перехват трафика для «192.168.1.36»?',
      });

      expect(dialog).toHaveTextContent('Текущие соединения всех устройств прервутся.');
      expect(dialog).toHaveTextContent('Иначе роутер вернёт прежние настройки.');
      expect(changed).not.toHaveBeenCalled();

      await user.click(await readyApply(dialog));

      await waitFor(() => {
        expect(changed).toHaveBeenCalledTimes(1);
      });
      expect(changed).toHaveBeenCalledWith({
        model: {
          ...DATAPLANE_FIXTURE.model,
          source_mac: ['AA:BB:CC:00:01:04', 'aa:bb:cc:00:00:40'],
          source_ip: ['192.168.1.180'],
        },
      });

      const bar = await screen.findByRole('region', { name: 'Смена перехвата' });

      expect(bar).toHaveTextContent('Перехват изменён');
      expect(within(bar).getByRole('button', { name: 'Связь есть, оставить' })).toBeEnabled();
      // While a change awaits confirmation, a second cannot start.
      expect(isLocked(screen.getByRole('switch', { name: 'Перехват трафика: Ноутбук' }))).toBe(true);
      await waitFor(() => {
        expect(screen.getByRole('switch', { name: 'Перехват трафика: 192.168.1.36' })).toBeChecked();
      });
    });

    it('turning off a device inside a subnet writes its MAC and static address into the exclusions', async () => {
      const changed = vi.fn<(body: unknown) => void>();
      const user = userEvent.setup();

      serveDataplane({ ...DATAPLANE_FIXTURE, model: { ...DATAPLANE_FIXTURE.model, source_ip: ['192.168.1.0/24'] } });
      server.use(
        http.put(DATAPLANE_ENDPOINT.dataplane(), async ({ request }) => {
          changed(await request.clone().json());
        }),
        ...createDeviceHandlers()
      );
      renderScreen();

      await user.click(await readySwitch('Ноутбук'));
      const review = await screen.findByRole('alertdialog', { name: 'Выключить перехват трафика для «Ноутбук»?' });
      await user.click(await readyApply(review));

      await waitFor(() => {
        expect(changed).toHaveBeenCalledWith({
          model: {
            ...DATAPLANE_FIXTURE.model,
            source_ip: ['192.168.1.0/24'],
            source_ip_exclude: ['192.168.1.60/32'],
            source_mac_exclude: ['aa:bb:cc:00:00:70'],
          },
        });
      });
    });

    it('shows a device excluded from a subnet as going direct and names the subnet', async () => {
      server.use(...createDeviceHandlers());
      serveDataplane({
        ...DATAPLANE_FIXTURE,
        model: { ...DATAPLANE_FIXTURE.model, source_ip: ['192.168.1.0/24'], source_mac_exclude: ['aa:bb:cc:00:00:70'] },
      });
      renderScreen();

      const laptop = await readySwitch('Ноутбук');

      expect(laptop).not.toBeChecked();
      expect(within(rowOf('Ноутбук')).getByText('исключено из 192.168.1.0/24')).toBeInTheDocument();
      expect(screen.getByRole('switch', { name: 'Перехват трафика: iphone-guest' })).toBeChecked();
    });

    it('an exclusion wider than the device keeps the toggle off and unavailable, and names the subnet', async () => {
      server.use(...createDeviceHandlers());
      serveDataplane({
        ...DATAPLANE_FIXTURE,
        model: { ...DATAPLANE_FIXTURE.model, source_ip: ['192.168.1.0/24'], source_ip_exclude: ['192.168.1.0/26'] },
      });
      renderScreen();

      const laptop = await screen.findByRole('switch', { name: 'Перехват трафика: Ноутбук' });

      expect(within(rowOf('Ноутбук')).getByText('в исключениях: 192.168.1.0/26')).toBeInTheDocument();
      expect(laptop).not.toBeChecked();
      expect(isLocked(laptop)).toBe(true);
    });

    it('a failed model read shows the reason and a retry instead of toggles that read as off', async () => {
      server.use(
        ...createDeviceHandlers(),
        http.get(DATAPLANE_ENDPOINT.dataplane(), () =>
          HttpResponse.json({ code: 'internal', message: 'uci не ответил' }, { status: 500 })
        )
      );
      renderScreen();

      expect(await screen.findByText('Не удалось прочитать настройки перехвата трафика')).toBeInTheDocument();
      expect(screen.getByRole('button', { name: 'Повторить' })).toBeInTheDocument();
      expect(await screen.findByText('Ноутбук')).toBeInTheDocument();
      expect(screen.queryByRole('switch')).not.toBeInTheDocument();
    });

    it.each([
      ['an older daemon', 404, { code: 'not_found', message: 'not found' }, true],
      ['an intermediary 404', 404, { message: 'not available' }, false],
      ['a rejected method', 405, { code: 'method_not_allowed' }, false],
      ['an incomplete result', 200, { interception_impact: { status: 'removed' } }, false],
      ['an unfamiliar result', 200, { interception_impact: { status: 'misspelled' } }, false],
    ])(
      'only allows Apply after a usable preview or a compatibility notice for %s',
      async (_scenario, status, body, allowed) => {
        const user = userEvent.setup();

        server.use(
          ...createDeviceHandlers(),
          http.post(DATAPLANE_ENDPOINT.preview(), () => HttpResponse.json(body, { status }))
        );
        renderScreen();

        await user.click(await readySwitch('tv-living'));
        const review = await screen.findByRole('alertdialog');
        const expected = allowed
          ? 'Не удалось проверить, продолжат ли правила metabox действовать для вашего трафика'
          : 'Не удалось проверить изменение. Повторите проверку.';
        expect(await within(review).findByText(expected)).toBeVisible();
        const apply = within(review).getByRole('button', { name: /^Применить$/ });

        expect(apply.matches(':disabled')).toBe(!allowed);
      }
    );

    it('requires a new review when the selected device address changes', async () => {
      const user = userEvent.setup();
      server.use(...createDeviceHandlers());
      const { queryClient } = renderScreen();

      await user.click(await readySwitch('tv-living'));
      const review = await screen.findByRole('alertdialog');
      const apply = await readyApply(review);

      act(() => {
        queryClient.setQueryData(getDevicesOptions().queryKey, {
          devices: DEVICES_FIXTURE.devices.map((device) =>
            device.name === 'tv-living' ? { ...device, ip: '192.168.1.181' } : device
          ),
        });
      });

      expect(await within(review).findByText(/Закройте окно и проверьте актуальный охват/)).toBeVisible();
      expect(apply).toBeDisabled();
    });

    it('returns to the row details control when the interception switch becomes unavailable', async () => {
      const user = userEvent.setup();
      server.use(...createDeviceHandlers());
      const { queryClient } = renderScreen();

      await user.click(await readySwitch('tv-living'));
      await readyApply(await screen.findByRole('alertdialog'));
      act(() => {
        queryClient.setQueryData(getDataplaneOptions().queryKey, {
          body: { ...DATAPLANE_FIXTURE, model: { ...DATAPLANE_FIXTURE.model, acl_mode: 'all' } },
          etag: '"dataplane-2"',
        });
      });

      await user.keyboard('{Escape}');
      const details = screen.getByRole('button', { name: 'Детали маршрутизации для tv-living' });
      await waitFor(() => {
        expect(details).toHaveFocus();
      });
    });

    it('confirmation sends POST and closes the window', async () => {
      const confirmed = vi.fn<(path: string) => void>();
      const user = userEvent.setup();

      server.use(
        http.post(DATAPLANE_ENDPOINT.applyConfirm(':id'), ({ request }) => {
          confirmed(new URL(request.url).pathname);
        }),
        ...createDeviceHandlers()
      );
      renderScreen();

      await user.click(await readySwitch('192.168.1.36'));
      await user.click(await readyApply(await screen.findByRole('alertdialog')));
      await user.click(await screen.findByRole('button', { name: 'Связь есть, оставить' }));

      await waitFor(() => {
        expect(screen.queryByRole('region', { name: 'Смена перехвата' })).not.toBeInTheDocument();
      });
      expect(confirmed).toHaveBeenCalledWith(expect.stringMatching(/^\/api\/dataplane\/apply\/.+\/confirm$/));
      await readySwitch('Ноутбук');
    });

    it('rollback shows at which step the change stopped, and the original error', async () => {
      const rolledBack = {
        id: 'dataplane-1',
        phase: 'rolled_back',
        window: 0,
        reason_code: 'interception_missing',
        reason: 'nft: нет цепочки metabox_prerouting',
      };
      const user = userEvent.setup();

      server.use(
        http.get(DAEMON_ENDPOINT.status(), () =>
          HttpResponse.json({ ...DAEMON_STATUS_FIXTURE, dataplane_transaction: rolledBack })
        ),
        http.get(DATAPLANE_ENDPOINT.applyState(':id'), () => HttpResponse.json(rolledBack)),
        ...createDeviceHandlers()
      );
      renderScreen();

      const bar = await screen.findByRole('region', { name: 'Смена перехвата' });

      expect(bar).toHaveTextContent('Подтверждения не было — прежняя настройка возвращена');
      expect(bar).toHaveTextContent('после перезапуска правила nft перехвата не стоят');
      expect(bar).toHaveTextContent('nft: нет цепочки metabox_prerouting');

      await user.click(within(bar).getByRole('button', { name: 'Скрыть' }));

      expect(screen.queryByRole('region', { name: 'Смена перехвата' })).not.toBeInTheDocument();
    });

    it('in the interception-for-all mode the toggle is unavailable and explains why', async () => {
      server.use(...createDeviceHandlers());
      serveDataplane({ ...DATAPLANE_FIXTURE, model: { ...DATAPLANE_FIXTURE.model, acl_mode: 'all' } });
      renderScreen();

      await screen.findByText('Ноутбук');
      await waitFor(() => {
        expect(within(rowOf('Ноутбук')).getByText('перехват для всех')).toBeInTheDocument();
      });

      const toggle = screen.getByRole('switch', { name: 'Перехват трафика: Ноутбук' });

      expect(isLocked(toggle)).toBe(true);
      expect(toggle).toBeChecked();
    });

    it('a change rejected by the daemon does not open the window and does not lock the toggle', async () => {
      const rejected = vi.fn<() => void>();
      const user = userEvent.setup();

      server.use(
        http.put(DATAPLANE_ENDPOINT.dataplane(), () => {
          rejected();

          return HttpResponse.json(
            { code: 'apply_in_progress', message: 'apply already in progress' },
            { status: 409 }
          );
        }),
        ...createDeviceHandlers()
      );
      renderScreen();

      await user.click(await readySwitch('192.168.1.36'));
      await user.click(await readyApply(await screen.findByRole('alertdialog')));

      await waitFor(() => {
        expect(rejected).toHaveBeenCalledTimes(1);
      });
      await readySwitch('192.168.1.36');
      expect(screen.queryByRole('region', { name: 'Смена перехвата' })).not.toBeInTheDocument();
      expect(screen.getByRole('switch', { name: 'Перехват трафика: 192.168.1.36' })).not.toBeChecked();
    });
  });

  describe('addresses and subnets list', () => {
    it('shows the source_ip entries and sends the edited list after the warning', async () => {
      const changed = vi.fn<(body: unknown) => void>();
      const user = userEvent.setup();

      server.use(
        http.put(DATAPLANE_ENDPOINT.dataplane(), async ({ request }) => {
          changed(await request.clone().json());
        }),
        ...createDeviceHandlers()
      );
      renderScreen();

      const list = await screen.findByRole('list', { name: 'Адреса и подсети для перехвата: значения' });

      expect(within(list).getByText('192.168.1.180')).toBeInTheDocument();
      expect(screen.getByRole('button', { name: 'Применить список' })).toBeDisabled();

      await user.type(screen.getByRole('textbox', { name: 'Адреса и подсети для перехвата' }), '10.0.0.0/8{Enter}');
      await user.click(screen.getByRole('button', { name: 'Применить список' }));

      const dialog = await screen.findByRole('alertdialog', { name: 'Применить новый список адресов и подсетей?' });

      expect(changed).not.toHaveBeenCalled();

      await user.click(await readyApply(dialog));

      await waitFor(() => {
        expect(changed).toHaveBeenCalledWith({
          model: { ...DATAPLANE_FIXTURE.model, source_ip: ['192.168.1.180', '10.0.0.0/8'] },
        });
      });
    });

    it('names a subnet with host bits and the subnet it was meant to be, and does not send it', async () => {
      const changed = vi.fn<(body: unknown) => void>();
      const user = userEvent.setup();

      server.use(
        http.put(DATAPLANE_ENDPOINT.dataplane(), async ({ request }) => {
          changed(await request.clone().json());
        }),
        ...createDeviceHandlers()
      );
      renderScreen();

      const input = await screen.findByRole('textbox', { name: 'Адреса и подсети для перехвата' });

      await user.type(input, '192.168.1.5/24{Enter}');

      expect(await screen.findByRole('alert')).toHaveTextContent(
        '192.168.1.5/24 не начало подсети: напишите 192.168.1.0/24.'
      );

      await user.click(screen.getByRole('button', { name: 'Применить список' }));

      expect(screen.queryByRole('alertdialog')).not.toBeInTheDocument();
      expect(changed).not.toHaveBeenCalled();
    });

    it('rejects text that is not an IPv4 address and resets to the list on the device', async () => {
      const user = userEvent.setup();

      server.use(...createDeviceHandlers());
      renderScreen();

      await user.type(await screen.findByRole('textbox', { name: 'Адреса и подсети для перехвата' }), 'fd00::1{Enter}');

      expect(await screen.findByRole('alert')).toHaveTextContent('«fd00::1» — не IPv4-адрес и не подсеть.');

      await user.click(screen.getByRole('button', { name: 'Сбросить' }));

      expect(screen.queryByText('fd00::1')).not.toBeInTheDocument();
      expect(screen.getByRole('button', { name: 'Применить список' })).toBeDisabled();
    });
  });

  describe('routing details disclosure', () => {
    afterEach(() => {
      ConnectionStore.getState().reset();
      ConfigDocumentStore.getState().reset();
    });

    function serveDetailsBackend({
      configText = JSON.stringify({
        outbounds: [
          { tag: 'proxy', type: 'selector', outbounds: ['de-1'], default: 'de-1' },
          { tag: 'de-1', type: 'vless' },
          { tag: 'direct', type: 'direct' },
        ],
        route: {
          final: 'proxy',
          rules: [
            {
              source_ip_cidr: ['192.168.1.120/32'],
              domain_suffix: ['video.example'],
              action: 'route',
              outbound: 'proxy',
            },
            { source_ip_cidr: ['192.168.1.0/24'], action: 'route', outbound: 'direct' },
            { source_hostname: ['laptop.lan'], action: 'route', outbound: 'direct' },
          ],
        },
      }),
      serviceStatus = SERVICE_STATUS.Running,
    }: {
      configText?: string;
      serviceStatus?: (typeof SERVICE_STATUS)[keyof typeof SERVICE_STATUS];
    } = {}) {
      server.use(
        http.get(DAEMON_ENDPOINT.service(), () =>
          HttpResponse.json({ status: serviceStatus, uptime: 120, managed: true, binary: '1.12.0' })
        ),
        ...createDeviceHandlers(),
        ...createStatefulDaemonHandlers(),
        ...createStatefulProxyHandlers(),
        http.get(CONFIG_ENDPOINT.config(), () => HttpResponse.text(configText, { headers: { ETag: '"cfg-1"' } }))
      );
    }

    it('expands device details with ordered rules, bounded open connections, Connections filter link, Add rule link, and returns focus on Escape', async () => {
      const user = userEvent.setup();
      serveDetailsBackend();
      ConnectionStore.getState().apply({
        ...CONNECTIONS_FIXTURE,
        connections: [
          {
            id: 'c1',
            host: 'stream.example:443',
            network: 'tcp',
            source: '192.168.1.120',
            rule: 'domain_suffix=video.example',
            action: 'route(proxy)',
            final: false,
            chain: ['de-1', 'proxy'],
            upload: 500,
            download: 5000,
            started_at: '2026-04-01T10:00:00Z',
          },
          {
            id: 'c2',
            host: 'selector-only.example:443',
            network: 'tcp',
            source: '192.168.1.120',
            rule: '',
            action: 'route(proxy)',
            final: true,
            chain: ['proxy'],
            upload: 100,
            download: 1000,
            started_at: '2026-04-01T10:00:00Z',
          },
          ...Array.from({ length: 5 }, (_, index) => ({
            id: `extra-${index}`,
            host: `host-${index}.example:443`,
            network: 'tcp',
            source: '192.168.1.120',
            rule: '',
            action: 'route(direct)',
            final: false,
            chain: ['direct'],
            upload: 10,
            download: 100 - index,
            started_at: '2026-04-01T10:00:00Z',
          })),
        ],
      });

      renderScreen();

      const toggle = await screen.findByRole('button', { name: 'Детали маршрутизации для iphone-guest' });
      expect(toggle).toHaveAttribute('aria-expanded', 'false');

      await user.click(toggle);

      expect(toggle).toHaveAttribute('aria-expanded', 'true');
      const region = await screen.findByRole('region', { name: 'Детали маршрутизации для iphone-guest' });

      expect(within(region).getByText('#1')).toBeInTheDocument();
      expect(within(region).getByText('#2')).toBeInTheDocument();
      expect(within(region).getByText('Общая подсеть')).toBeInTheDocument();
      expect(within(region).getByText('Правила, которые нельзя точно сопоставить с устройством')).toBeInTheDocument();
      expect(within(region).getByText('7 открыто')).toBeInTheDocument();
      expect(within(region).getByText('stream.example:443')).toBeInTheDocument();
      expect(within(region).getByText('de-1')).toBeInTheDocument();
      expect(within(region).getByText('Показано 5 из 7 открытых соединений')).toBeInTheDocument();

      const allConnLink = within(region).getByRole('link', {
        name: 'Открыть все соединения с фильтром по iphone-guest',
      });
      expect(allConnLink).toHaveAttribute('href', expect.stringContaining('/connections?source=192.168.1.120'));

      const addRuleLink = within(region).getByRole('link', { name: 'Правило для этого устройства' });
      expect(addRuleLink).toHaveAttribute(
        'href',
        expect.stringContaining('/config/simple?device=aa%3Abb%3Acc%3A00%3A01%3A04&from=devices')
      );

      // Device name label priority in the parent row remains unchanged.
      expect(within(rowOf('iphone-guest')).getByText('iphone-guest')).toBeInTheDocument();

      await user.keyboard('{Escape}');
      expect(screen.queryByRole('region', { name: 'Детали маршрутизации для iphone-guest' })).not.toBeInTheDocument();
      expect(toggle).toHaveFocus();
      expect(toggle).toHaveAttribute('aria-expanded', 'false');
    });

    it('separates empty, no-address, and unavailable states cleanly and returns focus on Close', async () => {
      const user = userEvent.setup();
      serveDetailsBackend({
        configText: JSON.stringify({
          outbounds: [{ tag: 'direct', type: 'direct' }],
          route: { final: 'direct', rules: [] },
        }),
        serviceStatus: SERVICE_STATUS.Stopped,
      });

      renderScreen();

      const printerToggle = await screen.findByRole('button', { name: 'Детали маршрутизации для Принтер' });
      await user.click(printerToggle);

      const printerRegion = await screen.findByRole('region', { name: 'Детали маршрутизации для Принтер' });
      expect(within(printerRegion).getByText('Нет правил для этого устройства')).toBeInTheDocument();
      expect(within(printerRegion).getByText('Нет активного адреса')).toBeInTheDocument();
      expect(
        within(printerRegion).queryByRole('link', { name: 'Правило для этого устройства' })
      ).not.toBeInTheDocument();

      await user.click(within(printerRegion).getByRole('button', { name: 'Закрыть детали маршрутизации для Принтер' }));
      expect(printerToggle).toHaveFocus();

      // Switch to an addressed device while core service is stopped -> explicit unavailable connections state.
      const phoneToggle = screen.getByRole('button', { name: 'Детали маршрутизации для iphone-guest' });
      await user.click(phoneToggle);

      const phoneRegion = await screen.findByRole('region', { name: 'Детали маршрутизации для iphone-guest' });
      expect(
        await within(phoneRegion).findByText(
          'Данные об открытых соединениях недоступны: ядро остановлено или поток событий не отвечает.'
        )
      ).toBeInTheDocument();
    });

    it('keeps open connections in loading state while stream has not settled yet', async () => {
      const user = userEvent.setup();
      serveDetailsBackend({ serviceStatus: SERVICE_STATUS.Running });
      renderScreen();

      await user.click(await screen.findByRole('button', { name: 'Детали маршрутизации для tv-living' }));
      const region = await screen.findByRole('region', { name: 'Детали маршрутизации для tv-living' });
      expect(await within(region).findByText('Загружаю')).toBeInTheDocument();
    });

    it('reviews each interception impact before any write and confirms the reviewed candidate', async () => {
      const user = userEvent.setup();
      let impact: unknown = {
        status: 'removed',
        reason: 'no_longer_listed_by_address',
        address: '192.168.1.36',
      };
      const writes: unknown[] = [];
      const pendingReads: Promise<void>[] = [];

      server.use(
        ...createDeviceHandlers(),
        http.post(DATAPLANE_ENDPOINT.preview(), () => HttpResponse.json({ interception_impact: impact }))
      );
      const onRequest = ({ request }: { request: Request }) => {
        if (request.method === 'PUT' && new URL(request.url).pathname === DATAPLANE_ENDPOINT.dataplane()) {
          pendingReads.push(
            request
              .clone()
              .json()
              .then((body: unknown) => {
                writes.push({ base: request.headers.get('If-Match'), body });
              })
          );
        }
      };
      server.events.on('request:start', onRequest);

      try {
        const { unmount } = renderScreen();

        const tv = await readySwitch('tv-living');
        await user.click(tv);
        let dialog = await screen.findByRole('alertdialog', { name: 'Выключить перехват трафика для «tv-living»?' });
        expect(await within(dialog).findByText(/В новом списке больше нет адреса 192\.168\.1\.36/)).toBeVisible();
        await waitFor(() => {
          expect(within(dialog).getByRole('button', { name: 'Отмена' })).toHaveFocus();
        });
        await user.keyboard('{Escape}');
        await waitFor(() => {
          expect(screen.queryByRole('alertdialog')).not.toBeInTheDocument();
        });
        await waitFor(() => {
          expect(tv).toHaveFocus();
        });
        expect(writes).toHaveLength(0);

        impact = { status: 'retained' };
        const laptop = await readySwitch('Ноутбук');
        await user.click(laptop);
        dialog = await screen.findByRole('alertdialog');
        await readyApply(dialog);
        expect(within(dialog).getByRole('status')).toHaveTextContent('');
        await user.click(within(dialog).getByRole('button', { name: 'Отмена' }));

        impact = { status: 'unknown', reason: 'unavailable_address' };
        await user.click(tv);
        dialog = await screen.findByRole('alertdialog');
        expect(
          await within(dialog).findByText(/Адрес устройства, с которого вы открыли панель, неизвестен/)
        ).toBeVisible();
        await user.click(within(dialog).getByRole('button', { name: 'Отмена' }));
        expect(writes).toHaveLength(0);

        unmount();
        serveDataplane({
          ...DATAPLANE_FIXTURE,
          model: { ...DATAPLANE_FIXTURE.model, source_ip: ['192.168.1.0/24'], source_mac: [] },
        });
        server.use(
          ...createDeviceHandlers(),
          http.post(DATAPLANE_ENDPOINT.preview(), () => HttpResponse.json({ interception_impact: impact }))
        );
        renderScreen();

        impact = {
          status: 'removed',
          reason: 'explicit_exclusion',
          address: '192.168.1.36',
          subnet: '192.168.1.0/24',
        };
        const subnetTv = await readySwitch('tv-living');
        await user.click(subnetTv);
        dialog = await screen.findByRole('alertdialog');
        expect(
          await within(dialog).findByText(/Адрес 192\.168\.1\.36 будет исключён, хотя подсеть 192\.168\.1\.0\/24/)
        ).toBeVisible();
        await user.click(within(dialog).getByRole('button', { name: 'Отмена' }));

        impact = {
          status: 'removed',
          reason: 'no_longer_listed_by_subnet',
          address: '192.168.1.36',
          subnet: '192.168.1.0/24',
        };
        await user.click(screen.getByRole('button', { name: 'Убрать 192.168.1.0/24' }));
        await user.click(screen.getByRole('button', { name: 'Применить список' }));
        dialog = await screen.findByRole('alertdialog');
        expect(
          await within(dialog).findByText(/После удаления подсети 192\.168\.1\.0\/24 адрес 192\.168\.1\.36/)
        ).toBeVisible();
        const applyBtn = await readyApply(dialog);
        await user.click(applyBtn);

        const keepBtn = await screen.findByRole('button', { name: 'Связь есть, оставить' });
        await Promise.all(pendingReads);
        expect(writes).toHaveLength(1);
        expect(writes[0]).toMatchObject({ base: '"dataplane-1"' });
        await user.click(keepBtn);
        await waitFor(() => {
          expect(screen.queryByRole('button', { name: 'Связь есть, оставить' })).not.toBeInTheDocument();
        });
      } finally {
        server.events.removeListener('request:start', onRequest);
      }
    });

    it('keeps Apply blocked after a failed or stale preview, supports retry, and ignores a superseded result', async () => {
      const user = userEvent.setup();
      let responder: () => Promise<Response> | Response = () =>
        HttpResponse.json({ code: 'internal', message: 'boom' }, { status: 500 });

      server.use(
        ...createDeviceHandlers(),
        http.post(DATAPLANE_ENDPOINT.preview(), async () => responder())
      );
      renderScreen();

      const tv = await readySwitch('tv-living');
      await user.click(tv);
      let dialog = await screen.findByRole('alertdialog');
      expect(await within(dialog).findByText('Не удалось проверить изменение. Повторите проверку.')).toBeVisible();
      expect(within(dialog).getByRole('button', { name: /^Применить$/ })).toBeDisabled();

      responder = () =>
        HttpResponse.json({
          interception_impact: { status: 'removed', reason: 'no_longer_listed_by_address', address: '192.168.1.36' },
        });
      await user.click(within(dialog).getByRole('button', { name: 'Повторить проверку' }));
      expect(await within(dialog).findByText(/В новом списке больше нет адреса 192\.168\.1\.36/)).toBeVisible();
      await user.click(within(dialog).getByRole('button', { name: 'Отмена' }));

      responder = () => HttpResponse.json({ code: 'dataplane_modified', message: 'stale' }, { status: 412 });
      await user.click(tv);
      dialog = await screen.findByRole('alertdialog');
      expect(await within(dialog).findByText(/Закройте окно и проверьте актуальный охват/)).toBeVisible();
      expect(within(dialog).getByRole('button', { name: /^Применить$/ })).toBeDisabled();
      expect(within(dialog).queryByRole('button', { name: 'Повторить проверку' })).not.toBeInTheDocument();
      await user.click(within(dialog).getByRole('button', { name: 'Отмена' }));

      let releaseSuperseded!: (res: Response) => void;
      const pendingFirst = new Promise<Response>((resolve) => {
        releaseSuperseded = resolve;
      });
      responder = async () => pendingFirst;
      await user.click(tv);
      dialog = await screen.findByRole('alertdialog');
      expect(within(dialog).getByText('Проверяем, как изменится перехват…')).toBeVisible();
      expect(within(dialog).getByRole('button', { name: /^Применить$/ })).toBeDisabled();
      await waitFor(() => {
        expect(within(dialog).getByRole('button', { name: 'Отмена' })).toHaveFocus();
      });
      await user.keyboard('{Escape}');
      await waitFor(() => {
        expect(tv).toHaveFocus();
      });

      responder = () =>
        HttpResponse.json({
          interception_impact: { status: 'unknown', reason: 'unavailable_address' },
        });
      await user.click(tv);
      dialog = await screen.findByRole('alertdialog');
      expect(
        await within(dialog).findByText(/Адрес устройства, с которого вы открыли панель, неизвестен/)
      ).toBeVisible();

      releaseSuperseded(
        HttpResponse.json({
          interception_impact: { status: 'removed', reason: 'no_longer_listed_by_address', address: '192.168.1.36' },
        })
      );
      await act(async () => {});
      expect(within(dialog).getByText(/Адрес устройства, с которого вы открыли панель, неизвестен/)).toBeVisible();
      expect(within(dialog).queryByText(/В новом списке больше нет адреса/)).not.toBeInTheDocument();
      expect(within(dialog).getByRole('button', { name: /^Применить$/ })).toBeEnabled();
    });
  });
});
