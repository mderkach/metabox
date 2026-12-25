import { QueryClientProvider } from '@tanstack/react-query';
import { createMemoryHistory, RouterProvider } from '@tanstack/react-router';
import { createMissingHandlers } from '@test/handlers';
import { render, screen, waitFor, within } from '@testing-library/react';
import { setupWorker } from 'msw/browser';
import { ThemeProvider } from 'next-themes';
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { page, userEvent } from 'vitest/browser';

import { ConnectionStore } from '@entities/Connection';
import { RuntimeStore } from '@entities/Daemon';
import { QueryClientInstance } from '@shared/api';

import { createPanelRouter } from '../../router/Router';

const PHONE_WIDTH = 400;
const TABLET_WIDTH = 800;
const VIEWPORT_HEIGHT = 812;
const READY_TIMEOUT_MS = 10_000;

const SCREENS = [
  { path: '/overview', heading: 'Обзор', ready: 'Всего 15 правил' },
  { path: '/config', heading: 'Маршруты', ready: 'Добавить правило' },
  { path: '/config/rule-set', heading: 'Маршруты', ready: 'gemini' },
  { path: '/config/raw', heading: 'Маршруты', ready: 'outbounds' },
  { path: '/config/outbounds', heading: 'Маршруты', ready: 'node-a-vless-reality' },
  { path: '/proxies', heading: 'Прокси', ready: 'us-fallback' },
  { path: '/connections', heading: 'Соединения', ready: 'video.example:443' },
  { path: '/devices', heading: 'Устройства', ready: '192.168.1.' },
  { path: '/logs', heading: 'Логи', ready: 'updated default interface eth1' },
  { path: '/diagnostics', heading: 'Диагностика', ready: 'Проверить' },
  { path: '/settings', heading: 'Настройки', ready: 'Доступ' },
] as const;

const worker = setupWorker();

beforeAll(async () => {
  await worker.start({ serviceWorker: { url: '/mockServiceWorker.js' }, quiet: true });
});

beforeEach(() => {
  ConnectionStore.getState().reset();
  RuntimeStore.getState().reset();
  QueryClientInstance.clear();
  worker.resetHandlers(...createMissingHandlers());
});

afterAll(async () => {
  await worker.stop();
});

function renderRoute(path: string) {
  return render(
    <ThemeProvider attribute='class' forcedTheme='dark'>
      <QueryClientProvider client={QueryClientInstance}>
        <div className='h-svh overflow-hidden'>
          <RouterProvider router={createPanelRouter(createMemoryHistory({ initialEntries: [path] }))} />
        </div>
      </QueryClientProvider>
    </ThemeProvider>
  );
}

describe('narrow and tablet screen horizontal overflow boundaries', () => {
  it.each(SCREENS)('$path at 400 px does not scroll the page sideways', async ({ path, heading, ready }) => {
    await page.viewport(PHONE_WIDTH, VIEWPORT_HEIGHT);
    const { unmount } = renderRoute(path);

    try {
      await screen.findByRole('heading', { level: 1, name: heading }, { timeout: READY_TIMEOUT_MS });
      await screen.findAllByText(new RegExp(ready.replaceAll('.', '\\.'), 'i'), undefined, {
        timeout: READY_TIMEOUT_MS,
      });
      await document.fonts.ready;

      expect(document.documentElement.scrollWidth).toBeLessThanOrEqual(PHONE_WIDTH);
    } finally {
      unmount();
    }
  });

  it('the connections table scrolls sideways together with its header, the page does not', async () => {
    await page.viewport(TABLET_WIDTH, VIEWPORT_HEIGHT);
    const { unmount } = renderRoute('/connections');

    try {
      const table = await screen.findByRole('table', { name: 'Соединения' }, { timeout: READY_TIMEOUT_MS });
      const cells = await within(table).findAllByRole('cell', undefined, { timeout: READY_TIMEOUT_MS });
      expect(cells.length).toBeGreaterThan(0);

      const [header] = within(table).getAllByRole('columnheader');
      const [cell] = cells;
      const before = { header: header.getBoundingClientRect().x, cell: cell.getBoundingClientRect().x };

      table.scrollLeft += 80;
      const movedHeader = before.header - header.getBoundingClientRect().x;
      const movedCell = before.cell - cell.getBoundingClientRect().x;

      expect(movedHeader).toBeGreaterThan(0);
      expect(movedHeader).toBe(movedCell);
      expect(document.documentElement.scrollWidth).toBeLessThanOrEqual(TABLET_WIDTH);
    } finally {
      unmount();
    }
  });

  it.each([529, 1280])(
    'Routes keeps common controls aligned across Simple, Editor and JSON at %i px',
    async (width) => {
      await page.viewport(width, 900);
      const { unmount } = renderRoute('/config/simple?outbound=direct');

      try {
        await screen.findByRole('heading', { level: 1, name: 'Маршруты' }, { timeout: READY_TIMEOUT_MS });
        const outbounds = await screen.findByRole('region', { name: 'Выходы' }, { timeout: READY_TIMEOUT_MS });
        await within(outbounds).findByText('direct', undefined, { timeout: READY_TIMEOUT_MS });
        await document.fonts.ready;

        const views = screen.getByRole('tablist', { name: 'Виды маршрутов' });
        const routingMode = await screen.findByRole('combobox', { name: /Режим маршрутизации/ });
        const openHistory = await screen.findByRole('button', { name: 'История версий' });
        const snapRect = (element: HTMLElement) => {
          const box = element.getBoundingClientRect();
          return {
            x: Math.round(box.x),
            y: Math.round(box.y),
            width: Math.round(box.width),
            height: Math.round(box.height),
          };
        };
        const commonBounds = () => [snapRect(views), snapRect(routingMode), snapRect(openHistory)];
        const initialBounds = commonBounds();

        const tabs = within(views).getAllByRole('tab');
        const tabWidths = tabs.map((tab) => tab.getBoundingClientRect().width);
        expect(width !== 529 || Math.max(...tabWidths) - Math.min(...tabWidths) <= 1.5).toBe(true);

        await userEvent.click(within(views).getByRole('tab', { name: 'Редактор' }));
        await screen.findByRole('button', { name: 'Добавить правило' }, { timeout: READY_TIMEOUT_MS });
        expect(commonBounds()).toEqual(initialBounds);

        await userEvent.click(within(views).getByRole('tab', { name: 'JSON' }));
        await screen.findByText('/etc/sing-box/config.json', undefined, { timeout: READY_TIMEOUT_MS });
        expect(commonBounds()).toEqual(initialBounds);
      } finally {
        unmount();
      }
    }
  );

  it('keeps Help accessible, visibly focused, and current in the collapsed desktop sidebar', async () => {
    await page.viewport(1280, VIEWPORT_HEIGHT);
    const { unmount } = renderRoute('/overview');

    try {
      const collapseBtn = await screen.findByRole('button', { name: 'Свернуть панель' }, { timeout: READY_TIMEOUT_MS });
      await userEvent.click(collapseBtn);

      const nav = screen.getByRole('navigation', { name: 'Разделы панели' });
      within(nav).getByRole('link', { name: 'Настройки' }).focus();
      await userEvent.tab();

      const help = screen.getByRole('link', { name: 'Справка' });
      expect(help).toHaveFocus();
      expect(getComputedStyle(help).boxShadow).not.toBe('none');

      await userEvent.keyboard('{Enter}');
      await waitFor(() => {
        expect(help).toHaveAttribute('aria-current', 'page');
      });
    } finally {
      unmount();
    }
  });
});
