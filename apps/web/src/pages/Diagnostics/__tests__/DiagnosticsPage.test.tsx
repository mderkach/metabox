import { renderWithRouter } from '@test/renderWithRouter';
import { server } from '@test/server';
import { screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { http, HttpResponse } from 'msw';
import { beforeEach, describe, expect, it, vi } from 'vitest';

import { DIAG_ENDPOINT } from '@entities/Diag';
import { createDiagHandlers } from '@entities/Diag/__tests__/Diag.handlers';
import { DIAGNOSTIC_TRACE_IDLE_FIXTURE } from '@entities/Diag/__tests__/DiagBundle.fixture';
import { proxyHandlers } from '@entities/Proxy/__tests__/Proxy.handlers';
import { isRecord } from '@shared/lib/isRecord';

import { DiagnosticsPage } from '../ui/DiagnosticsPage';

function renderScreen() {
  return renderWithRouter(DiagnosticsPage, { path: '/diagnostics' });
}

function rowOf(name: string): HTMLElement {
  const row = screen.getAllByRole('row').find((item) => within(item).queryByText(name) !== null);

  if (row === undefined) {
    throw new Error(`Строки «${name}» нет в отчёте`);
  }

  return row;
}

describe('diagnostics screen', () => {
  beforeEach(() => {
    server.use(http.get(DIAG_ENDPOINT.trace(), () => HttpResponse.json(DIAGNOSTIC_TRACE_IDLE_FIXTURE)));
  });

  it('without pressing "Проверить" does not go to the daemon', async () => {
    const report = vi.fn<() => void>();

    server.use(
      ...proxyHandlers,
      http.get(DIAG_ENDPOINT.report(), () => {
        report();

        return HttpResponse.json({ checks: [] });
      })
    );

    renderScreen();

    expect(await screen.findByText('Проверка не запускалась')).toBeInTheDocument();
    expect(report).not.toHaveBeenCalled();
  });

  it('resolves contextual service route without running active probes and supports explicit probe + direct comparison', async () => {
    const user = userEvent.setup();
    const report = vi.fn<() => void>();
    const probeBodies: Record<string, unknown>[] = [];

    const resolvedTarget = {
      status: 'resolved',
      current_etag: '"applied"',
      rule: {
        index: 2,
        etag: '"applied"',
        services: ['youtube'],
        action: 'route',
        outbound: 'proxy',
        outbound_type: 'selector',
        active_node: 'hk-01',
        dns_server: 'dns-remote',
      },
      observations: {
        status: 'matched',
        observed_at: '2026-11-30T12:00:00Z',
        matches: [
          {
            connection_id: 'obs-1',
            host: 'video.example.com:443',
            network: 'tcp',
            source_ip: '192.168.1.25',
            device_name: 'Living Room TV',
            rule: 'rule_set=youtube => route(proxy)',
            action: 'route(proxy)',
            chain: ['hk-01', 'proxy'],
            observed_outbound: 'hk-01',
            started_at: '2026-11-30T11:59:10Z',
            upload: 100,
            download: 200,
          },
        ],
      },
    };

    server.use(
      ...proxyHandlers,
      http.get(DIAG_ENDPOINT.report(), () => {
        report();
        return HttpResponse.json({ checks: [] });
      }),
      http.get(DIAG_ENDPOINT.service(), () => HttpResponse.json(resolvedTarget)),
      http.post(DIAG_ENDPOINT.serviceProbe(), async ({ request }) => {
        const body: unknown = await request.json();
        if (!isRecord(body)) return HttpResponse.json({}, { status: 400 });
        probeBodies.push(body);
        const direct = body.direct === true;
        return HttpResponse.json({
          target: resolvedTarget,
          checked_at: '2026-11-30T12:00:05Z',
          probes: [
            {
              scope: 'router_routed',
              protocol: 'tcp_https',
              status: 'observed',
              method: 'bound_socks5',
              source: 'router',
              target: 'https://api.ipify.org',
              path: 'proxy',
              observed: '203.0.113.50',
              delay_ms: 88,
              attribution: 'ip_reflector_only',
            },
            {
              scope: 'router_routed',
              protocol: 'udp_stun',
              status: 'unknown',
              method: 'none',
              source: 'router',
              target: 'stun.l.google.com:19302',
              path: 'proxy',
              attribution: 'unproven',
              reason: 'method_unavailable',
            },
            {
              scope: 'router_routed',
              protocol: 'dns',
              status: 'observed',
              method: 'independent_doh',
              source: 'router',
              target: 'cloudflare.com via https://dns.google/dns-query',
              path: 'proxy',
              observed: '198.51.100.77',
              delay_ms: 42,
              attribution: 'ip_reflector_only',
            },
          ],
          ...(direct
            ? {
                direct_probes: [
                  {
                    scope: 'router_direct',
                    protocol: 'tcp_https',
                    status: 'observed',
                    method: 'direct_socket_mark',
                    source: 'router',
                    target: 'https://api.ipify.org',
                    path: 'direct',
                    observed: '198.51.100.2',
                    delay_ms: 30,
                    attribution: 'ip_reflector_only',
                  },
                ],
              }
            : {}),
        });
      })
    );

    renderWithRouter(() => <DiagnosticsPage target={{ rule: 3, service: 'youtube', etag: '"applied"' }} />, {
      path: '/diagnostics',
    });

    expect(await screen.findByText('Настроенный путь (применённая конфигурация)')).toBeInTheDocument();
    expect(screen.getByText('Правило 3 · youtube')).toBeInTheDocument();
    expect(screen.getByText('Наблюдения ядра')).toBeInTheDocument();
    expect(screen.getByText(/Living Room TV/u)).toBeInTheDocument();
    expect(
      screen.getByText('Активные проверки не запускались. Открытие этого экрана не отправляет пробный трафик.')
    ).toBeInTheDocument();
    expect(probeBodies).toHaveLength(0);
    expect(report).not.toHaveBeenCalled();

    await user.click(screen.getByRole('button', { name: 'Проверить маршрут' }));
    expect(await screen.findByText('203.0.113.50')).toBeInTheDocument();
    expect(screen.getByText('TCP / HTTPS')).toBeInTheDocument();
    expect(screen.getByText('UDP / STUN')).toBeInTheDocument();
    expect(screen.getByText('DNS')).toBeInTheDocument();
    expect(screen.getByText(/Привязанный прокси SOCKS5/u)).toBeInTheDocument();
    expect(screen.getByText(/Независимый DoH/u)).toBeInTheDocument();
    expect(
      screen.getByText('с роутера нельзя без побочных эффектов привязать пробу строго к этому пути')
    ).toBeInTheDocument();
    expect(screen.queryByText('Сравнение напрямую через WAN (запрошено отдельно)')).not.toBeInTheDocument();
    expect(probeBodies).toEqual([{ etag: '"applied"', index: 2, service: 'youtube' }]);

    await user.click(screen.getByRole('button', { name: 'Сравнить напрямую' }));
    expect(await screen.findByText('Сравнение напрямую через WAN (запрошено отдельно)')).toBeInTheDocument();
    expect(screen.getByText('198.51.100.2')).toBeInTheDocument();
    expect(screen.getByText(/Прямой сокет с меткой/u)).toBeInTheDocument();
    expect(probeBodies).toEqual([
      { etag: '"applied"', index: 2, service: 'youtube' },
      { etag: '"applied"', index: 2, service: 'youtube', direct: true },
    ]);
    expect(report).not.toHaveBeenCalled();
  });

  it('shows draft_only explanation with zero attributed observations', async () => {
    server.use(
      ...proxyHandlers,
      http.get(DIAG_ENDPOINT.service(), () =>
        HttpResponse.json({ status: 'draft_only', reason: 'draft_only', current_etag: '"applied"' })
      )
    );

    renderWithRouter(() => <DiagnosticsPage target={{ service: 'youtube', draft: true }} />, {
      path: '/diagnostics',
    });

    expect(await screen.findByText('Правило ещё не применено')).toBeInTheDocument();
    expect(screen.queryByText('Наблюдения ядра')).not.toBeInTheDocument();
  });

  it('stale target shows recovery link to Simple Routes without active probe buttons', async () => {
    server.use(
      ...proxyHandlers,
      ...createDiagHandlers(),
      http.get(DIAG_ENDPOINT.service(), () =>
        HttpResponse.json({ status: 'stale', reason: 'revision_changed', current_etag: '"newer"' })
      )
    );

    renderWithRouter(
      () => <DiagnosticsPage target={{ service: 'google-ip', etag: '"outdated"' }} routesTo='/config/simple' />,
      {
        path: '/diagnostics',
      }
    );

    expect(await screen.findByText('Применённая конфигурация изменилась')).toBeInTheDocument();
    expect(screen.getByRole('link', { name: 'Вернуться к маршрутам' })).toHaveAttribute('href', '/config/simple');
    expect(screen.queryByRole('button', { name: 'Проверить маршрут' })).not.toBeInTheDocument();
  });

  it('shows the check result by color and icon, the reason by code, chains and latency', async () => {
    const user = userEvent.setup();

    server.use(...proxyHandlers, ...createDiagHandlers());

    renderScreen();

    await user.click(await screen.findByRole('button', { name: 'Проверить' }));

    await screen.findByRole('table', { name: 'Проверки обвязки' });

    expect(screen.getByRole('status')).toHaveTextContent('Не прошли 3 проверки из 8');

    const redirect = rowOf('Порт redirect (TCP)');

    expect(within(redirect).getByText('не пройдено')).toBeInTheDocument();
    expect(
      within(redirect).getByText('порт никто не слушает. Возможно, ядро остановлено или в конфиге нет нужного входа')
    ).toBeInTheDocument();
    expect(within(redirect).getByText('dial tcp 127.0.0.1:5331: connection refused')).toBeInTheDocument();

    const chains = rowOf('Цепочки nft');
    const missing = within(chains).getByRole('list', { name: 'Отсутствующие цепочки' });

    expect(
      within(missing)
        .getAllByRole('listitem')
        .map((item) => item.textContent)
    ).toEqual(['metabox_prerouting', 'metabox_output']);

    const routing = within(rowOf('Маршруты перехвата'));
    expect(routing.getByText('не пройдено')).toBeInTheDocument();
    expect(
      routing.getByText('нет локального маршрута. Из-за этого перехваченный трафик может не доходить до ядра')
    ).toBeInTheDocument();

    const proxy = rowOf('Через прокси');

    expect(within(proxy).getByText('пройдено')).toBeInTheDocument();
    expect(within(proxy).getByText('182 мс')).toBeInTheDocument();

    const direct = rowOf('Напрямую');

    expect(within(direct).getByText('пропущено')).toBeInTheDocument();
    expect(within(direct).getByText('на этой системе проверка не поддерживается')).toBeInTheDocument();
  });

  it('a daemon failure shows the reason, not an empty report', async () => {
    const user = userEvent.setup();

    server.use(
      ...proxyHandlers,
      http.get(DIAG_ENDPOINT.report(), () =>
        HttpResponse.json({ code: 'internal', message: 'diag: boom' }, { status: 500 })
      )
    );

    renderScreen();

    await user.click(await screen.findByRole('button', { name: 'Проверить' }));

    expect(await screen.findByText('Не удалось провести диагностику')).toBeInTheDocument();
    expect(screen.getByText('внутренняя ошибка демона')).toBeInTheDocument();
  });
});
