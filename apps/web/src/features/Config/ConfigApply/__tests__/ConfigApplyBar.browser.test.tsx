import { worker } from '@test/browserWorker';
import { renderWithRouter } from '@test/renderWithRouter';
import { act, screen, waitFor, within } from '@testing-library/react';
import { http, HttpResponse } from 'msw';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { page, userEvent } from 'vitest/browser';

import { CONFIG_ENDPOINT, ConfigDocumentState } from '@entities/Config';
import { DAEMON_ENDPOINT } from '@entities/Daemon';
import { DAEMON_STATUS_FIXTURE } from '@entities/Daemon/__tests__/Daemon.fixture';

import { ConfigApplyBar } from '../ui/ConfigApplyBar';
import { TestChangeLink } from './ConfigApplyLink.fixture';

const APPLIED = '{\n  "log": { "level": "info" }\n}';
const APPLIED_ETAG = `"${'e'.repeat(64)}"`;
const DRAFT = '{\n  "log": { "level": "debug" }\n}';
const CONFIRM_WINDOW_NS = 60_000_000_000;
const INITIAL_SECONDS = 60;
const ONE_DIGIT_SECONDS = 9;
const MS_PER_SECOND = 1000;

function measurePhoneControls(width: number, container: HTMLElement, controls: readonly HTMLElement[]) {
  expect(document.documentElement.scrollWidth).toBeLessThanOrEqual(width);
  expect(container.scrollWidth - container.clientWidth).toBe(0);

  return controls.map((control) => {
    const box = control.getBoundingClientRect();
    expect(box.left).toBeGreaterThanOrEqual(0);
    expect(box.right).toBeLessThanOrEqual(width + 0.5);
    return {
      x: Math.round(box.x),
      y: Math.round(box.y),
      width: Math.round(box.width),
      height: Math.round(box.height),
    };
  });
}

describe('ConfigApplyBar narrow phone secondary actions and countdown geometry', () => {
  beforeEach(() => {
    ConfigDocumentState.getState().reset();
  });

  afterEach(() => {
    vi.useRealTimers();
    document.documentElement.classList.remove('dark');
  });

  it.each([
    { width: 320, theme: 'light' },
    { width: 375, theme: 'dark' },
  ] as const)(
    'keeps draft controls aligned before Apply and during confirmation at $width px in $theme',
    async ({ width, theme }) => {
      vi.useFakeTimers({ toFake: ['Date', 'setInterval', 'clearInterval'] });
      await page.viewport(width, 812);
      document.documentElement.classList.toggle('dark', theme === 'dark');

      let transaction: Record<string, string | number> | undefined;
      let confirmed = false;
      worker.use(
        http.get(CONFIG_ENDPOINT.config(), () => HttpResponse.text(APPLIED, { headers: { ETag: APPLIED_ETAG } })),
        http.get(CONFIG_ENDPOINT.ruleSetFiles(), () => HttpResponse.json({ files: {}, etag: '"lists"' })),
        http.get(DAEMON_ENDPOINT.status(), () =>
          HttpResponse.json({ ...DAEMON_STATUS_FIXTURE, ...(transaction === undefined ? {} : { transaction }) })
        ),
        http.post('/api/apply', () => {
          transaction = {
            id: 'tx-geometry',
            phase: 'awaiting_confirm',
            window: CONFIRM_WINDOW_NS,
            sha256: 'a'.repeat(64),
          };
          return HttpResponse.json(transaction);
        }),
        http.post('/api/apply/tx-geometry/confirm', () => {
          confirmed = true;
          transaction = undefined;
          return new HttpResponse(null, { status: 204 });
        })
      );

      ConfigDocumentState.getState().load(APPLIED, APPLIED_ETAG);
      ConfigDocumentState.getState().replace(DRAFT);

      const onSpaceChange = vi.fn<(height: number) => void>();
      const { router, unmount } = renderWithRouter(() => (
        <ConfigApplyBar ChangeLink={TestChangeLink} onSpaceChange={onSpaceChange} />
      ));
      await act(async () => {
        await router.load();
      });

      const region = await screen.findByRole('region', { name: 'Применение конфига' });
      await document.fonts.ready;

      const more = () => within(region).getByRole('button', { name: 'Ещё действия с черновиком' });
      const dirty = () => within(region).getByText('Есть неприменённые изменения');
      const applyBtn = () => within(region).getByRole('button', { name: 'Применить' });

      const atRest = measurePhoneControls(width, region, [more(), dirty(), applyBtn()]);

      more().focus();
      expect(measurePhoneControls(width, region, [more(), dirty(), applyBtn()])).toEqual(atRest);

      await userEvent.keyboard('{Enter}');
      const discard = await screen.findByRole('menuitem', { name: 'Отменить правки' });
      await waitFor(() => {
        expect(discard).toHaveFocus();
      });
      const expanded = measurePhoneControls(width, region, [dirty(), applyBtn()]);
      expect(expanded).toEqual(atRest.slice(1));

      await userEvent.keyboard('{Escape}');
      await waitFor(() => {
        expect(screen.queryByRole('menuitem', { name: 'Отменить правки' })).not.toBeInTheDocument();
      });
      expect(more()).toHaveFocus();
      expect(measurePhoneControls(width, region, [more(), dirty(), applyBtn()])).toEqual(atRest);

      await userEvent.tab();
      expect(applyBtn()).toHaveFocus();

      await userEvent.keyboard('{Enter}');
      const summary = await screen.findByRole('dialog', { name: 'Что уйдёт на устройство' });
      await userEvent.click(within(summary).getByRole('button', { name: 'Применить' }));

      expect(await within(region).findByText(`${String(INITIAL_SECONDS)} с`)).toBeVisible();
      const confirmPrompt = () => within(region).getByRole('status');
      const keepButton = () => within(region).getByRole('button', { name: 'Связь есть, оставить' });
      const awaiting = measurePhoneControls(width, region, [confirmPrompt(), keepButton()]);

      keepButton().focus();
      expect(measurePhoneControls(width, region, [confirmPrompt(), keepButton()])).toEqual(awaiting);

      await act(async () => {
        await vi.advanceTimersByTimeAsync((INITIAL_SECONDS - ONE_DIGIT_SECONDS) * MS_PER_SECOND);
      });
      expect(await within(region).findByText(`${String(ONE_DIGIT_SECONDS)} с`)).toBeVisible();
      expect(measurePhoneControls(width, region, [confirmPrompt(), keepButton()])).toEqual(awaiting);

      await userEvent.keyboard('{Enter}');
      await waitFor(() => {
        expect(confirmed).toBe(true);
      });

      unmount();
    }
  );
});
