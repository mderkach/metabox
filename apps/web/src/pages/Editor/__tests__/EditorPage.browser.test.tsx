import { worker } from '@test/browserWorker';
import { renderWithRouter } from '@test/renderWithRouter';
import { screen, waitFor, within } from '@testing-library/react';
import { http, HttpResponse } from 'msw';
import { beforeEach, describe, expect, it } from 'vitest';
import { page, userEvent } from 'vitest/browser';

import { CONFIG_ENDPOINT, ConfigDocumentState } from '@entities/Config';
import { createDeviceHandlers } from '@entities/Device/__tests__/Device.handlers';
import { parseRuleSearch } from '@entities/Rule';

import { EditorPage } from '../ui/EditorPage';
import { CONFIG, configHandlers, editConfig, HITS } from './EditorPage.fixture';

function countVisiblePopupOptions(listbox: HTMLElement): number {
  const popup = listbox.getBoundingClientRect();

  return within(listbox)
    .getAllByRole('option')
    .filter((option) => {
      const bounds = option.getBoundingClientRect();
      const center = document.elementFromPoint(bounds.x + bounds.width / 2, bounds.y + bounds.height / 2);

      return (
        bounds.height >= 28 &&
        bounds.top >= popup.top - 1 &&
        bounds.bottom <= Math.min(popup.bottom + 1, window.innerHeight) &&
        option.contains(center)
      );
    }).length;
}

const emptyRuleSetsHandler = http.get(CONFIG_ENDPOINT.ruleSetFiles(), () =>
  HttpResponse.json({ files: {}, etag: '"lists"' })
);

