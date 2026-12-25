import { QueryClientProvider } from '@tanstack/react-query';
import { createMemoryHistory, RouterProvider } from '@tanstack/react-router';
import { createMissingHandlers } from '@test/handlers';
import { render, screen, within } from '@testing-library/react';
import axe from 'axe-core';
import { setupWorker } from 'msw/browser';
import { HttpNetworkFrame } from 'msw/experimental';
import { ThemeProvider } from 'next-themes';
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { userEvent } from 'vitest/browser';

import { QueryClientInstance } from '@shared/api';

import { createPanelRouter } from '../../router/Router';

/** WCAG 2.2 AA: axe tags every success criterion by the version and level that introduced it. */
const WCAG_AA_TAGS = ['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa', 'wcag22aa'];

/** The data a screen shows once its requests are answered: axe runs on the filled screen, not on skeletons. */
const SCREENS = [
  { name: 'Overview', path: '/overview', heading: 'Обзор', ready: 'Всего 15 правил' },
  { name: 'Simple', path: '/config/simple', heading: 'Маршруты', ready: 'Сервер или подписка' },
  { name: 'Editor', path: '/config', heading: 'Маршруты', ready: 'Добавить правило' },
  { name: 'Rule sets', path: '/config/rule-set', heading: 'Маршруты', ready: 'gemini' },
  { name: 'Connections', path: '/connections', heading: 'Соединения', ready: 'video.example:443' },
  { name: 'Proxies', path: '/proxies', heading: 'Прокси', ready: 'us-fallback' },
];

const THEMES = ['dark', 'light'];

const CASES = SCREENS.flatMap((screenCase) => THEMES.map((theme) => ({ ...screenCase, theme })));

/**
 * Violations not fixed yet: axe rule → number of failing elements. The test fails on any other count, so a new
 * element breaking a rule is caught and a fix shrinks the list. Keyed by `<screen> <theme>`.
 */
const KNOWN_VIOLATIONS: Record<string, Record<string, number>> = {};

const READY_TIMEOUT_MS = 10_000;

const unhandled: string[] = [];

const worker = setupWorker();

/** Fresh per case: the dev mocks keep state, such as the chosen node and the stream frame counter. */
function screenHandlers() {
  return createMissingHandlers();
}

beforeAll(async () => {
  await worker.start({
    serviceWorker: { url: '/mockServiceWorker.js' },
    quiet: true,
    onUnhandledFrame({ frame }) {
      if (!(frame instanceof HttpNetworkFrame)) {
        return;
      }

      const { request } = frame.data;
      const { pathname } = new URL(request.url);

      if (pathname.startsWith('/api/')) {
        unhandled.push(`${request.method} ${pathname}`);
      }
    },
  });
});

// The cache is cleared before a render, not after: the setup's cleanup unmounts the previous screen later than a
// hook of this file would run.
beforeEach(() => {
  unhandled.length = 0;
  QueryClientInstance.clear();
  worker.resetHandlers(...screenHandlers());
});

afterAll(async () => {
  await worker.stop();
});

async function checkAccessibility(root: HTMLElement, checkHeadingOrder: boolean, known: Record<string, number>) {
  // Contrast must be checked after any fade has finished.
  await Promise.allSettled(
    document
      .getAnimations()
      .filter((animation) => animation.effect?.getComputedTiming().endTime !== Infinity)
      .map(async (animation) => animation.finished)
  );
  const { violations } = await axe.run(root, {
    runOnly: { type: 'tag', values: WCAG_AA_TAGS },
    rules: { 'heading-order': { enabled: checkHeadingOrder } },
  });
  const found = Object.fromEntries(violations.map((violation) => [violation.id, violation.nodes.length]));
  const details = violations.flatMap((violation) =>
    violation.nodes.map((node) => `${violation.id}: ${node.target.join(' ')} :: ${node.failureSummary}`)
  );

  expect({ found, details }).toEqual({ found: known, details });
}

describe('main screens', () => {
  it.each(CASES)(
    '$name in the $theme theme passes the WCAG 2.2 AA check',
    async ({ name, path, heading, ready, theme }) => {
      render(
        <ThemeProvider attribute='class' forcedTheme={theme}>
          <QueryClientProvider client={QueryClientInstance}>
            <div className='h-svh overflow-hidden'>
              <RouterProvider router={createPanelRouter(createMemoryHistory({ initialEntries: [path] }))} />
            </div>
          </QueryClientProvider>
        </ThemeProvider>
      );

      await screen.findByRole('heading', { level: 1, name: heading }, { timeout: READY_TIMEOUT_MS });
      await screen.findAllByText(ready, undefined, { timeout: READY_TIMEOUT_MS });
      await checkAccessibility(
        document.body,
        name === 'Overview' || name === 'Simple',
        KNOWN_VIOLATIONS[`${name} ${theme}`] ?? {}
      );

      if (name === 'Simple') {
        const outbounds = screen.getByRole('region', { name: 'Выходы' });
        await userEvent.click(within(outbounds).getByRole('button', { name: 'Сервер или подписка' }));
        const dialog = await screen.findByRole('dialog', { name: 'Добавить сервер или подписку' });
        await userEvent.fill(within(dialog).getByLabelText('Вставить ссылку'), 'https://subscription.example.invalid');
        await within(dialog).findByRole('textbox', { name: 'Имя подписки' });

        await checkAccessibility(dialog, false, {});
      }

      expect(unhandled).toEqual([]);
    }
  );
});
