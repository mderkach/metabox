import { worker } from '@test/browserWorker';
import { renderWithRouter } from '@test/renderWithRouter';
import { screen, waitFor, within } from '@testing-library/react';
import { http, HttpResponse } from 'msw';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { page, userEvent } from 'vitest/browser';

import { CONFIG_FIXTURE } from '@entities/Config/__tests__/Config.fixture';
import {
  DIAG_ENDPOINT,
  type DiagnosticBundleWire,
  type DiagnosticTraceEntryWire,
  type DiagnosticTraceStatusWire,
} from '@entities/Diag';
import { createMockServiceProbeReport, createMockServiceReport } from '@entities/Diag/__tests__/Diag.fixture';
import { createDiagHandlers } from '@entities/Diag/__tests__/Diag.handlers';
import { proxyHandlers } from '@entities/Proxy/__tests__/Proxy.handlers';

import { DiagnosticsPage } from '../ui/DiagnosticsPage';

describe('diagnostics screen picked with the mouse', () => {
  afterEach(() => {
    document.documentElement.style.fontSize = '';
    vi.restoreAllMocks();
  });

  it('checks the outbound through the selected node, by default through the first group', async () => {
    const targets: (string | null)[] = [];

    worker.use(
      ...proxyHandlers,
      http.get(DIAG_ENDPOINT.report(), ({ request }) => {
        targets.push(new URL(request.url).searchParams.get('proxy'));

        return HttpResponse.json({ checks: [{ name: 'proxy', status: 'ok', delay_ms: 90 }] });
      }),
      ...createDiagHandlers()
    );

    renderWithRouter(
      () => (
        <div className='flex h-svh flex-col overflow-hidden'>
          <DiagnosticsPage />
        </div>
      ),
      { path: '/diagnostics' }
    );

    const run = await screen.findByRole('button', { name: 'Проверить' });
    const select = screen.getByRole('combobox', { name: 'Через какой выход проверять' });

    await waitFor(() => {
      expect(within(select).getByText('us-fallback')).toBeVisible();
    });
    await userEvent.click(run);
    await screen.findByText('90 мс');

    await userEvent.click(select);
    await userEvent.click(await screen.findByRole('option', { name: 'не проверять через прокси' }));
    await userEvent.click(run);

    await waitFor(() => {
      expect(targets).toEqual(['us-fallback', null]);
    });
  });

  it('Diagnostic bundle previews exact redacted JSON, supports bounded trace, downloads identical bytes, and fits narrow viewports', async () => {
    await page.viewport(1280, 900);
    worker.use(
      ...proxyHandlers,
      ...createDiagHandlers(
        undefined,
        (url) => createMockServiceReport(url, { config: CONFIG_FIXTURE }),
        (body) => createMockServiceProbeReport(body, { config: CONFIG_FIXTURE })
      )
    );

    const capturedBlobs: Blob[] = [];
    const originalCreateObjectURL = URL.createObjectURL.bind(URL);
    vi.spyOn(URL, 'createObjectURL').mockImplementation((obj: Blob | MediaSource) => {
      if (obj instanceof Blob) {
        capturedBlobs.push(obj);
      }
      return originalCreateObjectURL(obj);
    });
    vi.spyOn(HTMLAnchorElement.prototype, 'click').mockImplementation(() => undefined);

    renderWithRouter(
      () => (
        <div className='flex h-svh flex-col overflow-hidden'>
          <DiagnosticsPage />
        </div>
      ),
      { path: '/diagnostics' }
    );

    expect(await screen.findByRole('heading', { name: 'Диагностический пакет' })).toBeVisible();
    expect(screen.getByText('Скрыто или исключено')).toBeVisible();
    expect(screen.getByText('Остаётся видимым в пакете')).toBeVisible();
    expect(screen.getByRole('button', { name: 'Скачать JSON' })).toBeDisabled();

    await userEvent.click(screen.getByRole('button', { name: 'Начать трассировку' }));
    const stopBtn = await screen.findByRole('button', { name: 'Остановить трассировку' });
    expect(stopBtn).toBeVisible();

    await userEvent.click(stopBtn);
    expect(await screen.findByRole('button', { name: 'Очистить трассировку' })).toBeVisible();
    expect(screen.getByRole('checkbox', { name: 'Включить трассировку воспроизведения' })).toBeChecked();

    await userEvent.click(screen.getByRole('button', { name: 'Подготовить пакет' }));
    expect(await screen.findByRole('tab', { name: /Трассировка/u })).toBeVisible();

    const exactTab = screen.getByRole('tab', { name: 'Точный файл (JSON)' });
    await userEvent.click(exactTab);
    const exactPre = await screen.findByTestId('diagnostic-bundle-exact-json');
    const previewText = exactPre.innerText;
    expect(previewText).toContain('"kind": "metabox.diagnostic-bundle"');
    expect(previewText).toContain('"restorable": false');
    expect(previewText).toContain('"trace"');

    const downloadBtn = screen.getByRole('button', { name: 'Скачать JSON' });
    expect(downloadBtn).toBeEnabled();
    await userEvent.click(downloadBtn);
    expect(capturedBlobs).toHaveLength(1);
    expect(await capturedBlobs[0]?.text()).toBe(previewText);

    await userEvent.click(screen.getByRole('button', { name: 'Очистить трассировку' }));
    await waitFor(() => {
      expect(screen.queryByRole('button', { name: 'Очистить трассировку' })).not.toBeInTheDocument();
    });

    for (const width of [375, 320]) {
      await page.viewport(width, 812);
      expect(document.documentElement.scrollWidth).toBeLessThanOrEqual(width);
      const refreshBox = screen.getByRole('button', { name: 'Обновить предпросмотр' }).getBoundingClientRect();
      expect(refreshBox.height).toBeGreaterThanOrEqual(44);
    }
  });

  it('Diagnostic bundle stress pass handles degraded sections, 512 KiB truncated trace, long tags, and 200% text resize', async () => {
    await page.viewport(375, 812);
    const longTag = 'very-long-outbound-group-tag-for-stress-testing-wrapping-without-overflow-0123456789';
    const bigLine = 'x'.repeat(2048);
    const traceEntries: DiagnosticTraceEntryWire[] = Array.from({ length: 256 }, (_, idx) => ({
      time: '2026-04-01T10:00:01Z',
      source: idx % 2 === 0 ? 'core' : 'daemon',
      level: 'debug',
      message: `entry-${String(idx)} ${bigLine}`,
    }));
    const tracePayload: DiagnosticTraceStatusWire = {
      state: 'captured',
      duration_seconds: 60,
      elapsed_seconds: 60,
      remaining_seconds: 0,
      entry_count: 2000,
      byte_size: 524_288,
      max_entries: 2000,
      max_bytes: 524_288,
      truncated: true,
      dropped_entries: 412,
      core_stream: 'core_log_disabled',
    };
    const bundlePayload: DiagnosticBundleWire = {
      kind: 'metabox.diagnostic-bundle',
      bundle_version: 1,
      restorable: false,
      generated_at: '2026-04-01T10:05:00Z',
      daemon_uptime_seconds: 42,
      privacy: { masked_or_omitted: [], retained_identifiers: [] },
      system: {
        status: 'ok',
        data: {
          daemon_version: '0.14.0-stress',
          core: { type: 'sing-box', version: '1.12.0' },
          runtime: { sources: [] },
          service: { status: 'stopped', uptime: 0, binary: '1.12.0', managed: true },
          loaded_revision: { proven: false, match: false, reason: 'revision_unverified' },
          proxy_groups: [{ tag: longTag, type: 'Selector', now: longTag, count: 1 }],
        },
      },
      settings: {
        status: 'ok',
        data: {
          auth_enabled: false,
          mcp_enabled: false,
          https_enabled: false,
          custom_https_cert: false,
          lang: 'en',
          log_level: 'info',
          confirm_window_seconds: 60,
          dataplane_error: 'dataplane_unavailable',
        },
      },
      diagnostics: { status: 'unavailable', reason: 'observer_unavailable' },
      network: { status: 'unavailable', reason: 'network_utilities_unavailable' },
      config: { status: 'unavailable', reason: 'config_missing' },
      logs: { status: 'unavailable', reason: 'log_unavailable' },
      trace: {
        status: 'ok',
        meta: tracePayload,
        entries: traceEntries,
      },
    };

    worker.use(
      ...proxyHandlers,
      ...createDiagHandlers(undefined, undefined, undefined, {
        bundle: bundlePayload,
        initialTrace: tracePayload,
        traceEntries,
      })
    );

    renderWithRouter(
      () => (
        <div className='flex h-svh flex-col overflow-hidden'>
          <DiagnosticsPage />
        </div>
      ),
      { path: '/diagnostics' }
    );

    expect(
      await screen.findByText('Лог ядра отключён в конфиге — записываются только сообщения демона.')
    ).toBeVisible();
    await userEvent.click(screen.getByRole('button', { name: 'Подготовить пакет' }));
    const configTab = await screen.findByRole('tab', { name: /Конфигурация/u });
    expect(within(configTab).getByText(/недоступно/iu)).toBeVisible();

    await userEvent.click(screen.getByRole('tab', { name: 'Точный файл (JSON)' }));
    expect(await screen.findByTestId('diagnostic-bundle-exact-json')).toBeVisible();

    document.documentElement.style.fontSize = '200%';
    await waitFor(() => {
      expect(document.documentElement.scrollWidth).toBeLessThanOrEqual(document.documentElement.clientWidth);
    });
  });

  it('at 375px phone renders contextual service probe report cleanly with 44px touch targets and zero overflow', async () => {
    await page.viewport(375, 812);
    worker.use(
      ...proxyHandlers,
      ...createDiagHandlers(
        undefined,
        (url) => createMockServiceReport(url, { config: CONFIG_FIXTURE }),
        (body) => createMockServiceProbeReport(body, { config: CONFIG_FIXTURE })
      )
    );

    renderWithRouter(() => <DiagnosticsPage target={{ service: 'google-ip' }} routesTo='/config/simple' />, {
      path: '/diagnostics',
    });

    const checkBtn = await screen.findByRole('button', { name: 'Проверить маршрут' });
    expect(checkBtn.getBoundingClientRect().height).toBeGreaterThanOrEqual(44);
    await userEvent.click(checkBtn);
    expect(await screen.findByText('203.0.113.53')).toBeVisible();
    expect(document.documentElement.scrollWidth).toBeLessThanOrEqual(375);
  });
});
