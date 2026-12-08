import { renderWithRouter } from '@test/renderWithRouter';
import { server } from '@test/server';
import { stripWordJoiners, WITHOUT_WORD_JOINERS } from '@test/wordJoiner';
import { act, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { http, HttpResponse } from 'msw';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { CONFIG_ENDPOINT, CONFIG_QUERY, ConfigDocumentState } from '@entities/Config';
import { ConnectionStore } from '@entities/Connection';
import { CONNECTIONS_FIXTURE, makeConnectionsSnapshot } from '@entities/Connection/__tests__/Connection.fixture';
import { DAEMON_ENDPOINT, DAEMON_QUERY, RuntimeStore, SCHEMA_VERSION, SERVICE_ACTION } from '@entities/Daemon';
import {
  CLASH_CONFIGS_FIXTURE,
  DAEMON_STATUS_FIXTURE,
  OUTBOUND_SYSTEM_FIXTURE,
  RECOVERY_FIXTURE,
  SERVICE_FAILED_FIXTURE,
  SERVICE_RUNNING_FIXTURE,
  SERVICE_UNMANAGED_FIXTURE,
  SERVICE_UNREAD_FIXTURE,
  SYSTEM_FIXTURE,
  TRAFFIC_HISTORY_FIXTURE,
} from '@entities/Daemon/__tests__/Daemon.fixture';
import { ACL_MODE, DATAPLANE_ENDPOINT } from '@entities/Dataplane';
import { DATAPLANE_FIXTURE } from '@entities/Dataplane/__tests__/Dataplane.fixture';
import { createDataplaneMock } from '@entities/Dataplane/__tests__/Dataplane.handlers';
import { createDeviceHandlers } from '@entities/Device/__tests__/Device.handlers';
import { PROXY_ENDPOINT, PROXY_QUERY } from '@entities/Proxy';
import { CHECKED_AT, CLASH_PROXIES_FIXTURE } from '@entities/Proxy/__tests__/Proxy.fixture';
import { proxyHandlers } from '@entities/Proxy/__tests__/Proxy.handlers';

import { OVERVIEW_ACTIVE_SERVER, OVERVIEW_ROUTED_CONFIG } from './Overview.fixture';
import { OverviewScreen } from './OverviewScreen';

function serveStatus(configPath?: string, singboxVersion = SCHEMA_VERSION) {
  server.use(
    http.get(CONFIG_ENDPOINT.versions(), () => HttpResponse.json({ versions: [] })),
    http.get(DAEMON_ENDPOINT.status(), () =>
      HttpResponse.json({
        ...DAEMON_STATUS_FIXTURE,
        core: { ...DAEMON_STATUS_FIXTURE.core, version: singboxVersion },
        config_path: configPath,
      })
    ),
    http.get(DAEMON_ENDPOINT.clashConfigs(), () => HttpResponse.json(CLASH_CONFIGS_FIXTURE)),
    // The service card and the verdict in the header read the same state: without
    // the mock the screen would show "state not read" instead of data.
    http.get(DAEMON_ENDPOINT.service(), () => HttpResponse.json(SERVICE_RUNNING_FIXTURE)),
    http.get(PROXY_ENDPOINT.latency(), () => HttpResponse.json({ servers: [] })),
    http.get(PROXY_ENDPOINT.outbounds(), () => HttpResponse.json({})),
    http.get(PROXY_ENDPOINT.proxies(), () => HttpResponse.json({ proxies: {} })),
    http.get(DAEMON_ENDPOINT.history(), () => HttpResponse.json(TRAFFIC_HISTORY_FIXTURE)),
    // The connection stream reads the config for outbound types: without the mock the summary
    // would be computed by the substring table, not by the document.
    http.get(CONFIG_ENDPOINT.config(), () => HttpResponse.text(MINIMAL_CONFIG)),
    ...createDataplaneMock().handlers,
    ...createDeviceHandlers()
  );
}

/** Beyond the stream drop threshold on the overview screen. */
const STALE_MS = 9000;

const MINIMAL_CONFIG = JSON.stringify({ outbounds: [{ type: 'direct', tag: 'direct' }] }, null, 2);

const OUTBOUND_TABLE = 'Выходы и правила';
const READINGS = 'Роутер и metabox';
const HISTORY_DETAILS = 'История показаний и подробности';
const STALE_READINGS = 'Показания не обновляются';

const OPEN_NOW = 'Открыто сейчас';
const OPEN_DESTINATIONS = 'Ушли по правилу по умолчанию';
const OPEN_DEVICES = 'Устройства';
const OPEN_EMPTY = 'Нет открытых соединений';

describe('overview screen', () => {
  beforeEach(() => {
    ConnectionStore.getState().reset();
    RuntimeStore.getState().reset();
    serveStatus();
  });

  it('links the applied rule count to Simple or the outbound-only Editor based on the current draft', async () => {
    const applied = JSON.stringify({
      outbounds: [{ type: 'direct', tag: 'direct' }],
      route: {
        rule_set: [{ type: 'inline', tag: 'ai-services', rules: [{ domain: ['ai.example'] }] }],
        rules: [{ rule_set: ['ai-services'], outbound: 'direct' }],
      },
    });
    server.use(http.get(CONFIG_ENDPOINT.config(), () => HttpResponse.text(applied)));
    RuntimeStore.getState().pushSystem({ ...OUTBOUND_SYSTEM_FIXTURE, thermal: [] });

    renderWithRouter(OverviewScreen);

    const name = 'Всего 1 правило для выхода direct';
    expect(await screen.findByRole('link', { name })).toHaveAttribute('href', '/config/simple?outbound=direct#rules');
    expect(screen.queryByRole('link', { name: 'Прокси: direct' })).not.toBeInTheDocument();
    expect(screen.getByRole('link', { name: 'Сет правил: ai-services' })).toHaveAttribute(
      'href',
      '/config/rule-set?set=ai-services'
    );

    act(() => {
      ConfigDocumentState.getState().replace('{ malformed draft');
    });
    expect(screen.getByRole('link', { name })).toHaveAttribute('href', '/config?target=direct&targetKind=outbound');

    act(() => {
      ConfigDocumentState.getState().replace('{"outbounds":[]}');
    });
    expect(screen.getByRole('link', { name })).toHaveAttribute('href', '/config/simple?outbound=direct#rules');
    act(() => {
      ConfigDocumentState.getState().discard();
    });
  });

  it('shows the core verdict and consolidated Control menu in the header without duplicate cards', async () => {
    const user = userEvent.setup();
    RuntimeStore.getState().pushTraffic({ up: 8500, down: 43_400 });

    renderWithRouter(OverviewScreen);

    expect(await screen.findByText('Всё работает')).toBeInTheDocument();
    const control = await screen.findByRole('button', { name: 'Управление' });
    expect(control).toBeEnabled();
    expect(screen.queryByRole('region', { name: 'Состояние системы' })).not.toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Перезапустить панель' })).not.toBeInTheDocument();

    await user.click(control);
    expect(await screen.findByRole('menuitem', { name: 'Перезапустить ядро' })).toBeEnabled();
    expect(screen.getByRole('menuitem', { name: 'Остановить ядро' })).toBeEnabled();
    expect(screen.getByRole('menuitem', { name: 'Перезапустить панель' })).toBeEnabled();
  });

  it('shows the recovery alone when no latency data is available, including in direct mode', async () => {
    RuntimeStore.getState().pushTraffic({ up: 0, down: 0 });
    server.use(
      http.get(DAEMON_ENDPOINT.status(), () =>
        HttpResponse.json({ ...DAEMON_STATUS_FIXTURE, recovery: RECOVERY_FIXTURE })
      ),
      http.get(DAEMON_ENDPOINT.clashConfigs(), () => HttpResponse.json({ ...CLASH_CONFIGS_FIXTURE, mode: 'Direct' })),
      http.get(PROXY_ENDPOINT.latency(), () => HttpResponse.json({ available: false, servers: [] }))
    );

    renderWithRouter(OverviewScreen);

    const notice = within(await screen.findByRole('region', { name: /Требует внимания/ }));
    expect(notice.getAllByRole('listitem')).toHaveLength(1);
    expect(within(notice.getByRole('heading', { level: 2 })).getByText('1')).toBeInTheDocument();
    expect(notice.getByRole('heading', { name: /Сброшен кэш подписки provider-one/ })).toBeInTheDocument();
    expect(notice.getByText(RECOVERY_FIXTURE.reason)).toBeInTheDocument();
    expect(notice.getByRole('button', { name: 'Закрыть' })).toBeEnabled();
    expect(within(screen.getByRole('banner')).getByRole('status')).toHaveTextContent(/^Ядро работает$/);
  });

  it.each([false, true])(
    'keeps the cache notice out of the no-data and stopped states (stopped: %s)',
    async (stopped) => {
      server.use(
        http.get(DAEMON_ENDPOINT.status(), () =>
          HttpResponse.json({ ...DAEMON_STATUS_FIXTURE, recovery: RECOVERY_FIXTURE })
        ),
        http.get(DAEMON_ENDPOINT.service(), () =>
          HttpResponse.json(stopped ? SERVICE_FAILED_FIXTURE : SERVICE_RUNNING_FIXTURE)
        )
      );
      if (stopped) RuntimeStore.getState().pushTraffic({ up: 5, down: 9 });

      renderWithRouter(OverviewScreen);

      const expected = stopped
        ? await screen.findByRole('region', { name: /Ядро остановлено/ })
        : await screen.findByText('Ждём данные от ядра');
      expect(expected).toBeInTheDocument();
      expect(screen.queryByRole('region', { name: /Требует внимания/ })).not.toBeInTheDocument();
    }
  );

  it('shows a core started elsewhere in the header without offering core service commands', async () => {
    const user = userEvent.setup();
    server.use(http.get(DAEMON_ENDPOINT.service(), () => HttpResponse.json(SERVICE_UNMANAGED_FIXTURE)));
    RuntimeStore.getState().pushTraffic({ up: 8500, down: 43_400 });

    renderWithRouter(OverviewScreen);

    expect(await screen.findByText('Ядро работает вне metabox')).toBeInTheDocument();
    expect(screen.queryByRole('region', { name: 'Состояние системы' })).not.toBeInTheDocument();

    const control = await screen.findByRole('button', { name: 'Управление' });
    await user.click(control);
    expect(await screen.findByRole('menuitem', { name: 'Перезапустить панель' })).toBeEnabled();
    expect(screen.queryByRole('menuitem', { name: 'Перезапустить ядро' })).not.toBeInTheDocument();
    expect(screen.queryByRole('menuitem', { name: 'Остановить ядро' })).not.toBeInTheDocument();
  });

  it('opens core restart from the Control menu, explains interrupted connections, and returns focus on cancel', async () => {
    const user = userEvent.setup();
    renderWithRouter(OverviewScreen);

    const control = await screen.findByRole('button', { name: 'Управление' });
    expect(control).toHaveClass('h-8');

    await user.click(control);
    await user.click(await screen.findByRole('menuitem', { name: 'Перезапустить ядро' }));

    const dialog = screen.getByRole('alertdialog', { name: 'Перезапустить ядро?' });
    expect(dialog).toHaveAccessibleDescription(/Соединения через ядро могут прерваться/);

    await user.click(within(dialog).getByRole('button', { name: 'Отмена' }));
    await waitFor(() => {
      expect(screen.queryByRole('alertdialog', { name: 'Перезапустить ядро?' })).not.toBeInTheDocument();
    });
    expect(control).toHaveFocus();
  });

  it('shows Core running in the header when an in-use server has never been checked', async () => {
    server.use(
      http.get(CONFIG_ENDPOINT.config(), () => HttpResponse.text(OVERVIEW_ROUTED_CONFIG)),
      http.get(PROXY_ENDPOINT.proxies(), () => HttpResponse.json(CLASH_PROXIES_FIXTURE)),
      http.get(PROXY_ENDPOINT.latency(), () =>
        HttpResponse.json({
          servers: [
            {
              tag: 'sub-eu/eu-reality',
              recent: [{ at: CHECKED_AT, delay_ms: 120 }],
              hourly: [],
              current: { at: CHECKED_AT, delay_ms: 120 },
              usual_ms: 140,
              computed_usual_ms: 140,
              origin: 'computed',
              level: 'within_norm',
            },
            {
              tag: OVERVIEW_ACTIVE_SERVER,
              recent: [],
              hourly: [],
              origin: 'computed',
              level: 'no_measurement',
            },
          ],
        })
      )
    );
    RuntimeStore.getState().pushTraffic({ up: 8500, down: 43_400 });
    RuntimeStore.getState().pushSystem({ ...OUTBOUND_SYSTEM_FIXTURE, thermal: [] });

    renderWithRouter(OverviewScreen);

    const attention = within(await screen.findByRole('region', { name: /Требует внимания/ }));
    expect(within(attention.getByRole('heading', { level: 2 })).getByText('1')).toBeInTheDocument();
    expect(
      attention.getByRole('heading', { name: new RegExp(`Нет замера для ${OVERVIEW_ACTIVE_SERVER}`) })
    ).toBeVisible();
    expect(within(screen.getByRole('banner')).getByRole('status')).toHaveTextContent(/^Ядро работает$/);
  });

  it.each([
    ['Перезапустить ядро', 'Перезапустить ядро?', /Соединения через ядро могут прерваться/, 'core'],
    [
      'Перезапустить панель',
      'Перезапустить панель?',
      /Графики и счётчики срабатываний правил начнутся заново/,
      'panel',
    ],
  ])('only sends the corresponding restart after confirmation (%s)', async (label, title, description, target) => {
    const core = vi.fn<() => void>();
    const panel = vi.fn<() => void>();
    const user = userEvent.setup();
    server.use(
      http.post(DAEMON_ENDPOINT.serviceAction(SERVICE_ACTION.Restart), () => {
        core();
        return HttpResponse.json(SERVICE_RUNNING_FIXTURE);
      }),
      http.post(DAEMON_ENDPOINT.restart(), () => {
        panel();
        return new HttpResponse(null, { status: 202 });
      }),
      http.get(DAEMON_ENDPOINT.status(), () =>
        HttpResponse.json({ ...DAEMON_STATUS_FIXTURE, instance: panel.mock.calls.length > 0 ? 'NEW' : 'OLD' })
      )
    );

    renderWithRouter(OverviewScreen);

    const control = await screen.findByRole('button', { name: 'Управление' });
    expect(
      within(screen.getByRole('region', { name: READINGS })).queryByRole('button', { name: label })
    ).not.toBeInTheDocument();
    await user.click(control);
    await user.click(await screen.findByRole('menuitem', { name: label }));
    const dialog = screen.getByRole('alertdialog', { name: title });
    expect(dialog).toHaveAccessibleDescription(description);
    await user.click(within(dialog).getByRole('button', { name: 'Отмена' }));
    await waitFor(() => {
      expect(screen.queryByRole('alertdialog', { name: title })).not.toBeInTheDocument();
    });
    expect(core).not.toHaveBeenCalled();
    expect(panel).not.toHaveBeenCalled();

    await user.click(control);
    await user.click(await screen.findByRole('menuitem', { name: label }));
    await user.click(within(screen.getByRole('alertdialog', { name: title })).getByRole('button', { name: label }));
    const [expected, unexpected] = target === 'core' ? [core, panel] : [panel, core];
    await waitFor(() => {
      expect(expected).toHaveBeenCalledOnce();
    });
    expect(unexpected).not.toHaveBeenCalled();
  });

  it('shows speed from the stream, not the cumulative counter', async () => {
    RuntimeStore.getState().pushTraffic({ up: 8500, down: 43_400 });

    renderWithRouter(OverviewScreen);

    const tiles = within(await screen.findByRole('list', { name: 'Скорость' }));

    expect(tiles.getByText('42.4 кБ/с', WITHOUT_WORD_JOINERS)).toBeInTheDocument();
    expect(tiles.getByText('8.3 кБ/с', WITHOUT_WORD_JOINERS)).toBeInTheDocument();
  });

  it('reconciles internet shares with the outbound totals for the same period', async () => {
    const system = { ...OUTBOUND_SYSTEM_FIXTURE, thermal: [] };
    let config = JSON.stringify({
      outbounds: [
        { type: 'direct', tag: 'direct' },
        { type: 'urltest', tag: 'proxy', outbounds: ['sub-eu/eu-reality'] },
      ],
      route: {
        rules: [
          { domain: ['lan.example'], outbound: 'direct' },
          { domain: ['video.example'], outbound: 'proxy' },
        ],
        final: 'direct',
      },
    });
    const { direct, proxy } = CLASH_PROXIES_FIXTURE.proxies;
    let proxies: typeof CLASH_PROXIES_FIXTURE.proxies = { direct, proxy };
    server.use(
      http.get(CONFIG_ENDPOINT.config(), () => HttpResponse.text(config)),
      http.get(PROXY_ENDPOINT.proxies(), () => HttpResponse.json({ proxies }))
    );
    RuntimeStore.getState().pushTraffic({ up: 8500, down: 43_400 });
    RuntimeStore.getState().pushSystem(system);

    const { queryClient } = renderWithRouter(OverviewScreen);

    function expectShares() {
      const shares = within(screen.getByLabelText('Доли трафика'));
      expect(shares.getByText('30.0 МБ')).toBeInTheDocument();
      expect(shares.getByText('30%')).toBeInTheDocument();
      expect(shares.getByText('70.0 МБ')).toBeInTheDocument();
      expect(shares.getByText('70%')).toBeInTheDocument();
      expect(screen.getByText('Интернет-подключение: 100.0 МБ')).toBeInTheDocument();
    }

    expect(await screen.findByText('За 10 мин с запуска демона', WITHOUT_WORD_JOINERS)).toBeInTheDocument();
    const traffic = within(screen.getByRole('region', { name: 'Куда ушёл трафик' }));
    expect(traffic.getByText('pppoe-wan', { exact: true })).toBeInTheDocument();
    const table = within(await screen.findByRole('table', { name: OUTBOUND_TABLE }));
    const throughProxy = await table.findByRole('row', { name: /video\.example/ });
    const throughDirect = table.getByRole('row', { name: /lan\.example/ });
    const proxyRow = within(throughProxy);
    expect(proxyRow.getByText('30.0 МБ', WITHOUT_WORD_JOINERS)).toBeInTheDocument();
    expect(proxyRow.getByText('513 Б/с', WITHOUT_WORD_JOINERS)).toBeInTheDocument();
    expect(proxyRow.getByText('вычислено')).toBeInTheDocument();
    expect(within(throughDirect).getByText('20.0 МБ', WITHOUT_WORD_JOINERS)).toBeInTheDocument();
    expectShares();

    const user = userEvent.setup();
    await user.click(screen.getByRole('button', { name: 'Вычислено: доля «Напрямую»' }));
    expect(screen.getByRole('dialog', { name: 'Вычислено: доля «Напрямую»' })).toHaveTextContent(
      /50\.0 МБ трафика мимо ядра/
    );
    await user.keyboard('{Escape}');

    config = JSON.stringify({
      outbounds: [{ type: 'direct', tag: 'direct' }],
      route: { rules: [{ domain: ['lan.example'], outbound: 'direct' }], final: 'direct' },
    });
    proxies = { direct };
    await act(async () => {
      RuntimeStore.getState().pushSystem({
        ...system,
        outbounds: system.outbounds.filter(({ tag }) => tag !== 'proxy'),
        servers: [],
      });
      await queryClient.invalidateQueries({ queryKey: CONFIG_QUERY.current() });
      await queryClient.invalidateQueries({ queryKey: PROXY_QUERY.list() });
    });

    await waitFor(() => {
      expect(table.queryByRole('row', { name: /video\.example/ })).not.toBeInTheDocument();
    });
    expect(
      within(table.getByRole('row', { name: /lan\.example/ })).getByText('20.0 МБ', WITHOUT_WORD_JOINERS)
    ).toBeInTheDocument();
    expectShares();
  });

  it('sorts ordinary outbounds by volume and places direct outbounds before the final row', async () => {
    const config = OVERVIEW_ROUTED_CONFIG.replace('"domain": ["video.example"]', '"clash_mode": "Global"');
    server.use(
      http.get(CONFIG_ENDPOINT.config(), () => HttpResponse.text(config)),
      http.get(PROXY_ENDPOINT.proxies(), () => HttpResponse.json(CLASH_PROXIES_FIXTURE))
    );
    RuntimeStore.getState().pushTraffic({ up: 8500, down: 43_400 });
    RuntimeStore.getState().pushSystem({ ...OUTBOUND_SYSTEM_FIXTURE, thermal: [] });
    ConnectionStore.getState().apply({ ...CONNECTIONS_FIXTURE, connections: [] }, Date.now());
    const user = userEvent.setup();

    renderWithRouter(OverviewScreen);

    const table = within(await screen.findByRole('table', { name: OUTBOUND_TABLE }));
    const manual = await table.findByRole('row', { name: /Work sites/ });
    expect(table.getAllByRole('row')).toEqual([
      table.getByRole('row', { name: /Правила.*Задержка.*Скорость/ }),
      table.getByRole('row', { name: /Режим Global/ }),
      manual,
      table.getByRole('row', { name: /lan\.example/ }),
      table.getByRole('row', { name: /Всё остальное/ }),
    ]);

    const row = within(manual);
    expect(row.getByText('Work sites')).toBeInTheDocument();
    expect(row.getByText(/docs\.example/)).toBeInTheDocument();
    expect(row.getByText(/mail\.example/)).toBeInTheDocument();
    const overflow = row.getByRole('button', { name: /Ещё 1 правило/i });
    expect(row.getByText('Всего 4 правила')).toBeInTheDocument();
    expect(row.getByText('Сейчас нет трафика')).toBeInTheDocument();
    const idle = within(row.getByRole('cell', { name: /Соединения/ }));
    expect(idle.getByText('0', { exact: true })).toBeInTheDocument();
    expect(idle.getByText('—')).toBeInTheDocument();
    expect(idle.getByText('Нет соединений')).toHaveAttribute('aria-hidden', 'true');
    expect(row.queryByText('0 Б', WITHOUT_WORD_JOINERS)).not.toBeInTheDocument();
    expect(row.queryByText(/За 10 мин/)).not.toBeInTheDocument();
    expect(row.queryByText(/hidden\.example/)).not.toBeInTheDocument();
    expect(row.queryByText(/work\.example/)).not.toBeInTheDocument();
    const direct = within(table.getByRole('row', { name: /lan\.example/ }));
    expect(direct.queryByRole('button', { name: /^Ещё/ })).not.toBeInTheDocument();
    expect(direct.getByText('Всего 1 правило')).toBeInTheDocument();

    await user.click(overflow);
    const remaining = within(await screen.findByRole('dialog'));
    expect(remaining.getByText('hidden.example')).toBeInTheDocument();
    expect(remaining.queryByText('Work sites')).not.toBeInTheDocument();
    await user.keyboard('{Escape}');
    await waitFor(() => {
      expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
      expect(overflow).toHaveFocus();
    });
  });

  it('keeps default traffic separate from explicit rules to the same outbound', async () => {
    server.use(http.get(CONFIG_ENDPOINT.config(), () => HttpResponse.text(OVERVIEW_ROUTED_CONFIG)));
    const user = userEvent.setup();
    const system = { ...OUTBOUND_SYSTEM_FIXTURE, thermal: [] };
    RuntimeStore.getState().pushTraffic({ up: 8500, down: 43_400 });
    RuntimeStore.getState().pushSystem({
      ...system,
      outbounds: system.outbounds.map((entry) =>
        entry.tag === 'direct' ? { ...entry, final: { bytes: 7 * 1024 ** 2, rate: 128, origin: 'observed' } } : entry
      ),
    });
    const [sample] = CONNECTIONS_FIXTURE.connections;
    const direct = {
      ...sample,
      id: 'explicit',
      host: 'lan.example:443',
      chain: ['direct'],
      rule: 'domain=lan.example',
      action: 'route(direct)',
      final: false,
    };
    const final = { ...direct, id: 'fallback', host: 'fallback.example:443', rule: '', final: true };
    const secondFinal = { ...final, id: 'fallback-2' };
    const now = Date.now();
    ConnectionStore.getState().apply({ ...CONNECTIONS_FIXTURE, connections: [direct, final, secondFinal] }, now - 1000);
    ConnectionStore.getState().apply(
      {
        ...CONNECTIONS_FIXTURE,
        connections: [
          { ...direct, download: direct.download + 8 * 1024, upload: direct.upload + 3 * 1024 },
          { ...final, download: final.download + 2 * 1024, upload: final.upload + 1024 },
          secondFinal,
        ],
      },
      now
    );

    renderWithRouter(OverviewScreen);

    const table = within(await screen.findByRole('table', { name: OUTBOUND_TABLE }));
    const explicit = within(await table.findByRole('row', { name: /lan\.example/ }));
    const finalRow = table.getByRole('row', { name: /Всё остальное/ });
    expect(table.getAllByRole('row').at(-1)).toBe(finalRow);
    const fallback = within(finalRow);
    expect(explicit.getByText('20.0 МБ', WITHOUT_WORD_JOINERS)).toBeInTheDocument();
    expect(fallback.getByText('7.0 МБ', WITHOUT_WORD_JOINERS)).toBeInTheDocument();
    expect(explicit.getByText('1', { exact: true })).toBeInTheDocument();
    expect(fallback.getByText('2', { exact: true })).toBeInTheDocument();
    const destinations = within(screen.getByRole('region', { name: OPEN_DESTINATIONS }));
    expect(destinations.getByText('fallback.example')).toBeInTheDocument();
    expect(destinations.queryByText('lan.example')).not.toBeInTheDocument();

    const rateName = /Скорость выхода/;
    await user.click(explicit.getByRole('button', { name: rateName }));
    const explicitRate = within(await screen.findByRole('dialog', { name: rateName }));
    expect(explicitRate.getByText(/8\.0 кБ\/с/, WITHOUT_WORD_JOINERS)).toBeInTheDocument();
    expect(explicitRate.getByText(/3\.0 кБ\/с/, WITHOUT_WORD_JOINERS)).toBeInTheDocument();

    await user.keyboard('{Escape}');
    await waitFor(() => {
      expect(screen.queryByRole('dialog', { name: rateName })).not.toBeInTheDocument();
    });
    await user.click(fallback.getByRole('button', { name: rateName }));
    const fallbackRate = within(await screen.findByRole('dialog', { name: rateName }));
    expect(fallbackRate.getByText(/2\.0 кБ\/с/, WITHOUT_WORD_JOINERS)).toBeInTheDocument();
    expect(fallbackRate.getByText(/1\.0 кБ\/с/, WITHOUT_WORD_JOINERS)).toBeInTheDocument();
  });

  it.each([undefined, 'proxy'])(
    'uses an unconditional outbound rule as the effective fallback before route.final (%s)',
    async (final) => {
      const config = {
        outbounds: [
          { type: 'selector', tag: 'proxy', outbounds: ['server-a'] },
          { type: 'direct', tag: 'direct' },
        ],
        route: {
          rules: [
            { action: 'sniff' },
            { clash_mode: 'Global', outbound: 'proxy' },
            { domain: ['lan.example'], outbound: 'direct' },
            { outbound: 'direct' },
          ],
          final,
        },
      };
      server.use(http.get(CONFIG_ENDPOINT.config(), () => HttpResponse.text(JSON.stringify(config))));
      RuntimeStore.getState().pushTraffic({ up: 1000, down: 5000 });
      RuntimeStore.getState().pushSystem({ ...OUTBOUND_SYSTEM_FIXTURE, thermal: [] });

      const [sample] = CONNECTIONS_FIXTURE.connections;
      const direct = { ...sample, chain: ['direct'], action: 'route(direct)', final: false };
      ConnectionStore.getState().apply({
        ...CONNECTIONS_FIXTURE,
        connections: [
          { ...direct, rule: 'domain=lan.example', id: 'specific', host: 'lan.example:443' },
          { ...direct, rule: '', id: 'remaining-a', host: 'remaining.example:443' },
          { ...direct, rule: '', id: 'remaining-b', host: 'other.example:443', action: 'route(direct, options)' },
          { ...direct, rule: '', id: 'shadowed', host: 'shadowed.example:443', final: true },
        ],
      });
      renderWithRouter(OverviewScreen);

      const table = within(await screen.findByRole('table', { name: OUTBOUND_TABLE }));
      const finalRow = await table.findByRole('row', { name: /Всё остальное/ });
      expect(table.getAllByRole('row').at(-1)).toBe(finalRow);
      const fallback = within(finalRow);
      const specific = within(table.getByRole('row', { name: /lan\.example/ }));
      expect(fallback.getByText('direct', { exact: true })).toBeInTheDocument();
      expect(fallback.getByRole('cell', { name: /Соединения/ })).toHaveTextContent('2');
      expect(specific.getByText('Всего 1 правило')).toBeInTheDocument();
      expect(specific.getByRole('cell', { name: /Соединения/ })).toHaveTextContent('1');
      expect(fallback.queryByText('20.0 МБ', WITHOUT_WORD_JOINERS)).not.toBeInTheDocument();
      expect(specific.queryByText('20.0 МБ', WITHOUT_WORD_JOINERS)).not.toBeInTheDocument();

      const destinations = within(screen.getByRole('region', { name: OPEN_DESTINATIONS }));
      expect(destinations.getByText('remaining.example')).toBeInTheDocument();
      expect(destinations.getByText('other.example')).toBeInTheDocument();
      expect(destinations.queryByText('lan.example')).not.toBeInTheDocument();
      expect(destinations.queryByText('shadowed.example')).not.toBeInTheDocument();
    }
  );

  it('uses the first configured outbound for the default rule when route.final is absent', async () => {
    const config = JSON.stringify({
      outbounds: [
        { type: 'urltest', tag: 'proxy', outbounds: ['sub-eu/eu-reality'] },
        { type: 'direct', tag: 'direct' },
      ],
      route: {
        rules: [
          { domain: ['lan.example'], outbound: 'direct' },
          { domain: ['video.example'], outbound: 'proxy' },
        ],
      },
    });
    server.use(
      http.get(CONFIG_ENDPOINT.config(), () => HttpResponse.text(config)),
      http.get(PROXY_ENDPOINT.proxies(), () => HttpResponse.json(CLASH_PROXIES_FIXTURE))
    );
    RuntimeStore.getState().pushTraffic({ up: 8500, down: 43_400 });
    const system = { ...OUTBOUND_SYSTEM_FIXTURE, thermal: [] };
    RuntimeStore.getState().pushSystem({
      ...system,
      outbounds: system.outbounds.map((entry) =>
        entry.tag === 'proxy' ? { ...entry, final: { bytes: 7 * 1024 ** 2, rate: 128, origin: 'observed' } } : entry
      ),
    });

    renderWithRouter(OverviewScreen);

    const table = within(await screen.findByRole('table', { name: OUTBOUND_TABLE }));
    const fallback = within(await table.findByRole('row', { name: /Всё остальное/ }));
    const direct = within(table.getByRole('row', { name: /lan\.example/ }));
    const proxy = within(table.getByRole('row', { name: /video\.example/ }));
    expect(fallback.getByText('proxy', { exact: true })).toBeInTheDocument();
    expect(fallback.getByText('7.0 МБ', WITHOUT_WORD_JOINERS)).toBeInTheDocument();
    expect(direct.getByText('direct', { exact: true })).toBeInTheDocument();
    expect(direct.getByText('20.0 МБ', WITHOUT_WORD_JOINERS)).toBeInTheDocument();
    expect(proxy.getByText('30.0 МБ', WITHOUT_WORD_JOINERS)).toBeInTheDocument();
  });

  it('normalizes both shares when the core volume exceeds the internet volume', async () => {
    const { share } = OUTBOUND_SYSTEM_FIXTURE;
    RuntimeStore.getState().pushSystem({
      ...OUTBOUND_SYSTEM_FIXTURE,
      thermal: [],
      share: { ...share, link: share.split.proxy },
    });

    renderWithRouter(OverviewScreen);

    const shares = within(await screen.findByLabelText('Доли трафика'));
    expect(shares.getByText('30.0 МБ')).toBeInTheDocument();
    expect(shares.getByText('60%')).toBeInTheDocument();
    expect(shares.getByText('20.0 МБ')).toBeInTheDocument();
    expect(shares.getByText('40%')).toBeInTheDocument();
  });

  it('distinguishes a missing traffic snapshot from a snapshot with zero traffic', async () => {
    renderWithRouter(OverviewScreen);

    expect(await screen.findByText('Ждём первый снимок трафика')).toBeInTheDocument();
    expect(screen.queryByLabelText('Доли трафика')).not.toBeInTheDocument();

    act(() => {
      RuntimeStore.getState().pushSystem({
        ...SYSTEM_FIXTURE,
        thermal: [],
        share: { link: 0, proxy: 0, split: { proxy: 0, direct: 0, block: 0 }, seconds: 4 },
      });
    });

    expect(screen.getByText('Собираем данные с запуска демона')).toBeInTheDocument();
    const shares = within(screen.getByLabelText('Доли трафика'));
    expect(shares.getAllByText('0 Б')).toHaveLength(2);
    expect(shares.getAllByText('0%')).toHaveLength(2);
  });

  it('marks both zero and nonzero blocked counts as computed from the core log', async () => {
    const system = { ...OUTBOUND_SYSTEM_FIXTURE, thermal: [] };
    RuntimeStore.getState().pushSystem(system);

    renderWithRouter(OverviewScreen);

    const mark = await screen.findByRole('button', { name: 'Вычислено из журнала ядра' });
    const user = userEvent.setup();

    expect(screen.getByText('3', { selector: 'data' })).toBeInTheDocument();
    await user.click(mark);
    expect(screen.getByRole('dialog', { name: 'Вычислено из журнала ядра' })).toHaveTextContent(/с запуска демона/);

    act(() => {
      RuntimeStore.getState().pushSystem({ ...system, blocked: { ...system.blocked, count: 0 } });
    });

    expect(screen.getByText('0', { selector: 'data' })).toBeInTheDocument();
  });

  it('explains the log levels when the blocked count is unavailable', async () => {
    RuntimeStore.getState().pushSystem({
      ...OUTBOUND_SYSTEM_FIXTURE,
      thermal: [],
      blocked: {
        origin: 'computed',
        reject: { used: true, visible: false },
        block: { used: true, visible: true },
      },
    });

    renderWithRouter(OverviewScreen);

    const help = await screen.findByRole('button', { name: 'Почему число блокировок недоступно' });
    expect(screen.getByText('Недоступно', { exact: true })).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Вычислено из журнала ядра' })).not.toBeInTheDocument();

    await userEvent.setup().click(help);

    expect(screen.getByRole('dialog', { name: 'Почему число блокировок недоступно' })).toHaveTextContent(
      /log\.level.*reject.*debug.*block.*info.*Примените конфиг/
    );
  });

  it('does not show a partial blocked count even when earlier log lines are the only gap', async () => {
    RuntimeStore.getState().pushSystem({
      ...OUTBOUND_SYSTEM_FIXTURE,
      thermal: [],
      blocked: { ...OUTBOUND_SYSTEM_FIXTURE.blocked, incomplete: true, count: 7 },
    });

    renderWithRouter(OverviewScreen);

    expect(await screen.findByText('Недоступно', { exact: true })).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Вычислено из журнала ядра' })).not.toBeInTheDocument();
    await userEvent.setup().click(screen.getByRole('button', { name: 'Почему число блокировок недоступно' }));
    expect(screen.getByRole('dialog', { name: 'Почему число блокировок недоступно' })).toHaveTextContent(
      /Часть ранних записей журнала/
    );
  });

  // The first stream sample is zero: showing "0 B" would
  // lie that the process needs no memory.
  it('does not show a line for a zero memory sample', async () => {
    RuntimeStore.getState().pushMemory({ inuse: 0, oslimit: 0 });

    renderWithRouter(OverviewScreen);

    await userEvent.setup().click(await screen.findByText(HISTORY_DETAILS));
    expect(screen.queryByText('Память Go')).not.toBeInTheDocument();
  });

  it('shows Go memory when a non-empty sample arrived', async () => {
    RuntimeStore.getState().pushMemory({ inuse: 51_380_224, oslimit: 0 });

    renderWithRouter(OverviewScreen);

    await userEvent.setup().click(await screen.findByText(HISTORY_DETAILS));
    expect(await screen.findByText('49.0 МБ')).toBeVisible();
  });

  it('counts connections by the stream snapshot', async () => {
    ConnectionStore.getState().apply(makeConnectionsSnapshot(7));

    renderWithRouter(OverviewScreen);

    expect(await screen.findByText('7')).toBeInTheDocument();
  });

  it('names the peak of each direction in the traffic chart name', async () => {
    server.use(
      http.get(DAEMON_ENDPOINT.history(), () => HttpResponse.json({ ...TRAFFIC_HISTORY_FIXTURE, recent: [] }))
    );
    RuntimeStore.getState().pushTraffic({ up: 500, down: 20_000 });
    RuntimeStore.getState().pushTraffic({ up: 1000, down: 100_000 });

    renderWithRouter(OverviewScreen);

    expect(
      await screen.findByRole('figure', {
        name: (name) => stripWordJoiners(name) === 'Трафик за минуту: скачивание до 97.7 кБ/с, отправка до 1000 Б/с',
      })
    ).toBeInTheDocument();
  });

  it('ranks open devices and default destinations by volume and limits both lists', async () => {
    const [sample] = CONNECTIONS_FIXTURE.connections;
    const fallback = { ...sample, chain: ['direct'], rule: '', final: true, upload: 0 };
    const connections = Array.from({ length: 8 }, (_, index) => ({
      ...fallback,
      id: String(index),
      host: `dest-${index}.example:443`,
      source: index === 7 ? '192.168.1.60' : `192.168.1.${index + 10}`,
      download: (index + 1) * 1024 ** 2,
    }));
    ConnectionStore.getState().apply({
      ...CONNECTIONS_FIXTURE,
      connections: [
        ...connections,
        { ...connections[7], id: 'same-device', host: 'dest-7.example:80', download: 0, upload: 1024 ** 2 },
        { ...connections[6], id: 'second-device', host: 'dest-7.example:443', download: 0 },
      ],
    });

    renderWithRouter(OverviewScreen);

    const section = within(await screen.findByRole('region', { name: OPEN_NOW }));
    expect(section.getByText('По объёму · Вычислено по текущему снимку')).toBeInTheDocument();
    const devices = within(section.getByRole('region', { name: OPEN_DEVICES }));
    expect(await devices.findByRole('link', { name: 'Устройство: Ноутбук' })).toHaveAttribute(
      'href',
      '/devices?device=192.168.1.60'
    );
    const deviceRows = devices.getAllByRole('listitem');
    expect(deviceRows).toHaveLength(5);
    expect(deviceRows[0]).toHaveTextContent('Ноутбук');
    expect(deviceRows[0]).toHaveTextContent('2 соединения');
    expect(within(deviceRows[0]).getByText('9.0 МБ')).toBeInTheDocument();
    expect(deviceRows[4]).toHaveTextContent('192.168.1.13');
    expect(within(deviceRows[4]).queryByRole('link')).not.toBeInTheDocument();
    expect(devices.getByText('и ещё 3 устройства')).toBeInTheDocument();

    const destinations = within(section.getByRole('region', { name: OPEN_DESTINATIONS }));
    await destinations.findByText('dest-7.example');
    const destinationRows = destinations.getAllByRole('listitem');
    expect(destinationRows).toHaveLength(6);
    expect(destinationRows[0]).toHaveTextContent('dest-7.example');
    expect(destinationRows[0]).toHaveTextContent('2 устройства');
    expect(within(destinationRows[0]).getByText('9.0 МБ')).toBeInTheDocument();
    expect(destinationRows[5]).toHaveTextContent('dest-2.example');
    expect(destinationRows[5]).toHaveTextContent('192.168.1.12');
  });

  it('reads the current Connections snapshot and clears both cards when it becomes empty', async () => {
    const [sample] = CONNECTIONS_FIXTURE.connections;
    const row = { ...sample, host: 'last-open.example:443', source: '192.168.1.60', chain: ['direct'], final: true };

    renderWithRouter(OverviewScreen);

    const destinations = await screen.findByRole('region', { name: OPEN_DESTINATIONS, busy: true });
    const devices = screen.getByRole('region', { name: OPEN_DEVICES, busy: true });
    expect(screen.queryByText(OPEN_EMPTY)).not.toBeInTheDocument();

    act(() => {
      ConnectionStore.getState().apply({ ...CONNECTIONS_FIXTURE, connections: [row] });
    });
    expect(await within(destinations).findByText('last-open.example')).toBeInTheDocument();
    expect(within(destinations).getByRole('listitem')).toHaveTextContent('Устройство: Ноутбук');
    expect(within(devices).getByText('1 соединение')).toBeInTheDocument();

    act(() => {
      ConnectionStore.getState().apply(makeConnectionsSnapshot(0));
    });
    expect(within(destinations).getByText(OPEN_EMPTY)).toBeInTheDocument();
    expect(within(devices).getByText(OPEN_EMPTY)).toBeInTheDocument();
    expect(destinations).toHaveAttribute('aria-busy', 'false');
    expect(devices).toHaveAttribute('aria-busy', 'false');
  });

  it('keeps devices visible when no open connection matched the default rule', async () => {
    const [sample] = CONNECTIONS_FIXTURE.connections;
    const row = { ...sample, chain: ['direct'], action: 'route(direct)', rule: 'domain=lan.example', final: false };
    server.use(http.get(CONFIG_ENDPOINT.config(), () => HttpResponse.text(OVERVIEW_ROUTED_CONFIG)));
    ConnectionStore.getState().apply({ ...CONNECTIONS_FIXTURE, connections: [row] });

    renderWithRouter(OverviewScreen);

    const destinations = within(await screen.findByRole('region', { name: OPEN_DESTINATIONS }));
    const devices = within(screen.getByRole('region', { name: OPEN_DEVICES }));
    expect(await destinations.findByText('Нет открытых соединений по правилу по умолчанию')).toBeInTheDocument();
    expect(devices.getByText('1 соединение')).toBeInTheDocument();
    expect(destinations.queryByText(OPEN_EMPTY)).not.toBeInTheDocument();
  });

  it('shows unavailable activity when the daemon connection is lost even after a snapshot', async () => {
    ConnectionStore.getState().apply(CONNECTIONS_FIXTURE);
    const { queryClient } = renderWithRouter(OverviewScreen);

    const devices = await screen.findByRole('region', { name: OPEN_DEVICES, busy: false });
    expect(await within(devices).findByText('Ноутбук')).toBeInTheDocument();
    server.use(http.get(DAEMON_ENDPOINT.status(), () => HttpResponse.error()));

    await act(async () => {
      await queryClient.refetchQueries({ queryKey: DAEMON_QUERY.status() });
    });

    expect(await within(devices).findByText('Нет данных: потеряна связь с демоном.')).toBeInTheDocument();
    expect(within(devices).queryByRole('list')).not.toBeInTheDocument();
    const destinations = screen.getByRole('region', { name: OPEN_DESTINATIONS, busy: false });
    expect(within(destinations).getByText('Нет данных: потеряна связь с демоном.')).toBeInTheDocument();
  });

  it('uses only the current core run for outbound latency and distinguishes an unavailable check', async () => {
    const tag = 'standalone';
    const recent = [{ at: CHECKED_AT, delay_ms: 55 }];
    const current = { at: '2026-09-10T19:30:00Z', delay_ms: 120 };
    const requested = vi.fn<() => void>();
    let checked = false;
    let restarted = false;
    let available = true;
    const automatic = { at: '2026-09-10T19:32:00Z', delay_ms: 80 };
    const runtime = { ...SYSTEM_FIXTURE, thermal: [], singbox: { pid: 5872, rss: 85_913_600 } };
    RuntimeStore.getState().pushSystem(runtime);
    RuntimeStore.getState().pushTraffic({ up: 1000, down: 5000 });
    server.use(
      http.get(CONFIG_ENDPOINT.config(), () =>
        HttpResponse.text(
          JSON.stringify({
            outbounds: [
              { type: 'direct', tag: 'direct' },
              { type: 'vless', tag },
            ],
            route: { rules: [{ domain: ['standalone.example'], outbound: tag }], final: 'direct' },
          })
        )
      ),
      http.get(PROXY_ENDPOINT.proxies(), () =>
        HttpResponse.json({
          proxies: {
            direct: CLASH_PROXIES_FIXTURE.proxies.direct,
            [tag]: { name: tag, type: 'VLESS', udp: true, history: [{ time: CHECKED_AT, delay: restarted ? 80 : 70 }] },
          },
        })
      ),
      http.get(PROXY_ENDPOINT.latency(), () =>
        HttpResponse.json({
          available,
          servers: [
            {
              tag,
              recent: [...recent, ...(checked ? [current] : []), ...(restarted ? [automatic] : [])],
              hourly: [],
              usual_ms: 55,
              computed_usual_ms: 55,
              ...(checked && !restarted ? { current, level: 'above_norm' } : { level: 'no_measurement' }),
              origin: 'computed',
            },
          ],
        })
      ),
      http.get(PROXY_ENDPOINT.proxyDelay(tag), () => {
        requested();
        checked = true;

        return HttpResponse.json({ delay: current.delay_ms, time: current.at });
      })
    );
    const user = userEvent.setup();

    renderWithRouter(OverviewScreen);

    const table = within(await screen.findByRole('table', { name: OUTBOUND_TABLE }));
    const row = within(await table.findByRole('row', { name: /standalone\.example/ }));
    const check = await screen.findByRole('button', { name: 'Проверить standalone', description: /standalone/ });
    expect(row.getByText('Нет замера')).toBeInTheDocument();
    expect(row.queryByText('70 мс')).not.toBeInTheDocument();
    expect(requested).not.toHaveBeenCalled();

    await user.click(check);
    expect(await row.findByText('120 мс', WITHOUT_WORD_JOINERS)).toBeInTheDocument();
    expect(row.getByText('Выше нормы')).toBeInTheDocument();
    expect(row.queryByText('Нет замера')).not.toBeInTheDocument();
    expect(screen.queryByRole('heading', { name: 'Задержка серверов' })).not.toBeInTheDocument();

    restarted = true;
    act(() => {
      RuntimeStore.getState().pushSystem({ ...runtime, singbox: { ...runtime.singbox, pid: 5873 } });
    });

    expect(await row.findByText('Нет замера')).toBeInTheDocument();
    expect(row.queryByText('Выше нормы')).not.toBeInTheDocument();
    expect(row.queryByText('120 мс', WITHOUT_WORD_JOINERS)).not.toBeInTheDocument();
    expect(row.queryByText('80 мс', WITHOUT_WORD_JOINERS)).not.toBeInTheDocument();

    available = false;
    act(() => {
      RuntimeStore.getState().pushSystem({ ...runtime, singbox: { ...runtime.singbox, pid: 5874 } });
    });

    expect(await row.findByRole('cell', { name: /Задержка.*Нет данных/ })).toBeInTheDocument();
    expect(
      screen.queryByRole('button', { name: 'Проверить standalone', description: /standalone/ })
    ).not.toBeInTheDocument();
    expect(requested).toHaveBeenCalledTimes(1);
  });

  it('shows router, core and daemon readings from their respective sources in one section', async () => {
    const coreVersion = '1.14.3-extended-2.7.3+dev.very-long-build-identifier';
    serveStatus(undefined, coreVersion);
    RuntimeStore.getState().pushSystem({
      ...SYSTEM_FIXTURE,
      thermal: [
        { name: 'board', celsius: 36 },
        { name: 'cpu-thermal', celsius: 42.5 },
      ],
    });
    RuntimeStore.setState({ uplink: { rx: 2048, tx: 1024 } });

    const user = userEvent.setup();
    renderWithRouter(OverviewScreen);

    const readings = within(await screen.findByRole('region', { name: READINGS }));
    expect(await readings.findByText(coreVersion)).toBeVisible();
    expect(readings.getByText('sing-box-extended')).toBeVisible();
    expect(readings.getByText('0.49 · 4 ядра')).toBeVisible();
    expect(readings.getByText('352.7 МБ из 7.8 ГБ')).toBeVisible();
    expect(readings.getByText('42.5 °C · cpu-thermal')).toBeVisible();
    expect(readings.getByText('18 ч')).toBeVisible();
    expect(readings.getByText('pppoe-wan')).toBeVisible();
    expect(readings.getByText('Скачивание 2.0 кБ/с, отправка 1.0 кБ/с', WITHOUT_WORD_JOINERS)).toBeVisible();
    expect(readings.getByText('81.9 МБ')).toBeVisible();
    expect(await readings.findByText('2 д')).toBeVisible();
    expect(readings.getByText('dev')).toBeVisible();
    expect(readings.getByText('12.0 МБ')).toBeVisible();
    expect(screen.getByText('Ядро: скачивание')).toBeVisible();

    await user.click(readings.getByText('Технические подробности'));
    expect(readings.getByText('5872')).toBeVisible();
    expect(readings.getByText('38')).toBeVisible();
  });

  it.each([
    [ACL_MODE.All, true, false, 'Все устройства'],
    [ACL_MODE.Listed, true, true, 'Выбранные устройства'],
    [ACL_MODE.All, false, true, 'Выключен'],
    ['new-mode', true, false, 'Неизвестно'],
  ])(
    'shows configured interception %s (enabled: %s, applied: %s) separately from observed rules',
    async (aclMode, enabled, applied, label) => {
      server.use(
        http.get(DATAPLANE_ENDPOINT.dataplane(), () =>
          HttpResponse.json({
            ...DATAPLANE_FIXTURE,
            model: { ...DATAPLANE_FIXTURE.model, acl_mode: aclMode, enabled },
            applied,
          })
        )
      );

      renderWithRouter(OverviewScreen);

      const readings = within(await screen.findByRole('region', { name: READINGS }));
      expect(await readings.findByText(label)).toBeVisible();
      expect(readings.getByText('Настроенный перехват')).toBeVisible();
      expect(
        await readings.findByText(
          applied
            ? 'При последней проверке найдены правила перехвата'
            : 'При последней проверке правила перехвата не найдены'
        )
      ).toBeVisible();
    }
  );

  it.each([
    [{ thermal: [] }, 'Температура'],
    [{ uplink: undefined }, 'Интернет-подключение'],
    [{ singbox: undefined }, 'PID'],
  ])('omits only readings from a missing source (%j, %s)', async (missing, label) => {
    RuntimeStore.getState().pushSystem({
      ...SYSTEM_FIXTURE,
      thermal: [{ name: 'cpu-thermal', celsius: 42.5 }],
      ...missing,
    });

    renderWithRouter(OverviewScreen);

    const readings = within(await screen.findByRole('region', { name: READINGS }));
    expect(await readings.findByText('sing-box-extended')).toBeVisible();
    expect(readings.queryByText(label)).not.toBeInTheDocument();
    expect(readings.getByText('0.49 · 4 ядра')).toBeVisible();
    expect(readings.getByText('12.0 МБ')).toBeVisible();
    expect(readings.getByText('18 ч')).toBeVisible();
  });

  it('keeps router and daemon readings live when the core is stopped', async () => {
    server.use(http.get(DAEMON_ENDPOINT.service(), () => HttpResponse.json(SERVICE_FAILED_FIXTURE)));
    RuntimeStore.getState().pushSystem({ ...SYSTEM_FIXTURE, thermal: [] });

    const user = userEvent.setup();
    renderWithRouter(OverviewScreen);

    await screen.findByRole('heading', { name: /Ядро остановлено. Правила маршрутизации/ });
    const readings = within(screen.getByRole('region', { name: READINGS }));
    expect(readings.getByText('0.49 · 4 ядра')).toBeVisible();
    expect(readings.queryByText('PID')).not.toBeInTheDocument();
    expect(readings.queryByText('2 д')).not.toBeInTheDocument();
    expect(await readings.findByText('sing-box-extended')).toBeVisible();

    act(() => {
      RuntimeStore.getState().pushSystem({
        ...SYSTEM_FIXTURE,
        thermal: [],
        singbox: undefined,
        load: { ...SYSTEM_FIXTURE.load, one: 0.83 },
        daemon: { ...SYSTEM_FIXTURE.daemon, goroutines: 49 },
      });
    });

    expect(readings.getByText('0.83 · 4 ядра')).toBeVisible();
    await user.click(readings.getByText('Технические подробности'));
    expect(readings.getByText('49')).toBeVisible();
    expect(readings.queryByText(STALE_READINGS)).not.toBeInTheDocument();
  });

  it('keeps the last router, core and daemon readings during an outage and updates on recovery', async () => {
    const user = userEvent.setup();
    RuntimeStore.getState().pushSystem({ ...SYSTEM_FIXTURE, thermal: [] });
    const { queryClient } = renderWithRouter(OverviewScreen);

    const readings = within(await screen.findByRole('region', { name: READINGS }));
    expect(await readings.findByText('Выбранные устройства')).toBeVisible();
    server.use(http.get(DAEMON_ENDPOINT.status(), () => HttpResponse.error()));

    await act(async () => {
      await queryClient.refetchQueries({ queryKey: DAEMON_QUERY.status() });
    });

    expect(await readings.findByText(STALE_READINGS)).toBeVisible();
    expect(readings.getByText('0.49 · 4 ядра')).toBeVisible();
    expect(readings.getByText('12.0 МБ')).toBeVisible();
    await user.click(readings.getByText('Технические подробности'));
    expect(readings.getByText('5872')).toBeVisible();
    expect(readings.getByText('Выбранные устройства')).toBeVisible();

    server.use(http.get(DAEMON_ENDPOINT.status(), () => HttpResponse.json(DAEMON_STATUS_FIXTURE)));
    await act(async () => {
      RuntimeStore.getState().pushSystem({
        ...SYSTEM_FIXTURE,
        thermal: [],
        load: { ...SYSTEM_FIXTURE.load, one: 0.75 },
      });
      await queryClient.refetchQueries({ queryKey: DAEMON_QUERY.status() });
    });

    expect(await readings.findByText('0.75 · 4 ядра')).toBeVisible();
    expect(readings.queryByText(STALE_READINGS)).not.toBeInTheDocument();
  });

  it('shows unavailable readings before the first snapshot and fetches interception after reconnecting', async () => {
    server.use(
      http.get(DAEMON_ENDPOINT.status(), () => HttpResponse.error()),
      http.get(DATAPLANE_ENDPOINT.dataplane(), () => HttpResponse.error())
    );
    const { queryClient } = renderWithRouter(OverviewScreen);

    const readings = within(await screen.findByRole('region', { name: READINGS }));
    expect(await readings.findByText('Показания роутера недоступны')).toBeVisible();
    expect(readings.queryByRole('heading', { name: 'Роутер' })).not.toBeInTheDocument();
    expect(readings.queryByText('0.49 · 4 ядра')).not.toBeInTheDocument();
    expect(readings.getByText('Неизвестно')).toBeVisible();

    server.use(
      http.get(DAEMON_ENDPOINT.status(), () => HttpResponse.json(DAEMON_STATUS_FIXTURE)),
      http.get(DATAPLANE_ENDPOINT.dataplane(), () => HttpResponse.json(DATAPLANE_FIXTURE))
    );
    await act(async () => {
      RuntimeStore.getState().pushSystem({ ...SYSTEM_FIXTURE, thermal: [] });
      await queryClient.refetchQueries({ queryKey: DAEMON_QUERY.status() });
    });

    expect(await readings.findByText('Выбранные устройства')).toBeVisible();
    expect(readings.getByText('0.49 · 4 ядра')).toBeVisible();
    expect(readings.queryByText('Показания роутера недоступны')).not.toBeInTheDocument();
  });

  // A leak and overheating show over hours of work, not over a minute of the tab: the series
  // come from the daemon history and name their window and range.
  it('shows sing-box memory and board readings together for the whole daemon history window', async () => {
    RuntimeStore.getState().pushSystem({ ...SYSTEM_FIXTURE, thermal: [{ name: 'cpu-thermal', celsius: 42.5 }] });

    renderWithRouter(OverviewScreen);

    await userEvent.setup().click(await screen.findByText(HISTORY_DETAILS));
    expect(await screen.findByRole('img', { name: 'Память процесса ядра за время работы демона' })).toBeVisible();
    expect(screen.getByText('Память роутера')).toBeVisible();
    expect(screen.getByText('Память ядра')).toBeVisible();
    expect(screen.getByText('Память демона')).toBeVisible();
    expect(screen.getAllByText(/^за 13 мин · от /)).toHaveLength(5);
  });

  // The panel is not always open: a minute of traffic accumulates at the daemon, and the chart
  // opens full, not from the moment the tab was opened.
  it('draws traffic and connection charts with the daemon minute before the first stream frame', async () => {
    renderWithRouter(OverviewScreen);

    expect(await screen.findByRole('figure', { name: /Трафик за минуту/ })).toBeInTheDocument();
    expect(await screen.findByRole('img', { name: 'Открытые соединения за минуту' })).toBeInTheDocument();
    expect(RuntimeStore.getState().traffic).toHaveLength(60);
    expect(ConnectionStore.getState().history).toHaveLength(60);
  });

  it('shows the outbound label and each step of a nested choice on separate lines', async () => {
    server.use(
      http.get(CONFIG_ENDPOINT.config(), () => HttpResponse.text(OVERVIEW_ROUTED_CONFIG)),
      http.get(PROXY_ENDPOINT.proxies(), () => HttpResponse.json(CLASH_PROXIES_FIXTURE)),
      http.get(PROXY_ENDPOINT.outbounds(), () =>
        HttpResponse.json({
          'us-fallback': { label: 'Work traffic' },
          us: { label: 'America' },
          [OVERVIEW_ACTIVE_SERVER]: { label: 'Home server' },
        })
      )
    );
    RuntimeStore.getState().pushTraffic({ up: 8500, down: 43_400 });
    RuntimeStore.getState().pushSystem({ ...OUTBOUND_SYSTEM_FIXTURE, thermal: [] });

    renderWithRouter(OverviewScreen);

    const table = within(await screen.findByRole('table', { name: OUTBOUND_TABLE }));
    const row = within(await table.findByRole('row', { name: /Work traffic/ }));
    const path = row.getByRole('cell', { name: /^Прокси: Work traffic/ });
    const details = within(path);
    expect(path).toHaveTextContent(/Work traffic\s*us-fallback/);
    expect(details.getByText('us-fallback', { exact: true })).toHaveClass('font-mono');
    expect(details.getByText(/выбор вручную/i)).toBeInTheDocument();
    expect(details.getByText(/Выбрана/i)).toBeInTheDocument();
    expect(details.getByText('America', { exact: true })).toBeInTheDocument();
    expect(details.getByRole('link', { name: 'Прокси: America' })).toHaveAttribute('href', '/proxies?highlight=us');
    expect(details.getByRole('link', { name: 'Прокси: Home server' })).toHaveAttribute(
      'href',
      '/proxies?highlight=sub-us%2Fus-reality'
    );
    expect(details.getByText(/В работе/i)).toBeInTheDocument();
    expect(path).toHaveTextContent(/Home server\s*sub-us\/us-reality/);
    expect(details.getByText(OVERVIEW_ACTIVE_SERVER, { exact: true })).toHaveClass('font-mono');
    expect(path).not.toHaveTextContent(/[→›]/);
  });

  it('replaces the row dash with a fresh delay after a check from Needs attention', async () => {
    let checked = false;
    server.use(
      http.get(CONFIG_ENDPOINT.config(), () => HttpResponse.text(OVERVIEW_ROUTED_CONFIG)),
      http.get(PROXY_ENDPOINT.proxies(), () => HttpResponse.json(CLASH_PROXIES_FIXTURE)),
      http.get(PROXY_ENDPOINT.latency(), () => {
        const current = { at: '2026-09-10T19:30:00Z', delay_ms: 123 };
        return HttpResponse.json({
          servers: [
            {
              tag: OVERVIEW_ACTIVE_SERVER,
              recent: [{ at: CHECKED_AT, delay_ms: 609 }, ...(checked ? [current] : [])],
              hourly: [],
              ...(checked ? { current, level: 'within_norm' } : { level: 'no_measurement' }),
              origin: 'computed',
            },
          ],
        });
      }),
      http.get(PROXY_ENDPOINT.proxyDelay(OVERVIEW_ACTIVE_SERVER), () => {
        checked = true;
        return HttpResponse.json({ delay: 123, time: '2026-09-10T19:30:00Z' });
      })
    );
    RuntimeStore.getState().pushTraffic({ up: 8500, down: 43_400 });
    RuntimeStore.getState().pushSystem({ ...OUTBOUND_SYSTEM_FIXTURE, thermal: [] });
    const user = userEvent.setup();

    renderWithRouter(OverviewScreen);

    const table = within(await screen.findByRole('table', { name: OUTBOUND_TABLE }));
    const row = within(await table.findByRole('row', { name: /В работе.*sub-us\/us-reality/i }));
    const needsAttention = within(await screen.findByRole('region', { name: /Требует внимания/ }));
    expect(within(screen.getByRole('banner')).getByRole('status')).toHaveTextContent(/^Ядро работает$/);
    const check = await needsAttention.findByRole('button', {
      name: `Проверить ${OVERVIEW_ACTIVE_SERVER}`,
      description: /sub-us\/us-reality/,
    });
    const latency = within(row.getByRole('cell', { name: /Задержка.*Нет замера/ }));
    expect(latency.getByText('—')).toBeInTheDocument();
    expect(latency.queryByRole('button')).not.toBeInTheDocument();
    expect(latency.queryByText('609 мс', WITHOUT_WORD_JOINERS)).not.toBeInTheDocument();
    expect(checked).toBe(false);

    await user.click(check);

    expect(await row.findByText('123 мс', WITHOUT_WORD_JOINERS)).toBeInTheDocument();
    expect(row.queryByText('Нет замера')).not.toBeInTheDocument();
    expect(row.queryByText(/Норма/i)).not.toBeInTheDocument();
    const announcement = screen.getByRole('status', { name: 'Результат действия' });
    await waitFor(() => {
      expect(announcement).toHaveTextContent('Задержка обновлена');
    });
  });

  it('reports no answer in the outbound row without showing a stale norm', async () => {
    server.use(
      http.get(CONFIG_ENDPOINT.config(), () => HttpResponse.text(OVERVIEW_ROUTED_CONFIG)),
      http.get(PROXY_ENDPOINT.proxies(), () => HttpResponse.json(CLASH_PROXIES_FIXTURE)),
      http.get(PROXY_ENDPOINT.latency(), () =>
        HttpResponse.json({
          servers: [
            {
              tag: OVERVIEW_ACTIVE_SERVER,
              recent: [],
              hourly: [],
              current: { at: CHECKED_AT },
              usual_ms: 609,
              computed_usual_ms: 609,
              level: 'no_answer',
              origin: 'computed',
            },
          ],
        })
      )
    );
    RuntimeStore.getState().pushTraffic({ up: 8500, down: 43_400 });
    RuntimeStore.getState().pushSystem({ ...OUTBOUND_SYSTEM_FIXTURE, thermal: [] });

    renderWithRouter(OverviewScreen);

    const table = within(await screen.findByRole('table', { name: OUTBOUND_TABLE }));
    const row = within(await table.findByRole('row', { name: /Work sites/ }));
    expect(await row.findByText('Нет ответа')).toBeInTheDocument();
    expect(row.queryByText(/609 мс/, WITHOUT_WORD_JOINERS)).not.toBeInTheDocument();
  });

  it('shows a partial group failure alongside a measured server above its norm', async () => {
    server.use(
      http.get(CONFIG_ENDPOINT.config(), () => HttpResponse.text(OVERVIEW_ROUTED_CONFIG)),
      http.get(PROXY_ENDPOINT.proxies(), () => HttpResponse.json(CLASH_PROXIES_FIXTURE)),
      http.get(PROXY_ENDPOINT.latency(), () =>
        HttpResponse.json({
          servers: [
            {
              tag: 'sub-eu/eu-reality',
              recent: [],
              hourly: [],
              current: { at: CHECKED_AT, delay_ms: 780 },
              usual_ms: 143,
              computed_usual_ms: 143,
              level: 'above_norm',
              origin: 'computed',
            },
            ...['sub-eu/eu-xhttp', 'sub-nl/nl-xhttp'].map((tag) => ({
              tag,
              recent: [],
              hourly: [],
              current: { at: CHECKED_AT },
              level: 'no_answer',
              origin: 'computed',
            })),
          ],
        })
      )
    );
    RuntimeStore.getState().pushTraffic({ up: 8500, down: 43_400 });
    RuntimeStore.getState().pushSystem({ ...OUTBOUND_SYSTEM_FIXTURE, thermal: [] });

    renderWithRouter(OverviewScreen);

    const table = within(await screen.findByRole('table', { name: OUTBOUND_TABLE }));
    const row = within(await table.findByRole('row', { name: /video\.example/ }));
    expect(await row.findByText('Не ответили: 2 из 4')).toBeInTheDocument();
    expect(row.queryByText('Остальные доступны')).not.toBeInTheDocument();
    expect(row.getByText('780 мс', WITHOUT_WORD_JOINERS)).toBeInTheDocument();
    expect(row.getByText('Норма 143 мс', WITHOUT_WORD_JOINERS)).toBeInTheDocument();
    expect(row.queryByText('Нет ответа')).not.toBeInTheDocument();
  });

  // The verdict answers the question the screen is opened for, and stands in the header.
  it('before the first runtime data says it is waiting for it', async () => {
    renderWithRouter(OverviewScreen);

    expect(await screen.findByText('Ждём данные от ядра')).toBeInTheDocument();
  });

  // The daemon serves `stopped` also when procd simply did not answer: such a response
  // is marked with a reason code, and it cannot be taken for a stop.
  it('does not pass an unread service state off as "not running"', async () => {
    server.use(http.get(DAEMON_ENDPOINT.service(), () => HttpResponse.json(SERVICE_UNREAD_FIXTURE)));
    RuntimeStore.getState().pushTraffic({ up: 8500, down: 43_400 });

    renderWithRouter(OverviewScreen);

    expect(await screen.findByText('Всё работает')).toBeInTheDocument();
    expect(screen.queryByText('Ядро не работает')).not.toBeInTheDocument();
  });

  it('names a confirmed service crash as the verdict', async () => {
    server.use(http.get(DAEMON_ENDPOINT.service(), () => HttpResponse.json(SERVICE_FAILED_FIXTURE)));
    RuntimeStore.getState().pushTraffic({ up: 8500, down: 43_400 });

    renderWithRouter(OverviewScreen);

    expect(await screen.findByText('Ядро не работает')).toBeInTheDocument();
  });

  // The stream is closed while the runtime screens are not open. A frame from a previous
  // connection says nothing about the liveness of the new one.
  it('after returning to the screen waits for the first data, not declares the stream stalled', async () => {
    RuntimeStore.getState().pushTraffic({ up: 8500, down: 43_400 });
    RuntimeStore.getState().closeStream();

    renderWithRouter(OverviewScreen);

    expect(await screen.findByText('Ждём данные от ядра')).toBeInTheDocument();
    expect(screen.queryByText('Нет данных от ядра')).not.toBeInTheDocument();
  });

  // Traffic stalling while device snapshots are live means sing-box is silent, not the link:
  // the snapshots are sent by the daemon itself.
  it('traffic stalled while device snapshots go: an alarm about sing-box and a link to the logs', async () => {
    RuntimeStore.getState().pushTraffic({ up: 8500, down: 43_400 });
    RuntimeStore.getState().pushSystem({ ...SYSTEM_FIXTURE, thermal: [{ name: 'cpu-thermal', celsius: 42.5 }] });
    RuntimeStore.setState({ sampledAt: Date.now() - STALE_MS });

    renderWithRouter(OverviewScreen);

    expect(await screen.findByText('Нет данных от ядра')).toBeInTheDocument();
    expect(screen.getByRole('link', { name: 'Открыть логи' })).toHaveAttribute('href', '/logs');
  });

  // Both traffic and device snapshots stalled: the panel link to the daemon broke,
  // that says nothing about the router itself.
  it('both streams stalled: neutrally says there is no link to the daemon', async () => {
    RuntimeStore.getState().pushTraffic({ up: 8500, down: 43_400 });
    RuntimeStore.setState({ sampledAt: Date.now() - STALE_MS });

    renderWithRouter(OverviewScreen);

    expect(await screen.findByText('Нет связи с демоном')).toBeInTheDocument();
    expect(screen.queryByText('Нет данных от ядра')).not.toBeInTheDocument();
    // Without the daemon link the silence is not the core's: blocks do not blame it.
    expect(screen.queryByText('Данные от ядра не поступают.')).not.toBeInTheDocument();
  });

  it('with the service stopped advises where to look for the cause', async () => {
    server.use(http.get(DAEMON_ENDPOINT.service(), () => HttpResponse.json(SERVICE_FAILED_FIXTURE)));
    RuntimeStore.getState().pushTraffic({ up: 8500, down: 43_400 });

    renderWithRouter(OverviewScreen);

    await screen.findByRole('heading', { name: 'Ядро остановлено. Правила маршрутизации не применяются.' });
    const stopped = within(screen.getByRole('region', { name: /Ядро остановлено/ }));
    expect(stopped.getByRole('link', { name: 'Открыть журнал ядра' })).toHaveAttribute('href', '/logs');
  });

  it('keeps the sole Start in the service card when history becomes unavailable', async () => {
    const working = 'a'.repeat(64);
    let available = true;
    server.use(
      http.get(DAEMON_ENDPOINT.service(), () => HttpResponse.json(SERVICE_FAILED_FIXTURE)),
      http.get(CONFIG_ENDPOINT.versions(), () =>
        available
          ? HttpResponse.json({
              current_sum: 'b'.repeat(64),
              last_running_sum: working,
              versions: [{ id: 6, size: 419, saved_at: 0, sum: working }],
            })
          : new HttpResponse(null, { status: 503 })
      )
    );
    const { queryClient } = renderWithRouter(OverviewScreen);
    expect(await screen.findByRole('button', { name: 'Вернуть версию 6 и запустить' })).toBeVisible();

    available = false;
    await act(async () => {
      await queryClient.refetchQueries({ queryKey: CONFIG_QUERY.history() });
    });

    const start = await screen.findByRole('button', { name: 'Запустить' });
    expect(start).toHaveClass('bg-primary');
    expect(screen.getByRole('region', { name: 'Состояние системы' })).toContainElement(start);
    expect(screen.queryByText(/Последняя рабочая версия/)).not.toBeInTheDocument();
    expect(screen.queryByRole('button', { name: /Вернуть версию/ })).not.toBeInTheDocument();
  });

  it('shows a rejected restore and lets the user retry from Overview', async () => {
    const working = 'd'.repeat(64);
    const restore = vi
      .fn<() => Response>()
      .mockReturnValueOnce(
        HttpResponse.json(
          {
            code: 'check_failed',
            message: 'Rejected',
            details: { stderr: 'unknown outbound', stdout: '', exit_code: 1 },
          },
          { status: 422 }
        )
      )
      .mockReturnValueOnce(HttpResponse.json({ id: 'retry', phase: 'applying', window: 0 }, { status: 202 }));
    server.use(
      http.get(DAEMON_ENDPOINT.service(), () => HttpResponse.json(SERVICE_FAILED_FIXTURE)),
      http.get(CONFIG_ENDPOINT.versions(), () =>
        HttpResponse.json({
          current_sum: 'c'.repeat(64),
          last_running_sum: working,
          versions: [{ id: 4, sum: working, saved_at: 0, size: 32 }],
        })
      ),
      http.post(CONFIG_ENDPOINT.versionRestore(4), restore)
    );
    renderWithRouter(OverviewScreen);

    const button = await screen.findByRole('button', { name: 'Вернуть версию 4 и запустить' });
    await userEvent.click(button);
    expect(await screen.findByText('unknown outbound')).toBeVisible();
    expect(restore).toHaveBeenCalledOnce();

    await userEvent.click(button);
    await waitFor(() => {
      expect(restore).toHaveBeenCalledTimes(2);
      expect(screen.queryByText('unknown outbound')).not.toBeInTheDocument();
      expect(button).toHaveAttribute('aria-disabled', 'true');
    });
  });

  it.each([
    ['transaction', 'Последний откат конфигурации завершился ошибкой.'],
    ['dataplane_transaction', 'Последний откат настроек перехвата завершился ошибкой.'],
  ])('shows the rollback transaction reason verbatim inside closed error details for %s', async (field, label) => {
    const reason = 'restore config: cannot start\n  details: router output';
    server.use(
      http.get(DAEMON_ENDPOINT.service(), () => HttpResponse.json({ ...SERVICE_FAILED_FIXTURE, status: 'stopped' })),
      http.get(DAEMON_ENDPOINT.status(), () =>
        HttpResponse.json({
          ...DAEMON_STATUS_FIXTURE,
          [field]: { id: 'apply-9', phase: 'failed', window: 0, reason_code: 'rollback_failed', reason },
        })
      )
    );
    renderWithRouter(OverviewScreen);

    expect(await screen.findByText(label)).toBeVisible();
    const error = screen.getByText(reason, { normalizer: (text) => text });
    expect(error).not.toBeVisible();
    await userEvent.click(screen.getByText('Текст ошибки'));
    expect(error).toBeVisible();
    expect(error).toHaveTextContent(reason, { normalizeWhitespace: false });
    expect(screen.queryByText(/provider sub-nl not found/)).not.toBeInTheDocument();
  });

  describe('without core data', () => {
    const STOPPED = 'Ядро не запущено, данных нет.';
    const SILENT = 'Данные от ядра не поступают.';
    const CORE_CARDS = ['Открытые соединения', OPEN_DESTINATIONS, OPEN_DEVICES];

    async function card(title: string) {
      // oxlint-disable-next-line testing-library/no-node-access -- a summary card has no role of its own, its heading is the only handle
      const element = (await screen.findByRole('heading', { name: title })).closest('[data-slot="card"]');

      if (!(element instanceof HTMLElement)) {
        throw new Error(`no card titled ${title}`);
      }

      return within(element);
    }

    function rateTile(label: string) {
      return within(screen.getByRole('list', { name: 'Скорость' }))
        .getAllByRole('listitem')
        .find((item) => within(item).queryByText(label) !== null);
    }

    afterEach(() => {
      vi.useRealTimers();
    });

    // A stopped core sends no traffic and no connections: a skeleton there would wait forever.
    it('with the core stopped says there is no data instead of loading, daemon readings stay', async () => {
      server.use(http.get(DAEMON_ENDPOINT.service(), () => HttpResponse.json(SERVICE_FAILED_FIXTURE)));
      RuntimeStore.getState().pushSystem({ ...SYSTEM_FIXTURE, thermal: [{ name: 'cpu-thermal', celsius: 42.5 }] });
      ConnectionStore.getState().apply(CONNECTIONS_FIXTURE);

      renderWithRouter(OverviewScreen);

      expect(await (await card('Передано через ядро')).findByText(STOPPED)).toBeInTheDocument();

      for (const title of CORE_CARDS) {
        const readings = await card(title);
        expect(readings.getByText('—')).toHaveAttribute('aria-hidden', 'true');
        expect(readings.getByText(STOPPED)).toHaveClass('sr-only');
      }
      expect(screen.getByRole('region', { name: OPEN_DEVICES, busy: false })).not.toHaveTextContent('Ноутбук');

      const down = rateTile('Ядро: скачивание');

      expect(down?.textContent).toBe('Ядро: скачивание—нет данных');
      expect(within(down ?? document.body).getByText('—')).toHaveAttribute('aria-hidden', 'true');
      expect(within(screen.getByLabelText('Доли трафика')).getByText('30.0 МБ')).toBeInTheDocument();
      const traffic = within(screen.getByRole('region', { name: 'Куда ушёл трафик' }));
      expect(traffic.getByText('Данные ядра до остановки')).toBeInTheDocument();
      expect(
        within(traffic.getByRole('group', { name: 'Доли трафика' })).getByText(
          'Новые данные о трафике через ядро появятся после запуска.'
        )
      ).toBeInTheDocument();
      expect(screen.queryByRole('figure', { name: /Трафик за минуту/ })).not.toBeInTheDocument();
      expect(screen.queryByRole('heading', { name: 'Задержка серверов' })).not.toBeInTheDocument();
    });

    // The action is named once, in the header, by what the user sees on screen.
    it('shows the stopped verdict in the header and one start action in the card', async () => {
      server.use(http.get(DAEMON_ENDPOINT.service(), () => HttpResponse.json(SERVICE_FAILED_FIXTURE)));

      renderWithRouter(OverviewScreen);

      await screen.findByRole('heading', { name: 'Ядро остановлено. Правила маршрутизации не применяются.' });
      const status = within(await screen.findByRole('region', { name: 'Состояние системы' }));
      expect(await status.findByRole('button', { name: 'Запустить' })).toBeInTheDocument();
      expect(screen.getAllByRole('button', { name: 'Запустить' })).toHaveLength(1);
      expect(screen.queryByRole('button', { name: 'Остановить' })).not.toBeInTheDocument();
      expect(screen.queryByRole('button', { name: 'Перезапустить ядро' })).not.toBeInTheDocument();
      expect(within(screen.getByRole('banner')).getByRole('status')).toHaveTextContent('Ядро не работает');
    });

    it('replaces outbound rows with the stopped core status', async () => {
      server.use(
        ...proxyHandlers,
        http.get(CONFIG_ENDPOINT.config(), () => HttpResponse.text(OVERVIEW_ROUTED_CONFIG)),
        http.get(DAEMON_ENDPOINT.service(), () => HttpResponse.json(SERVICE_FAILED_FIXTURE))
      );
      RuntimeStore.getState().pushTraffic({ up: 8500, down: 43_400 });
      RuntimeStore.getState().pushSystem({ ...OUTBOUND_SYSTEM_FIXTURE, thermal: [] });

      renderWithRouter(OverviewScreen);

      const section = within(await screen.findByRole('region', { name: OUTBOUND_TABLE }));
      expect(await section.findByText('Ядро не запущено')).toHaveClass('sr-only');
      expect(section.getByText('—')).toBeVisible();
      expect(section.queryByRole('table')).not.toBeInTheDocument();
    });

    it('past the drop threshold without a first frame stops loading and says no data comes from the core', async () => {
      vi.useFakeTimers({ toFake: ['Date', 'setInterval', 'clearInterval'] });
      RuntimeStore.getState().pushSystem({ ...SYSTEM_FIXTURE, thermal: [{ name: 'cpu-thermal', celsius: 42.5 }] });

      renderWithRouter(OverviewScreen);

      expect(await screen.findByText('Ждём данные от ядра')).toBeInTheDocument();
      expect(screen.queryByText(SILENT)).not.toBeInTheDocument();
      expect(screen.queryByText(OPEN_EMPTY)).not.toBeInTheDocument();

      await act(async () => {
        await vi.advanceTimersByTimeAsync(STALE_MS);
      });

      for (const title of [...CORE_CARDS, 'Передано через ядро']) {
        expect((await card(title)).getByText(SILENT)).toBeInTheDocument();
      }

      expect(within(screen.getByRole('list', { name: 'Скорость' })).getAllByText('—')).toHaveLength(2);
    });

    it('stops waiting for connections even when traffic frames keep arriving', async () => {
      vi.useFakeTimers({ toFake: ['Date', 'setInterval', 'clearInterval'] });
      RuntimeStore.getState().pushTraffic({ up: 8500, down: 43_400 });

      renderWithRouter(OverviewScreen);

      const devices = await screen.findByRole('region', { name: OPEN_DEVICES, busy: true });
      const destinations = screen.getByRole('region', { name: OPEN_DESTINATIONS, busy: true });

      await act(async () => {
        await vi.advanceTimersByTimeAsync(STALE_MS / 2);
        RuntimeStore.getState().pushTraffic({ up: 8500, down: 43_400 });
        await vi.advanceTimersByTimeAsync(STALE_MS / 2);
      });

      expect(within(devices).getByText(SILENT)).toBeInTheDocument();
      expect(within(destinations).getByText(SILENT)).toBeInTheDocument();
      expect(devices).toHaveAttribute('aria-busy', 'false');
      expect(destinations).toHaveAttribute('aria-busy', 'false');
    });

    // The header says no data comes from the core: the tiles must not keep the last frame as current.
    it('with the core silent after frames does not show the last numbers as current', async () => {
      RuntimeStore.getState().pushTraffic({ up: 8500, down: 43_400 });
      RuntimeStore.getState().pushSystem({ ...SYSTEM_FIXTURE, thermal: [{ name: 'cpu-thermal', celsius: 42.5 }] });
      RuntimeStore.setState({ sampledAt: Date.now() - STALE_MS });
      ConnectionStore.getState().apply(makeConnectionsSnapshot(7));
      ConnectionStore.setState({ sampledAt: Date.now() - STALE_MS });

      renderWithRouter(OverviewScreen);

      expect(await screen.findByText('Нет данных от ядра')).toBeInTheDocument();
      expect((await card('Открытые соединения')).getByText(SILENT)).toBeInTheDocument();
      expect((await card(OPEN_DEVICES)).getByText(SILENT)).toBeInTheDocument();
      expect(screen.queryByText('7')).not.toBeInTheDocument();
      expect(rateTile('Ядро: скачивание')?.textContent).toBe('Ядро: скачивание—нет данных');
      expect(screen.queryByText('42.4 кБ/с', WITHOUT_WORD_JOINERS)).not.toBeInTheDocument();
    });

    // The last frames of a stopped core would read as current speed and connections.
    it('with the core stopped after frames does not show the last numbers as current', async () => {
      server.use(http.get(DAEMON_ENDPOINT.service(), () => HttpResponse.json(SERVICE_FAILED_FIXTURE)));
      RuntimeStore.getState().pushTraffic({ up: 8500, down: 43_400 });
      RuntimeStore.getState().pushMemory({ inuse: 51_380_224, oslimit: 0 });
      ConnectionStore.getState().apply(makeConnectionsSnapshot(7));

      renderWithRouter(OverviewScreen);

      expect(await (await card('Открытые соединения')).findByText(STOPPED)).toBeInTheDocument();

      for (const title of [...CORE_CARDS, 'Передано через ядро']) {
        expect((await card(title)).getByText(STOPPED)).toBeInTheDocument();
      }

      expect(screen.queryByText('42.4 кБ/с', WITHOUT_WORD_JOINERS)).not.toBeInTheDocument();
      expect(screen.queryByText('7')).not.toBeInTheDocument();
      expect(screen.queryByText('Память Go')).not.toBeInTheDocument();
      expect(screen.queryByRole('img', { name: 'Открытые соединения за минуту' })).not.toBeInTheDocument();
    });

    // Frames from before the stop describe the previous run, and the time spent stopped is not a silent core.
    it('after the core is started waits for its first frame anew', async () => {
      vi.useFakeTimers({ toFake: ['Date', 'setInterval', 'clearInterval'] });

      let state = SERVICE_FAILED_FIXTURE;

      server.use(
        http.get(DAEMON_ENDPOINT.service(), () => HttpResponse.json(state)),
        http.post(DAEMON_ENDPOINT.serviceAction(':action'), () => {
          state = SERVICE_RUNNING_FIXTURE;

          return HttpResponse.json(state);
        })
      );
      RuntimeStore.getState().pushTraffic({ up: 8500, down: 43_400 });
      ConnectionStore.getState().apply(makeConnectionsSnapshot(7));

      const user = userEvent.setup({ advanceTimers: vi.advanceTimersByTime });

      renderWithRouter(OverviewScreen);

      await (await card('Открытые соединения')).findByText(STOPPED);
      await act(async () => {
        await vi.advanceTimersByTimeAsync(STALE_MS);
      });
      await user.click(screen.getByRole('button', { name: 'Запустить' }));

      expect(await screen.findByText('Ядро запускается: числа появятся через несколько секунд.')).toBeInTheDocument();

      const tiles = within(screen.getByRole('list', { name: 'Скорость' }));

      expect(tiles.queryByText('—')).not.toBeInTheDocument();
      expect(tiles.queryByText('42.4 кБ/с', WITHOUT_WORD_JOINERS)).not.toBeInTheDocument();
      expect(screen.queryByText(SILENT)).not.toBeInTheDocument();
      expect(screen.queryByText(STOPPED)).not.toBeInTheDocument();
      expect(screen.queryByText(OPEN_EMPTY)).not.toBeInTheDocument();
      expect(screen.queryByText('7')).not.toBeInTheDocument();

      await act(async () => {
        await vi.advanceTimersByTimeAsync(STALE_MS);
      });

      expect((await card('Открытые соединения')).getByText(SILENT)).toBeInTheDocument();
    });
  });

  // The closed ones are accumulated by the tab, not the daemon: zero right after opening is the start
  // of the count, and the label says so the same way as with a non-zero counter.
  it('labels closed connections with the count since the tab was opened, also at zero', async () => {
    ConnectionStore.getState().apply(CONNECTIONS_FIXTURE);

    renderWithRouter(OverviewScreen);

    expect(await screen.findByText('закрыто с открытия вкладки: 0')).toBeInTheDocument();
  });

  it('shows the routing mode labelled by where its rules lead when the config has clash_mode rules', async () => {
    const modeConfig = JSON.stringify({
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
    server.use(http.get(CONFIG_ENDPOINT.config(), () => HttpResponse.text(modeConfig)));
    renderWithRouter(OverviewScreen);

    expect(await screen.findByRole('combobox', { name: 'Режим маршрутизации: по правилам' })).toBeInTheDocument();
    expect(screen.queryByText('Rule')).not.toBeInTheDocument();
  });

  it('labels non-Rule modes by their outbound target', async () => {
    const modeConfig = JSON.stringify({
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
    server.use(
      http.get(CONFIG_ENDPOINT.config(), () => HttpResponse.text(modeConfig)),
      http.get(DAEMON_ENDPOINT.clashConfigs(), () => HttpResponse.json({ ...CLASH_CONFIGS_FIXTURE, mode: 'Global' }))
    );

    renderWithRouter(OverviewScreen);

    expect(
      await screen.findByRole('combobox', { name: 'Режим маршрутизации: весь трафик через прокси «proxy»' })
    ).toBeInTheDocument();
  });

  it('hides the mode switch in the Overview header when the config has no clash_mode rules', async () => {
    RuntimeStore.getState().pushTraffic({ up: 8500, down: 43_400 });
    renderWithRouter(OverviewScreen);

    expect(await screen.findByRole('button', { name: 'Управление' })).toBeInTheDocument();
    expect(screen.queryByRole('combobox', { name: /Режим маршрутизации/ })).not.toBeInTheDocument();
  });

  it('the config path is taken from the daemon: it is set by launch flags, not by the panel', async () => {
    serveStatus('/srv/sing-box/router.json');

    renderWithRouter(OverviewScreen);

    await userEvent.setup().click(await screen.findByText(HISTORY_DETAILS));
    expect(await screen.findByText('/srv/sing-box/router.json')).toBeVisible();
  });

  it('a daemon without this field does not leave the screen without a path', async () => {
    renderWithRouter(OverviewScreen);

    await userEvent.setup().click(await screen.findByText(HISTORY_DETAILS));
    expect(await screen.findByText('/etc/sing-box/config.json')).toBeVisible();
  });

  it('on a matching version there is no warning', async () => {
    renderWithRouter(OverviewScreen);

    expect(await screen.findByText('sing-box-extended')).toBeVisible();
    expect(screen.queryByRole('alert')).not.toBeInTheDocument();
  });
});

const narrowListeners = new Set<(event: { matches: boolean }) => void>();

describe('overview screen on a phone', () => {
  beforeEach(() => {
    ConnectionStore.getState().reset();
    RuntimeStore.getState().reset();
    serveStatus();
    narrowListeners.clear();
    vi.stubGlobal('matchMedia', function matchNarrowQuery(media: string) {
      return {
        matches: true,
        media,
        addEventListener: (_type: string, listener: (event: { matches: boolean }) => void) => {
          narrowListeners.add(listener);
        },
        removeEventListener: (_type: string, listener: (event: { matches: boolean }) => void) => {
          narrowListeners.delete(listener);
        },
      };
    });
  });

  afterEach(() => {
    vi.unstubAllGlobals();
  });

  it('shows the readings when the screen gets wide', async () => {
    RuntimeStore.getState().pushSystem({ ...SYSTEM_FIXTURE, thermal: [{ name: 'cpu-thermal', celsius: 42.5 }] });
    renderWithRouter(OverviewScreen);

    await screen.findByRole('button', { name: READINGS });

    act(() => {
      for (const listener of narrowListeners) {
        listener({ matches: false });
      }
    });

    expect(screen.queryByRole('button', { name: READINGS })).not.toBeInTheDocument();
    expect(screen.getByRole('heading', { name: 'Роутер' })).toBeInTheDocument();
  });

  it('folds all readings under one heading on a phone and opens them with the keyboard', async () => {
    const user = userEvent.setup();

    RuntimeStore.getState().pushSystem({ ...SYSTEM_FIXTURE, thermal: [{ name: 'cpu-thermal', celsius: 42.5 }] });
    renderWithRouter(OverviewScreen);

    const device = await screen.findByRole('button', { name: READINGS });

    expect(device).toHaveAttribute('aria-expanded', 'false');
    expect(screen.queryByRole('heading', { name: 'Роутер' })).not.toBeInTheDocument();
    expect(screen.queryByRole('heading', { name: 'Демон metaboxd' })).not.toBeInTheDocument();
    expect(screen.getByRole('heading', { name: 'Куда ушёл трафик' })).toBeInTheDocument();

    device.focus();
    await user.keyboard('{Enter}');

    expect(device).toHaveAttribute('aria-expanded', 'true');
    expect(screen.getByRole('heading', { name: 'Роутер' })).toBeInTheDocument();
  });
});
