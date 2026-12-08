import { worker } from '@test/browserWorker';
import { renderWithRouter } from '@test/renderWithRouter';
import { WITHOUT_WORD_JOINERS } from '@test/wordJoiner';
import { act, screen, waitFor, within } from '@testing-library/react';
import i18next from 'i18next';
import { http, HttpResponse } from 'msw';
import { beforeEach, describe, expect, it } from 'vitest';
import { page, userEvent } from 'vitest/browser';

import { CONFIG_ENDPOINT } from '@entities/Config';
import { ConnectionStore } from '@entities/Connection';
import { CONNECTIONS_FIXTURE } from '@entities/Connection/__tests__/Connection.fixture';
import { DAEMON_ENDPOINT, DAEMON_QUERY, RuntimeStore, SCHEMA_VERSION } from '@entities/Daemon';
import {
  CLASH_CONFIGS_FIXTURE,
  DAEMON_STATUS_FIXTURE,
  OUTBOUND_SYSTEM_FIXTURE,
  SERVICE_FAILED_FIXTURE,
  SERVICE_RUNNING_FIXTURE,
  SYSTEM_FIXTURE,
  TRAFFIC_HISTORY_FIXTURE,
} from '@entities/Daemon/__tests__/Daemon.fixture';
import { createDataplaneMock } from '@entities/Dataplane/__tests__/Dataplane.handlers';
import { createDeviceHandlers } from '@entities/Device/__tests__/Device.handlers';
import { PROXY_ENDPOINT, PROXY_QUERY } from '@entities/Proxy';
import { CHECKED_AT, CLASH_PROXIES_FIXTURE } from '@entities/Proxy/__tests__/Proxy.fixture';
import { DaemonModeBanner, DaemonModeStore } from '@features/Daemon/DaemonMode';

import { OVERVIEW_NS } from '../i18n/Overview.namespace.generated';
import { OVERVIEW_ROUTED_CONFIG } from './Overview.fixture';
import { OverviewScreen } from './OverviewScreen';

const MINIMAL_CONFIG = JSON.stringify({ outbounds: [{ type: 'direct', tag: 'direct' }] }, null, 2);

function rateSparkline(trigger: HTMLElement) {
  // oxlint-disable-next-line testing-library/no-node-access -- the decorative SVG has no accessible role.
  return trigger.querySelector('svg');
}

function serveStatus() {
  worker.use(
    http.get(CONFIG_ENDPOINT.versions(), () => HttpResponse.json({ versions: [] })),
    http.get(DAEMON_ENDPOINT.status(), () =>
      HttpResponse.json({
        ...DAEMON_STATUS_FIXTURE,
        core: { ...DAEMON_STATUS_FIXTURE.core, version: SCHEMA_VERSION },
      })
    ),
    http.get(DAEMON_ENDPOINT.clashConfigs(), () => HttpResponse.json(CLASH_CONFIGS_FIXTURE)),
    http.get(DAEMON_ENDPOINT.service(), () => HttpResponse.json(SERVICE_RUNNING_FIXTURE)),
    http.get(PROXY_ENDPOINT.outbounds(), () => HttpResponse.json({})),
    http.get(PROXY_ENDPOINT.latency(), () => HttpResponse.json({ servers: [] })),
    http.get(PROXY_ENDPOINT.proxies(), () => HttpResponse.json({ proxies: {} })),
    http.get(DAEMON_ENDPOINT.history(), () => HttpResponse.json(TRAFFIC_HISTORY_FIXTURE)),
    http.get(CONFIG_ENDPOINT.config(), () => HttpResponse.text(MINIMAL_CONFIG)),
    ...createDataplaneMock().handlers,
    ...createDeviceHandlers()
  );
}

