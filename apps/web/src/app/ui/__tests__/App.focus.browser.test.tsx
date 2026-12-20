import { QueryClientProvider } from '@tanstack/react-query';
import { createMemoryHistory, RouterProvider } from '@tanstack/react-router';
import { createFocusMeter, type FocusStop } from '@test/focusMeter';
import { createMissingHandlers } from '@test/handlers';
import { render, screen } from '@testing-library/react';
import { setupWorker } from 'msw/browser';
import { ThemeProvider } from 'next-themes';
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { commands, page, userEvent } from 'vitest/browser';

import { ConnectionStore } from '@entities/Connection';
import { RuntimeStore } from '@entities/Daemon';
import { QueryClientInstance } from '@shared/api';

import { createPanelRouter } from '../../router/Router';

const SCREENS = [
  { path: '/overview', heading: 'Обзор', ready: 'Всего 15 правил' },
  { path: '/config', heading: 'Маршруты', ready: 'Добавить правило' },
  { path: '/config/rule-set', heading: 'Маршруты', ready: 'gemini' },
  { path: '/config/outbounds', heading: 'Маршруты', ready: 'node-a-vless-reality' },
  { path: '/proxies', heading: 'Прокси', ready: 'us-fallback' },
  { path: '/connections', heading: 'Соединения', ready: 'video.example:443' },
  { path: '/devices', heading: 'Устройства', ready: '192.168.1.' },
  { path: '/logs', heading: 'Логи', ready: 'updated default interface eth1' },
  { path: '/diagnostics', heading: 'Диагностика', ready: 'Проверить' },
  { path: '/settings', heading: 'Настройки', ready: 'Доступ' },
] as const;

const PALETTES = [
  { name: 'dark theme', theme: 'dark', forcedColors: 'none' },
  { name: 'light theme', theme: 'light', forcedColors: 'none' },
  { name: 'forced colors mode', theme: 'light', forcedColors: 'active' },
] as const;

const CASES = PALETTES.flatMap((palette) => SCREENS.map((screenCase) => ({ ...palette, ...screenCase })));

const MAX_STOPS = 400;
const CUE_CONTRAST = 3;
const RATIO_DIGITS = 2;
const READY_TIMEOUT_MS = 10_000;

const worker = setupWorker();

beforeAll(async () => {
  await worker.start({ serviceWorker: { url: '/mockServiceWorker.js' }, quiet: true });
});

beforeEach(async () => {
  await page.viewport(1280, 800);
  ConnectionStore.getState().reset();
  RuntimeStore.getState().reset();
  QueryClientInstance.clear();
  worker.resetHandlers(...createMissingHandlers());
});

afterEach(async () => {
  await commands.emulateMedia({ forcedColors: 'none' });
  document.documentElement.classList.remove('dark');
});

afterAll(() => {
  worker.stop();
});

describe('keyboard Tab traversal and focus contrast across main screens', () => {
  it.each(CASES)(
    '$path in the $name is walked with Tab and shows where the focus is',
    async ({ path, heading, ready, theme, forcedColors }) => {
      document.documentElement.classList.toggle('dark', theme === 'dark');
      await commands.emulateMedia({ forcedColors });

      const styleTag = document.createElement('style');
      styleTag.textContent = '*, *::before, *::after { transition: none !important; animation: none !important; }';
      document.head.append(styleTag);

      const { unmount } = render(
        <ThemeProvider attribute='class' forcedTheme={theme}>
          <QueryClientProvider client={QueryClientInstance}>
            <div className='h-svh overflow-hidden'>
              <RouterProvider router={createPanelRouter(createMemoryHistory({ initialEntries: [path] }))} />
            </div>
          </QueryClientProvider>
        </ThemeProvider>
      );

      try {
        await screen.findByRole('heading', { level: 1, name: heading }, { timeout: READY_TIMEOUT_MS });
        await screen.findAllByText(new RegExp(ready.replaceAll('.', '\\.'), 'i'), undefined, {
          timeout: READY_TIMEOUT_MS,
        });

        const meter = createFocusMeter();
        const icons = meter.iconContrasts();
        const tabStops = meter.snapshotTabStops();
        const stops: FocusStop[] = [];
        let closed = false;

        for (let press = 0; press < MAX_STOPS && !closed; press += 1) {
          await userEvent.tab();
          const stop = meter.describeFocus();
          if (stop === null) continue;

          closed = stop.key === stops[0]?.key;
          if (!closed && !stops.some((passed) => passed.key === stop.key)) {
            stops.push(stop);
          }
        }

        expect(closed).toBe(true);
        expect(tabStops).toBeGreaterThan(0);
        expect(meter.missedTabStops(stops.map((stop) => stop.key))).toEqual([]);
        expect(stops.filter((stop) => stop.ringContrast !== null).length).toBeGreaterThan(0);
        expect(meter.untabbableControls()).toEqual([]);
        expect(stops.filter((stop) => !stop.drawn).map((stop) => stop.name)).toEqual([]);
        expect(forcedColors !== 'active' || stops.every((stop) => stop.outlined)).toBe(true);
        expect(
          stops.flatMap((stop) =>
            stop.ringContrast !== null && stop.ringContrast < CUE_CONTRAST
              ? [`${stop.name}: ${stop.ringContrast.toFixed(RATIO_DIGITS)}:1`]
              : []
          )
        ).toEqual([]);
        expect(
          icons.flatMap((icon) =>
            icon.contrast < CUE_CONTRAST ? [`${icon.name}: ${icon.contrast.toFixed(RATIO_DIGITS)}:1`] : []
          )
        ).toEqual([]);
      } finally {
        unmount();
        styleTag.remove();
      }
    }
  );
});
