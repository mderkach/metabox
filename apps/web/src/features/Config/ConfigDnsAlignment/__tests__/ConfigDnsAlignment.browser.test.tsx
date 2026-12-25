import { worker } from '@test/browserWorker';
import { renderWithRouter } from '@test/renderWithRouter';
import { screen, within } from '@testing-library/react';
import { http, HttpResponse } from 'msw';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { page, userEvent } from 'vitest/browser';

import { ConfigDocumentState, ConfigDocumentStore } from '@entities/Config';
import { CONFIG_FIXTURE } from '@entities/Config/__tests__/Config.fixture';
import { DAEMON_ENDPOINT } from '@entities/Daemon';
import { DAEMON_STATUS_FIXTURE } from '@entities/Daemon/__tests__/Daemon.fixture';
import { ruleSetHandlers } from '@entities/RuleSet/__tests__/RuleSet.handlers';

import { ConfigDnsAlignmentBanner, ConfigDnsAlignmentJsonPanel } from '../index';

const STAND_JSON = JSON.stringify(CONFIG_FIXTURE, null, 2);

describe('ConfigDnsAlignment narrow viewport layout in Chromium', () => {
  beforeEach(() => {
    ConfigDocumentStore.getState().reset();
    worker.use(
      ...ruleSetHandlers,
      http.get(DAEMON_ENDPOINT.status(), () =>
        HttpResponse.json({
          ...DAEMON_STATUS_FIXTURE,
          core: { type: 'sing-box', variant: 'extended', version: '1.14.3-extended-2.7.3' },
        })
      )
    );
  });

  afterEach(() => {
    ConfigDocumentStore.getState().reset();
    document.documentElement.classList.remove('dark');
  });

  it.each(['light', 'dark'] as const)(
    'keeps expanded Banner and JsonPanel findings inside a 320 px viewport in %s theme',
    async (theme) => {
      await page.viewport(320, 568);
      document.documentElement.classList.toggle('dark', theme === 'dark');
      ConfigDocumentState.getState().load(STAND_JSON, '"stand-etag"');

      renderWithRouter(() => (
        <div className='flex w-full flex-col gap-4 overflow-x-hidden p-3'>
          <ConfigDnsAlignmentBanner text={STAND_JSON} />
          <ConfigDnsAlignmentJsonPanel text={STAND_JSON} onJumpPath={vi.fn<() => void>()} />
        </div>
      ));

      const detailsSummaries = await screen.findAllByText('Почему пути расходятся');
      await userEvent.click(detailsSummaries[0]);

      const openJsonBtn = screen.getByRole('button', { name: 'Показать и исправить' });
      await userEvent.click(openJsonBtn);

      expect(document.documentElement.scrollWidth).toBeLessThanOrEqual(320);
      const articles = screen.getAllByRole('article');
      expect(articles.length).toBeGreaterThan(0);
      for (const card of articles.slice(0, 2)) {
        const box = card.getBoundingClientRect();
        expect(box.x).toBeGreaterThanOrEqual(0);
        expect(box.right).toBeLessThanOrEqual(321);
      }
      expect(within(document.body).getAllByText(/example/).length).toBeGreaterThan(0);
    }
  );
});