describe('overview screen picked with the mouse', () => {
  beforeEach(() => {
    ConnectionStore.getState().reset();
    RuntimeStore.getState().reset();
    DaemonModeStore.getState().clearSwitched();
    serveStatus();
  });

  it.each([
    { width: 1440, theme: 'dark', proven: true },
    { width: 375, theme: 'dark', proven: true },
    { width: 1440, theme: 'light', proven: false },
    { width: 375, theme: 'light', proven: false },
  ])(
    'aligns header controls, describes direct mode, and restores rules with header focus at $width px ($theme, proven: $proven)',
    async ({ width, theme, proven }) => {
      await page.viewport(width, 900);
      const root = document.documentElement;
      const previousDark = root.classList.contains('dark');
      root.classList.toggle('dark', theme === 'dark');
      const patches: unknown[] = [];
      let mode = CLASH_CONFIGS_FIXTURE.mode;
      const config = JSON.stringify({
        outbounds: [{ type: 'direct', tag: 'direct' }],
        route: {
          rules: [{ clash_mode: 'Direct', outbound: 'direct', ...(!proven && { domain_suffix: ['example.com'] }) }],
        },
      });
      worker.use(
        http.get(CONFIG_ENDPOINT.config(), () => HttpResponse.text(config)),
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

      try {
        renderWithRouter(() => (
          <>
            <DaemonModeBanner />
            <OverviewScreen />
          </>
        ));

        const switcher = await screen.findByRole('combobox', { name: 'Режим маршрутизации: по правилам' });
        const control = screen.getByRole('button', { name: 'Управление' });
        const switcherBox = switcher.getBoundingClientRect();
        const controlBox = control.getBoundingClientRect();
        expect(Math.abs(switcherBox.height - controlBox.height)).toBeLessThanOrEqual(1);
        expect(width !== 1440 || switcherBox.right < controlBox.left).toBe(true);

        await userEvent.click(control);
        await userEvent.click(await screen.findByRole('menuitem', { name: 'Перезапустить ядро' }));
        await screen.findByRole('alertdialog', { name: 'Перезапустить ядро?' });
        await userEvent.keyboard('{Escape}');
        await waitFor(() => {
          expect(screen.queryByRole('alertdialog', { name: 'Перезапустить ядро?' })).not.toBeInTheDocument();
          expect(control).toHaveFocus();
        });

        await userEvent.click(switcher);
        await userEvent.click(
          await screen.findByRole('option', { name: proven ? 'весь трафик напрямую' : 'напрямую' })
        );

        const restore = await screen.findByRole('button', { name: 'Вернуть «по правилам»' });
        const provenText = 'Правила маршрутизации отключены. Весь трафик идёт напрямую.';
        const description = proven ? provenText : /Режим .*использует правила с условиями/;
        expect(screen.getByText(description)).toBeVisible();
        expect(screen.queryByText(provenText) !== null).toBe(proven);
        await userEvent.click(restore);
        await waitFor(() => {
          expect(patches).toEqual([{ mode: 'Direct' }, { mode: 'Rule' }]);
          expect(screen.queryByRole('button', { name: 'Вернуть «по правилам»' })).not.toBeInTheDocument();
          expect(screen.getByRole('combobox', { name: 'Режим маршрутизации: по правилам' })).toHaveFocus();
        });
      } finally {
        root.classList.toggle('dark', previousDark);
      }
    }
  );

  it.each([
    { width: 1440, failed: false },
    { width: 375, failed: false },
    { width: 1440, failed: true },
    { width: 375, failed: true },
  ])(
    'shows the stopped core actions and restores focus after starting at $width px (failed: $failed)',
    async ({ width, failed }) => {
      await page.viewport(width, 900);
      let service = failed ? SERVICE_FAILED_FIXTURE : { ...SERVICE_RUNNING_FIXTURE, status: 'stopped', managed: false };
      const posts: string[] = [];
      const working = 'b'.repeat(64);
      const current = failed ? 'a'.repeat(64) : working;
      worker.use(
        http.get(CONFIG_ENDPOINT.versions(), () =>
          HttpResponse.json({
            current_sum: current,
            last_running_sum: working,
            current_lists_sum: 'other lists',
            versions: [
              { id: 98, sum: 'c'.repeat(64), size: 64, saved_at: 123 },
              { id: 17, sum: working, size: 81, saved_at: 101, lists_sum: 'saved lists' },
            ],
          })
        ),
        http.get(DAEMON_ENDPOINT.service(), () => HttpResponse.json(service)),
        http.post(CONFIG_ENDPOINT.versionRestore(17), ({ request }) => {
          posts.push(new URL(request.url).pathname);
          return HttpResponse.json({ id: 'restore-17', phase: 'applying', window: 0 }, { status: 202 });
        }),
        http.post(DAEMON_ENDPOINT.serviceAction('start'), ({ request }) => {
          posts.push(new URL(request.url).pathname);
          service = SERVICE_RUNNING_FIXTURE;
          return HttpResponse.json(service);
        })
      );
      RuntimeStore.getState().pushSystem({ ...OUTBOUND_SYSTEM_FIXTURE, thermal: [] });

      const { queryClient } = renderWithRouter(OverviewScreen);

      const stoppedTitle = 'Ядро остановлено. Правила маршрутизации не применяются.';
      const block = within(await screen.findByRole('region', { name: stoppedTitle }));
      expect(await block.findByText('Последняя рабочая версия — 17.')).toBeVisible();
      const card = within(screen.getByRole('region', { name: 'Состояние системы' }));
      const start = card.getByRole('button', { name: failed ? 'Запустить текущую версию' : 'Запустить' });
      expect(start).toHaveClass(failed ? 'border-border' : 'bg-primary');
      expect(screen.queryByRole('button', { name: 'Остановить' })).not.toBeInTheDocument();
      expect(screen.queryByRole('button', { name: 'Перезапустить ядро' })).not.toBeInTheDocument();
      expect(block.getByRole('link', { name: 'Открыть журнал ядра' })).toHaveAttribute('href', '/logs');
      expect(
        block.getByText(failed ? 'Ядро завершилось с ошибкой.' : 'Запустите ядро, чтобы снова применять правила.')
      ).toBeVisible();
      const error = block.queryByText(/provider sub-nl not found/);
      const details = block.queryByText('Текст ошибки');
      expect(details !== null).toBe(failed);
      expect(error?.checkVisibility() ?? false).toBe(false);
      if (details !== null) await userEvent.click(details);
      expect(error?.checkVisibility() ?? false).toBe(failed);

      const primary = failed ? block.getByRole('button', { name: 'Вернуть версию 17 и запустить' }) : start;
      expect(primary).toHaveClass('bg-primary');
      primary.focus();
      await userEvent.keyboard('{Enter}');
      await waitFor(() => {
        expect(posts).toEqual([failed ? CONFIG_ENDPOINT.versionRestore(17) : DAEMON_ENDPOINT.serviceAction('start')]);
      });
      if (failed) {
        await userEvent.keyboard('{Enter}');
        // The service stream reports the running core after the daemon accepts the restore.
        service = SERVICE_RUNNING_FIXTURE;
        await act(async () => {
          await queryClient.refetchQueries({ queryKey: DAEMON_QUERY.service() });
        });
      }
      await waitFor(() => {
        expect(screen.queryByRole('heading', { name: stoppedTitle })).not.toBeInTheDocument();
        expect(screen.getByRole('heading', { name: 'Обзор', level: 1 })).toHaveFocus();
      });
      expect(posts).toHaveLength(1);
    }
  );
});

describe('outbound rows on a phone', () => {
  beforeEach(async () => {
    ConnectionStore.getState().reset();
    RuntimeStore.getState().reset();
    serveStatus();
    await page.viewport(375, 812);
  });

  it.each([
    { language: 'en', theme: 'light', title: 'Outbounds and rules', volume: '30.0 MB', minutes: '10 min' },
    { language: 'en', theme: 'dark', title: 'Outbounds and rules', volume: '30.0 MB', minutes: '10 min' },
    { language: 'ru', theme: 'light', title: 'Выходы и правила', volume: '30.0 МБ', minutes: '10 мин' },
    { language: 'ru', theme: 'dark', title: 'Выходы и правила', volume: '30.0 МБ', minutes: '10 мин' },
  ])(
    'stacks the outbound, rules and readings without horizontal overflow at 375 px ($language, $theme)',
    async ({ language, theme, title, volume, minutes }) => {
      const serverTag = 'subscription-with-a-long-tag/'.repeat(7);
      const serverLabel = 'VeryLongServerNameWithoutSpaces'.repeat(2);
      const proxies = {
        ...CLASH_PROXIES_FIXTURE.proxies,
        proxy: { ...CLASH_PROXIES_FIXTURE.proxies.proxy, now: serverTag, all: [serverTag] },
        [serverTag]: { ...CLASH_PROXIES_FIXTURE.proxies['sub-eu/eu-reality'], name: serverTag },
      };
      worker.use(
        http.get(CONFIG_ENDPOINT.config(), () => HttpResponse.text(OVERVIEW_ROUTED_CONFIG)),
        http.get(PROXY_ENDPOINT.proxies(), () => HttpResponse.json({ proxies })),
        http.get(PROXY_ENDPOINT.outbounds(), () =>
          HttpResponse.json({
            proxy: { label: 'VeryLongOutboundLabel'.repeat(3) },
            [serverTag]: { label: serverLabel },
          })
        )
      );
      RuntimeStore.getState().pushTraffic({ up: 8500, down: 43_400 });
      RuntimeStore.getState().pushSystem({ ...OUTBOUND_SYSTEM_FIXTURE, thermal: [] });
      const root = document.documentElement;
      const previousDark = root.classList.contains('dark');
      const previousLanguage = i18next.language;
      root.classList.toggle('dark', theme === 'dark');
      await i18next.changeLanguage(language);

      try {
        renderWithRouter(OverviewScreen);

        const table = await screen.findByRole('table', { name: title });
        const row = within(await within(table).findByRole('row', { name: /video\.example/ }));
        const server = await row.findByText(serverLabel, { exact: true });
        const rules = row.getByText(/video\.example/);
        const amount = row.getByText(volume);

        expect(server).toBeVisible();
        const [firstCell] = row.getAllByRole('cell');
        expect(within(firstCell).getByText(serverLabel, { exact: true })).toBeVisible();
        expect(server.getBoundingClientRect().bottom).toBeLessThan(rules.getBoundingClientRect().top);
        expect(rules.getBoundingClientRect().bottom).toBeLessThan(amount.getBoundingClientRect().top);
        expect(row.getByText(new RegExp(minutes))).toBeVisible();
        expect(table.scrollWidth).toBe(table.clientWidth);
        expect(root.scrollWidth).toBe(375);
      } finally {
        root.classList.toggle('dark', previousDark);
        await i18next.changeLanguage(previousLanguage);
      }
    }
  );

  it('keeps long rule previews and large readings inside the card at 320 px and 200% text size', async () => {
    await page.viewport(320, 900);
    const longDomain = 'streaming-assets-for-the-european-subscription.example';
    const config = OVERVIEW_ROUTED_CONFIG.replace('docs.example', longDomain);
    const system = { ...OUTBOUND_SYSTEM_FIXTURE, thermal: [] };
    worker.use(
      http.get(CONFIG_ENDPOINT.config(), () => HttpResponse.text(config)),
      http.get(PROXY_ENDPOINT.proxies(), () => HttpResponse.json(CLASH_PROXIES_FIXTURE))
    );
    RuntimeStore.getState().pushTraffic({ up: 8500, down: 43_400 });
    RuntimeStore.getState().pushSystem({
      ...system,
      outbounds: system.outbounds.map((entry) =>
        entry.tag === 'proxy' ? { ...entry, bytes: entry.bytes * 1024 ** 2 } : entry
      ),
    });

    renderWithRouter(OverviewScreen);

    const table = await screen.findByRole('table', { name: 'Выходы и правила' });
    const rules = within(await within(table).findByRole('row', { name: /Work sites/ }));
    const count = rules.getByText('Всего 4 правила');
    const overflow = rules.getByRole('button', { name: /Ещё 1 правило/i });
    expect(count.getBoundingClientRect().top).toBeGreaterThanOrEqual(overflow.getBoundingClientRect().bottom);
    expect(rules.getByText(longDomain)).toBeVisible();

    const root = document.documentElement;
    const previousFontSize = root.style.fontSize;
    root.style.fontSize = '200%';
    try {
      const traffic = within(await within(table).findByRole('row', { name: /video\.example/ }));
      expect(traffic.getByText('30.0 ТБ', WITHOUT_WORD_JOINERS)).toBeVisible();
      expect(table.scrollWidth).toBe(table.clientWidth);
      expect(rules.getByText(longDomain)).toBeVisible();
    } finally {
      root.style.fontSize = previousFontSize;
    }
  });
});

describe('outbound row telemetry in the browser', () => {
  beforeEach(() => {
    ConnectionStore.getState().reset();
    RuntimeStore.getState().reset();
    serveStatus();
  });

  it('draws an all-zero speed history for an open connection without per-outbound daemon telemetry', async () => {
    await page.viewport(1440, 900);
    worker.use(http.get(CONFIG_ENDPOINT.config(), () => HttpResponse.text(OVERVIEW_ROUTED_CONFIG)));
    const snapshot = { ...CONNECTIONS_FIXTURE, connections: [CONNECTIONS_FIXTURE.connections[1]] };
    const system = { ...SYSTEM_FIXTURE, thermal: [] };
    ConnectionStore.getState().apply(snapshot);
    RuntimeStore.getState().pushTraffic({ up: 0, down: 0 });
    RuntimeStore.getState().pushSystem(system);
    renderWithRouter(OverviewScreen);

    const table = within(await screen.findByRole('table', { name: 'Выходы и правила' }));
    const row = within(await table.findByRole('row', { name: /video\.example/ }));
    const rate = await row.findByRole('button', { name: /Скорость выхода proxy/ });
    act(() => {
      ConnectionStore.getState().apply(snapshot);
      RuntimeStore.getState().pushSystem({ ...system });
    });
    await waitFor(() => {
      expect(rateSparkline(rate)).toBeVisible();
    });
    expect(within(rate).getByText('0 Б/с', WITHOUT_WORD_JOINERS)).toBeInTheDocument();
  });

  it.each([1440, 375])('shows separate group failure and above-norm warnings at %s px', async (width) => {
    await page.viewport(width, 900);
    const config = OVERVIEW_ROUTED_CONFIG.replaceAll('"outbound": "us-fallback"', '"outbound": "us"');
    let peerReplied = true;
    const checked: string[] = [];
    const failed = 'sub-eu/eu-xhttp';
    const slow = 'sub-us/us-reality';
    const tags = ['sub-eu/eu-reality', failed, 'sub-nl/nl-reality', 'sub-nl/nl-xhttp', slow, 'sub-us/us-xhttp'];

    worker.use(
      http.get(PROXY_ENDPOINT.proxyDelay('*'), ({ request }) => {
        checked.push(new URL(request.url).pathname);
        return HttpResponse.json({ delay: 143 });
      }),
      http.get(CONFIG_ENDPOINT.config(), () => HttpResponse.text(config)),
      http.get(PROXY_ENDPOINT.proxies(), () => HttpResponse.json(CLASH_PROXIES_FIXTURE)),
      http.get(PROXY_ENDPOINT.latency(), () =>
        HttpResponse.json({
          servers: tags.map((tag) => {
            let level = 'within_norm';
            if (tag === failed && !peerReplied) level = 'no_answer';
            else if (tag === slow && !peerReplied) level = 'above_norm';

            return {
              tag,
              recent: [],
              hourly: [],
              current:
                tag === failed && !peerReplied
                  ? { at: CHECKED_AT }
                  : { at: CHECKED_AT, delay_ms: level === 'above_norm' ? 780 : 143 },
              usual_ms: 143,
              computed_usual_ms: 143,
              origin: 'computed',
              level,
            };
          }),
        })
      )
    );
    RuntimeStore.getState().pushTraffic({ up: 8500, down: 43_400 });
    RuntimeStore.getState().pushSystem({ ...OUTBOUND_SYSTEM_FIXTURE, thermal: [] });

    const { queryClient } = renderWithRouter(OverviewScreen);

    const table = within(await screen.findByRole('table', { name: 'Выходы и правила' }));
    const proxy = await table.findByRole('row', { name: /video\.example/ });
    const partial = within(proxy);
    await partial.findByText('143 мс', WITHOUT_WORD_JOINERS);
    act(() => {
      RuntimeStore.getState().pushSystem({
        ...OUTBOUND_SYSTEM_FIXTURE,
        thermal: [],
        outbounds: [...OUTBOUND_SYSTEM_FIXTURE.outbounds, { tag: 'us', bytes: 4096, rate: 720, origin: 'observed' }],
      });
    });
    const activeRate = await partial.findByRole('button', { name: /Скорость выхода proxy/ });
    await waitFor(() => {
      expect(rateSparkline(activeRate)).not.toBeNull();
    });
    await document.fonts.ready;
    expect(screen.queryByRole('region', { name: /Требует внимания/ })).not.toBeInTheDocument();
    expect(within(screen.getByRole('banner')).getByRole('status')).toHaveTextContent('Всё работает');
    const healthyHeight = proxy.getBoundingClientRect().height;
    await act(async () => {
      peerReplied = false;
      await queryClient.invalidateQueries({ queryKey: PROXY_QUERY.latency() });
    });
    const aboveNorm = within(await table.findByRole('row', { name: /Work sites/ }));
    const failure = await partial.findByRole('button', { name: /Не ответили: 1\sиз\s4/ });
    expect(partial.getByText('Остальные доступны')).toBeVisible();
    expect(rateSparkline(activeRate)).toBeNull();
    expect(within(activeRate).getByText('513 Б/с', WITHOUT_WORD_JOINERS)).toBeVisible();
    expect(rateSparkline(aboveNorm.getByRole('button', { name: /Скорость выхода us/ }))).not.toBeNull();
    expect(Math.abs(proxy.getBoundingClientRect().height - healthyHeight)).toBeLessThanOrEqual(1);
    await userEvent.click(failure);
    const reading = await screen.findByRole('dialog', { name: /Задержка сервера/ });
    expect(within(reading).getByText('143 мс', WITHOUT_WORD_JOINERS)).toBeVisible();
    expect(Math.abs(proxy.getBoundingClientRect().height - healthyHeight)).toBeLessThanOrEqual(1);
    await userEvent.unhover(failure);
    await userEvent.keyboard('{Escape}');
    await waitFor(() => {
      expect(failure).toHaveFocus();
    });
    expect(aboveNorm.getByText('780 мс', WITHOUT_WORD_JOINERS)).toBeVisible();
    expect(aboveNorm.getByText(/выше нормы/i)).toBeVisible();

    const attention = within(await screen.findByRole('region', { name: /Требует внимания/ }));
    expect(attention.getByRole('heading', { name: /sub-eu\/eu-xhttp не ответил/ })).toBeVisible();
    expect(attention.getByText(/Ответили 3 из 4/)).toBeVisible();
    expect(attention.getByRole('heading', { name: /sub-us\/us-reality выше нормы/ })).toBeVisible();
    const status = within(screen.getByRole('banner')).getByRole('status');
    expect(within(status).getByText('Ядро работает')).toBeVisible();
    expect(within(attention.getByRole('heading', { level: 2, name: /Требует внимания/ })).getByText('2')).toBeVisible();
    await userEvent.click(attention.getByRole('button', { name: 'Проверить остальные серверы us' }));
    await waitFor(() => {
      expect(checked).toEqual([PROXY_ENDPOINT.proxyDelay('sub-us/us-xhttp')]);
    });
  });

  it.each([1440, 375])('keeps outbound readings aligned as live measurements change at %s px', async (width) => {
    await page.viewport(width, 900);
    const tag = 'sub-eu/eu-reality';
    const current = { at: CHECKED_AT, delay_ms: 123 };
    const system = { ...OUTBOUND_SYSTEM_FIXTURE, thermal: [] };
    let checked = false;
    worker.use(
      http.get(CONFIG_ENDPOINT.config(), () => HttpResponse.text(OVERVIEW_ROUTED_CONFIG)),
      http.get(PROXY_ENDPOINT.proxies(), () => HttpResponse.json(CLASH_PROXIES_FIXTURE)),
      http.get(PROXY_ENDPOINT.outbounds(), () => HttpResponse.json({})),
      http.get(PROXY_ENDPOINT.latency(), () =>
        HttpResponse.json({
          servers: [
            {
              tag,
              recent: checked ? [current] : [],
              hourly: [],
              usual_ms: 143,
              computed_usual_ms: 143,
              origin: 'computed',
              ...(checked ? { current, level: 'within_norm' } : { level: 'no_measurement' }),
            },
          ],
        })
      )
    );
    RuntimeStore.getState().pushTraffic({ up: 8500, down: 43_400 });
    RuntimeStore.getState().pushSystem(system);

    const { queryClient } = renderWithRouter(OverviewScreen);

    const table = within(await screen.findByRole('table', { name: 'Выходы и правила' }));
    const proxy = await table.findByRole('row', { name: /video\.example/ });
    const direct = await table.findByRole('row', { name: /lan\.example/ });
    const [latencyCell, rateCell, connectionsCell] = within(proxy).getAllByRole('cell').slice(-3);
    const latency = within(latencyCell);
    const rate = within(rateCell);
    const connections = within(connectionsCell);
    const rateDetails = rate.getByRole('button', { name: /Скорость выхода/ });
    const alignment = (cell: HTMLElement) => {
      const { top, height } = cell.getBoundingClientRect();
      return width === 1440 ? top + height / 2 : top;
    };
    expect(await within(direct).findByRole('cell', { name: /Задержка.*Не применяется/ })).toBeVisible();
    expect(await within(proxy).findByText(/В работе/)).toBeVisible();
    expect(await latency.findByText('—')).toBeVisible();
    await screen.findByRole('region', { name: /Требует внимания/ });
    await document.fonts.ready;
    expect(latency.queryByRole('button')).not.toBeInTheDocument();
    expect(latency.queryByText(/Норма/)).not.toBeInTheDocument();
    expect(within(proxy).getByRole('cell', { name: /Соединения.*Нет данных/ })).toBe(connectionsCell);
    expect(connections.getByText('Нет данных').getBoundingClientRect().width).toBeLessThanOrEqual(1);
    expect(connections.getByText('30.0 МБ', WITHOUT_WORD_JOINERS)).toBeVisible();
    expect(connections.getByText('—')).toBeVisible();
    expect(alignment(rateCell)).toBeCloseTo(alignment(latencyCell), 0);
    expect(alignment(connectionsCell)).toBeCloseTo(alignment(latencyCell), 0);
    const height = proxy.getBoundingClientRect().height;

    if (width === 1440) {
      rateDetails.focus();
      await userEvent.keyboard('{Enter}');
    } else {
      await userEvent.click(rateDetails);
    }
    const combined = await screen.findByRole('dialog', { name: /Скорость выхода/ });
    expect(within(combined).getByText('Суммарно')).toBeVisible();
    expect(within(combined).getByText('513 Б/с', WITHOUT_WORD_JOINERS)).toBeVisible();
    await userEvent.unhover(rateDetails);
    await userEvent.keyboard('{Escape}');
    await waitFor(() => {
      expect(screen.queryByRole('dialog', { name: /Скорость выхода/ })).not.toBeInTheDocument();
      expect(rateDetails).toHaveFocus();
    });

    await act(async () => {
      checked = true;
      await queryClient.invalidateQueries({ queryKey: PROXY_QUERY.latency() });
    });
    expect(await latency.findByText('123 мс', WITHOUT_WORD_JOINERS)).toBeVisible();
    expect(latency.getByText('Норма 143 мс', WITHOUT_WORD_JOINERS)).toBeVisible();
    expect(Math.abs(proxy.getBoundingClientRect().height - height)).toBeLessThanOrEqual(1);

    const sample = CONNECTIONS_FIXTURE.connections[1];
    const snapshot = { ...CONNECTIONS_FIXTURE, connections: [sample] };
    const now = Date.now();

    act(() => {
      RuntimeStore.getState().pushSystem({
        ...system,
        outbounds: system.outbounds.map((entry) => (entry.tag === 'proxy' ? { ...entry, rate: 768 } : entry)),
      });
    });
    expect(await rate.findByText('768 Б/с', WITHOUT_WORD_JOINERS)).toBeInTheDocument();
    act(() => {
      RuntimeStore.getState().pushSystem({
        ...system,
        outbounds: system.outbounds.map((entry) => (entry.tag === 'proxy' ? { ...entry, rate: 896 } : entry)),
      });
    });
    expect(await rate.findByText('896 Б/с', WITHOUT_WORD_JOINERS)).toBeInTheDocument();

    act(() => {
      ConnectionStore.getState().apply(snapshot, now - 1000);
      ConnectionStore.getState().apply(
        { ...snapshot, connections: [{ ...sample, download: sample.download + 8192, upload: sample.upload + 4096 }] },
        now
      );
    });
    await waitFor(() => {
      const sparkline = rateSparkline(rateDetails);
      expect(sparkline).not.toBeNull();
      const expectedWidth = width === 1440 ? rateDetails.clientWidth : 0;
      expect(Math.abs((sparkline?.getBoundingClientRect().width ?? 0) - expectedWidth)).toBeLessThanOrEqual(1);
    });
    if (width === 1440) await userEvent.hover(rateDetails);
    else await userEvent.click(rateDetails);
    const directional = within(await screen.findByRole('dialog', { name: /Скорость выхода/ }));
    expect(await directional.findByText('8.0 кБ/с', WITHOUT_WORD_JOINERS)).toBeVisible();
    expect(directional.getByText('4.0 кБ/с', WITHOUT_WORD_JOINERS)).toBeVisible();
    expect(connections.getByText('1', { exact: true })).toBeVisible();
    expect(Math.abs(proxy.getBoundingClientRect().height - height)).toBeLessThanOrEqual(1);
    await userEvent.unhover(rateDetails);
    await userEvent.keyboard('{Escape}');

    const openSnapshot = {
      ...snapshot,
      connections: [{ ...sample, download: sample.download + 8192, upload: sample.upload + 4096 }],
    };
    const zeroRateSystem = {
      ...system,
      outbounds: system.outbounds.map((entry) => (entry.tag === 'proxy' ? { ...entry, rate: 0 } : entry)),
    };
    act(() => {
      ConnectionStore.getState().apply(openSnapshot, now + 1000);
      RuntimeStore.getState().pushSystem(zeroRateSystem);
    });
    expect(await rate.findByText('0 Б/с', WITHOUT_WORD_JOINERS)).toBeInTheDocument();
    expect(rate.getByRole('button', { name: /Скорость выхода/ })).toBe(rateDetails);
    expect(rateSparkline(rateDetails)).not.toBeNull();
    expect(connections.getByText('1', { exact: true })).toBeVisible();
    await userEvent.click(rateDetails);
    const zeroDetails = within(await screen.findByRole('dialog', { name: /Скорость выхода/ }));
    expect(zeroDetails.getAllByText('0 Б/с', WITHOUT_WORD_JOINERS)).toHaveLength(2);
    await userEvent.unhover(rateDetails);
    await userEvent.keyboard('{Escape}');

    act(() => {
      ConnectionStore.getState().apply({ ...snapshot, connections: [] }, now + 2000);
      RuntimeStore.getState().pushSystem({
        ...system,
        outbounds: system.outbounds.map((entry) => (entry.tag === 'proxy' ? { ...entry, rate: 0 } : entry)),
      });
    });
    expect(await rate.findByText('—')).toBeVisible();
    expect(rate.getByText('Сейчас нет трафика')).toBeInTheDocument();
    expect(rate.queryByRole('button')).not.toBeInTheDocument();
    expect(screen.queryByRole('dialog', { name: /Скорость выхода/ })).not.toBeInTheDocument();
    expect(connections.getByText('—')).toBeVisible();
    expect(connections.getByText('Нет соединений')).toBeVisible();
    expect(connections.getByText('30.0 МБ', WITHOUT_WORD_JOINERS)).toBeVisible();
    expect(connections.getByText('За 10 мин', WITHOUT_WORD_JOINERS)).toBeVisible();
    expect(Math.abs(proxy.getBoundingClientRect().height - height)).toBeLessThanOrEqual(1);

    act(() => {
      ConnectionStore.getState().reset();
      RuntimeStore.getState().pushSystem({ ...SYSTEM_FIXTURE, thermal: [] });
    });
    expect(await rate.findByText('Нет данных')).toBeInTheDocument();
    expect(rate.getByText('—')).toBeVisible();
    expect(rate.queryByRole('button')).not.toBeInTheDocument();
    expect(screen.queryByRole('dialog', { name: /Скорость выхода/ })).not.toBeInTheDocument();
    expect(Math.abs(proxy.getBoundingClientRect().height - height)).toBeLessThanOrEqual(1);

    act(() => {
      RuntimeStore.getState().pushSystem(system);
    });
    const recovered = await rate.findByRole('button', { name: /Скорость выхода/ });
    await userEvent.click(recovered);
    const recoveredRate = await screen.findByRole('dialog', { name: /Скорость выхода/ });
    expect(within(recoveredRate).getByText('513 Б/с', WITHOUT_WORD_JOINERS)).toBeVisible();
    expect(Math.abs(proxy.getBoundingClientRect().height - height)).toBeLessThanOrEqual(1);
  });

  it('does not leave a leading middot separator on wrapped nested group labels at 375 px', async () => {
    await page.viewport(375, 812);
    worker.use(
      http.get(CONFIG_ENDPOINT.config(), () => HttpResponse.text(OVERVIEW_ROUTED_CONFIG)),
      http.get(PROXY_ENDPOINT.proxies(), () => HttpResponse.json(CLASH_PROXIES_FIXTURE))
    );
    RuntimeStore.getState().pushTraffic({ up: 8500, down: 43_400 });
    RuntimeStore.getState().pushSystem({ ...OUTBOUND_SYSTEM_FIXTURE, thermal: [] });

    renderWithRouter(OverviewScreen);

    const table = within(await screen.findByRole('table', { name: 'Выходы и правила' }));
    const row = within(await table.findByRole('row', { name: /Work sites/ }));
    const choice = await row.findByText('По задержке · 2 сервера');

    expect(choice).toBeVisible();
    expect(choice).toHaveTextContent('По задержке · 2 сервера');
  });
});

describe('traffic shares on a phone', () => {
  beforeEach(async () => {
    ConnectionStore.getState().reset();
    RuntimeStore.getState().reset();
    serveStatus();
    await page.viewport(375, 812);
  });

  it.each(['en', 'ru'])(
    'aligns the traffic shares and puts blocked connections below at 375 px (%s)',
    async (language) => {
      const t = i18next.getFixedT(language, OVERVIEW_NS);
      const { share } = OUTBOUND_SYSTEM_FIXTURE;
      const scale = 10 ** 7;
      RuntimeStore.getState().pushSystem({
        ...OUTBOUND_SYSTEM_FIXTURE,
        thermal: [],
        uplink: { name: 'pppoe-long-'.repeat(12), rx: 0, tx: 0 },
        share: {
          ...share,
          link: share.link * scale,
          proxy: share.proxy * scale,
          split: { ...share.split, proxy: share.split.proxy * scale, direct: share.split.direct * scale },
        },
      });

      const previousLanguage = i18next.language;
      await i18next.changeLanguage(language);

      try {
        renderWithRouter(OverviewScreen);

        const shares = await screen.findByLabelText(t('traffic.shares'));
        const proxy = within(shares).getByText('30%');
        const direct = within(shares).getByText('70%');
        const blocked = screen.getByText(t('traffic.blocked.label'));
        const proxyBounds = proxy.getBoundingClientRect();
        const directBounds = direct.getBoundingClientRect();

        expect(proxyBounds.right).toBeCloseTo(directBounds.right);
        expect(proxyBounds.bottom).toBeLessThan(directBounds.top);
        expect(directBounds.bottom).toBeLessThan(blocked.getBoundingClientRect().top);
        expect(shares.scrollWidth).toBe(shares.clientWidth);
        expect(document.documentElement.scrollWidth).toBe(375);
      } finally {
        await i18next.changeLanguage(previousLanguage);
      }
    }
  );

  it('opens and dismisses the internet connection help with the keyboard', async () => {
    RuntimeStore.getState().pushSystem({ ...OUTBOUND_SYSTEM_FIXTURE, thermal: [] });
    renderWithRouter(OverviewScreen);

    const name = 'Что такое интернет-подключение?';
    const trigger = await screen.findByRole('button', { name });
    trigger.focus();
    await userEvent.keyboard('{Enter}');
    const help = await screen.findByRole('dialog', { name });
    expect(help).toHaveTextContent(i18next.getFixedT('ru', OVERVIEW_NS)('traffic.internetHelp'));

    await userEvent.keyboard('{Escape}');
    await waitFor(() => {
      expect(screen.queryByRole('dialog', { name })).not.toBeInTheDocument();
      expect(trigger).toHaveFocus();
    });
  });
});