describe('EditorPage responsive layout, hit footer and LAN-device facet popovers', () => {
  beforeEach(() => {
    ConfigDocumentState.getState().reset();
  });

  it('shows three touch options at the bottom of the rule sheet without horizontal overflow at 375 px', async () => {
    await page.viewport(375, 812);
    const rules = [
      { source_ip_cidr: ['192.168.1.100/32'], outbound: 'direct' },
      { domain_suffix: ['example.org'], outbound: 'proxy' },
    ];
    worker.use(
      ...configHandlers(editConfig(rules), {
        seconds: 3600,
        rules: [
          { index: 0, hits: 10, counted: true },
          { index: 1, hits: 5, counted: true },
        ],
        final: 0,
      }),
      ...createDeviceHandlers(),
      emptyRuleSetsHandler
    );

    renderWithRouter(
      () => (
        <div className='flex h-svh flex-col overflow-hidden'>
          <EditorPage />
        </div>
      ),
      { validateSearch: parseRuleSearch }
    );

    const row = await screen.findByRole('button', { name: /192\.168\.1\.100\/32 → direct, правило 1/ });
    await userEvent.click(row);

    const field = await screen.findByRole('combobox', { name: 'Устройство или адрес источника' });
    field.scrollIntoView({ block: 'nearest' });
    await userEvent.click(field);

    const suggestions = await screen.findByRole('listbox', { name: 'Устройство или адрес источника: подсказки' });
    await waitFor(() => {
      expect(countVisiblePopupOptions(suggestions)).toBeGreaterThanOrEqual(3);
    });

    await userEvent.click(within(suggestions).getByRole('option', { name: 'iphone-guest 192.168.1.120' }));
    await userEvent.keyboard('{Escape}');
    expect(field).toHaveFocus();
    expect(document.documentElement.scrollWidth).toBeLessThanOrEqual(375);
  });

  it.each([1440, 375])(
    'rule list footer shows hit count duration and restart notice at %i px without overlap',
    async (width) => {
      await page.viewport(width, 812);
      worker.use(...configHandlers(CONFIG, HITS), ...createDeviceHandlers(), emptyRuleSetsHandler);

      renderWithRouter(
        () => (
          <div className='flex h-svh flex-col overflow-hidden'>
            <EditorPage />
          </div>
        ),
        { validateSearch: parseRuleSearch }
      );

      await screen.findByRole('table', { name: 'Правила маршрутизации' });
      const status = await screen.findByRole('status');
      const notice = await screen.findByText('Срабатывания за 2 ч · сбрасываются при перезапуске демона');
      await document.fonts.ready;

      expect(document.documentElement.scrollWidth).toBeLessThanOrEqual(width);

      const statusBox = status.getBoundingClientRect();
      const noticeBox = notice.getBoundingClientRect();
      expect(noticeBox.x).toBeGreaterThanOrEqual(0);
      expect(noticeBox.right).toBeLessThanOrEqual(width + 1);

      const sideBySide = noticeBox.x >= statusBox.right - 1;
      const wrappedBelow = noticeBox.y >= statusBox.bottom - 1;
      expect(sideBySide || wrappedBelow).toBe(true);
    }
  );

  it('filters by LAN device with keyboard focus return and zero horizontal overflow at 320 px', async () => {
    await page.viewport(320, 568);
    const deviceFacetRules = [
      { source_ip_cidr: ['192.168.1.60/32'], outbound: 'proxy' },
      { source_ip_cidr: ['192.168.1.0/24'], outbound: 'direct' },
      { source_mac_address: ['aa:bb:cc:00:0f:ff'], outbound: 'direct' },
      { domain_suffix: ['example.org'], outbound: 'proxy' },
    ];
    worker.use(
      ...configHandlers(editConfig(deviceFacetRules), {
        seconds: 3600,
        rules: deviceFacetRules.map((_, index) => ({ index, hits: 1, counted: true })),
        final: 0,
      }),
      ...createDeviceHandlers(),
      emptyRuleSetsHandler
    );

    renderWithRouter(
      () => (
        <div className='flex h-svh flex-col overflow-hidden'>
          <EditorPage />
        </div>
      ),
      { validateSearch: parseRuleSearch }
    );

    const trigger = await screen.findByRole('button', { name: 'Устройства' });
    expect(document.documentElement.scrollWidth).toBeLessThanOrEqual(320);

    await userEvent.click(trigger);
    const listbox = await screen.findByRole('listbox', { name: 'Устройства' });
    const listBox = listbox.getBoundingClientRect();
    expect(listBox.x).toBeGreaterThanOrEqual(0);
    expect(listBox.right).toBeLessThanOrEqual(321);
    expect(document.documentElement.scrollWidth).toBeLessThanOrEqual(320);

    await userEvent.click(await within(listbox).findByRole('option', { name: /Ноутбук/ }));
    expect(within(await screen.findByRole('status')).getByText('Показано 2 из 4')).toBeVisible();

    await userEvent.keyboard('{Escape}');
    await waitFor(() => {
      expect(screen.queryByRole('listbox', { name: 'Устройства' })).not.toBeInTheDocument();
    });
    expect(screen.getByRole('button', { name: 'Устройства: Ноутбук' })).toHaveFocus();
    expect(document.documentElement.scrollWidth).toBeLessThanOrEqual(320);
  });

  it('desktop add action stays reachable while editing an inline rule at 1280 px', async () => {
    await page.viewport(1280, 800);
    const rules = [
      { source_ip_cidr: ['192.168.1.100/32'], outbound: 'direct' },
      { domain_suffix: ['example.org'], outbound: 'proxy' },
    ];
    worker.use(
      ...configHandlers(editConfig(rules), {
        seconds: 3600,
        rules: [
          { index: 0, hits: 10, counted: true },
          { index: 1, hits: 5, counted: true },
        ],
        final: 0,
      }),
      ...createDeviceHandlers(),
      emptyRuleSetsHandler
    );

    renderWithRouter(
      () => (
        <div className='flex h-svh flex-col overflow-hidden'>
          <EditorPage />
        </div>
      ),
      { validateSearch: parseRuleSearch }
    );

    const row = await screen.findByRole('button', { name: /192\.168\.1\.100\/32 → direct, правило 1/ });
    await userEvent.click(row);
    expect(await screen.findByRole('region', { name: '192.168.1.100/32 → direct' })).toBeVisible();

    await userEvent.click(screen.getByRole('button', { name: 'Добавить правило' }));
    expect(
      await screen.findByText(
        'Правило появится в черновике, когда у него будет условие или сет правил: без условий оно забрало бы весь трафик.'
      )
    ).toBeVisible();
    expect(ConfigDocumentState.getState().draft).toBeNull();
  });
});
