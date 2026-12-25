import { worker } from '@test/browserWorker';
import { measureTextContrast } from '@test/focusMeter';
import { renderWithRouter } from '@test/renderWithRouter';
import { screen, waitFor, within } from '@testing-library/react';
import { http, HttpResponse } from 'msw';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { page, userEvent } from 'vitest/browser';

import { CONFIG_ENDPOINT, ConfigDocumentState, findValue } from '@entities/Config';
import { createDeviceHandlers } from '@entities/Device/__tests__/Device.handlers';
import { parseRuleSearch } from '@entities/Rule';
import { Toaster } from '@shared/ui';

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

  afterEach(() => {
    document.documentElement.classList.remove('dark');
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

  it('inline rule editor works in a long filtered list on phone without horizontal overflow', async () => {
    await page.viewport(375, 812);
    const filteredRules = [
      { domain_suffix: ['alpha.example'], outbound: 'proxy' },
      { domain_suffix: ['beta.example'], outbound: 'proxy' },
      { domain_suffix: ['gamma.example'], outbound: 'proxy' },
      { source_ip_cidr: ['192.168.1.100/32'], outbound: 'direct' },
    ];
    worker.use(
      ...configHandlers(editConfig(filteredRules), {
        seconds: 3600,
        rules: filteredRules.map((_, index) => ({ index, hits: 1, counted: true })),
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

    const search = await screen.findByRole('textbox', { name: /Поиск/iu });
    await userEvent.fill(search, 'proxy');

    const table = await screen.findByRole('table', { name: 'Правила маршрутизации' });
    const targetRow = within(table).getByRole('button', { name: /alpha\.example → proxy, правило 1/ });
    const nextRow = within(table).getByRole('button', { name: /beta\.example → proxy, правило 2/ });
    targetRow.scrollIntoView({ block: 'nearest' });
    await userEvent.click(targetRow);

    const editor = await within(table).findByRole('region');
    const editorBox = editor.getBoundingClientRect();
    const nextRowBox = nextRow.getBoundingClientRect();
    expect(nextRowBox.y).toBeGreaterThanOrEqual(editorBox.bottom - 1);
    expect(document.documentElement.scrollWidth).toBeLessThanOrEqual(375);

    await userEvent.click(within(editor).getByRole('tab', { name: 'JSON' }));
    expect(
      (await within(editor).findByRole<HTMLTextAreaElement>('textbox', { name: /Правило \d+ текстом/ })).value
    ).toContain('proxy');

    await userEvent.click(within(editor).getByRole('tab', { name: 'Форма' }));
    await userEvent.fill(await within(editor).findByRole('textbox', { name: 'Имя' }), 'Filtered rule');
    await waitFor(() => {
      expect(ConfigDocumentState.getState().draft).toContain('Filtered rule');
    });
  });

  it('previews, confirms and undoes a destructive rule action change while keeping invalid JSON buffer', async () => {
    await page.viewport(375, 812);
    const rules = [{ source_ip_cidr: ['192.168.1.100/32'], outbound: 'direct' }];
    worker.use(
      ...configHandlers(editConfig(rules), { seconds: 3600, rules: [{ index: 0, hits: 1, counted: true }], final: 0 }),
      ...createDeviceHandlers(),
      emptyRuleSetsHandler
    );

    renderWithRouter(
      () => (
        <div className='flex h-svh flex-col overflow-hidden'>
          <EditorPage />
          <Toaster />
        </div>
      ),
      { validateSearch: parseRuleSearch }
    );

    await userEvent.click(await screen.findByRole('button', { name: /192\.168\.1\.100\/32 → direct, правило 1/ }));
    const editor = await screen.findByRole('region', { name: '192.168.1.100/32 → direct' });

    await userEvent.click(within(editor).getByRole('combobox', { name: 'Что делать' }));
    await userEvent.click(await screen.findByRole('option', { name: 'оборвать' }));

    const warning = await within(editor).findByRole('alert');
    expect(within(warning).getByRole('listitem')).toHaveTextContent('Куда отправить');
    expect(ConfigDocumentState.getState().draft).toBeNull();
    expect(document.documentElement.scrollWidth).toBeLessThanOrEqual(375);

    await userEvent.click(within(editor).getByRole('button', { name: 'Сменить действие' }));
    await waitFor(() => {
      expect(findValue(ConfigDocumentState.getState().draft ?? '', ['route', 'rules', 0])).toEqual({
        source_ip_cidr: ['192.168.1.100/32'],
        action: 'reject',
      });
    });

    await userEvent.click(screen.getByRole('tab', { name: 'JSON' }));
    const jsonInput = await screen.findByRole<HTMLTextAreaElement>('textbox', { name: /Правило 1 текстом/ });
    if (jsonInput.hasAttribute('readonly')) {
      await userEvent.click(screen.getByRole('button', { name: 'Показать секреты' }));
    }
    await userEvent.fill(jsonInput, '{ "action": ');
    expect(jsonInput).toHaveAttribute('aria-invalid', 'true');

    await userEvent.click(await screen.findByRole('button', { name: 'Отменить' }));
    expect(jsonInput).toHaveValue('{ "action": ');
    expect(jsonInput).toHaveAttribute('aria-invalid', 'true');

    await userEvent.click(screen.getByRole('tab', { name: 'Форма' }));
    const actionSelect = await screen.findByRole('combobox', { name: 'Что делать' });
    expect(within(actionSelect).getByText('направить через выход')).toBeVisible();
    expect(within(screen.getByRole('combobox', { name: 'Куда отправить' })).getByText('direct')).toBeVisible();
    expect(ConfigDocumentState.getState().draft).toBeNull();
  });

  it.each(['light', 'dark'] as const)(
    'the inline rule link to the whole config meets AA text contrast in the %s theme',
    async (theme) => {
      await page.viewport(375, 812);
      document.documentElement.classList.toggle('dark', theme === 'dark');
      const rules = [{ source_ip_cidr: ['192.168.1.100/32'], outbound: 'direct' }];
      worker.use(
        ...configHandlers(editConfig(rules), {
          seconds: 3600,
          rules: [{ index: 0, hits: 1, counted: true }],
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

      await userEvent.click(await screen.findByRole('button', { name: /192\.168\.1\.100\/32 → direct, правило 1/ }));
      const link = await screen.findByRole('link', { name: 'В общем конфиге' });
      expect(getComputedStyle(link).textDecorationLine).toContain('underline');
      expect(measureTextContrast(link)).toBeGreaterThanOrEqual(4.5);

      await userEvent.hover(link);
      expect(measureTextContrast(link)).toBeGreaterThanOrEqual(4.5);
    }
  );

  it('repairing stale rule JSON surfaces conflict alert and resolves intervening form edit', async () => {
    await page.viewport(1280, 800);
    const rules = [{ source_ip_cidr: ['192.168.1.100/32'], outbound: 'direct' }];
    worker.use(
      ...configHandlers(editConfig(rules), { seconds: 3600, rules: [{ index: 0, hits: 1, counted: true }], final: 0 }),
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

    await userEvent.click(await screen.findByRole('button', { name: /192\.168\.1\.100\/32 → direct, правило 1/ }));
    await userEvent.click(screen.getByRole('tab', { name: 'JSON' }));

    const jsonInput = await screen.findByRole<HTMLTextAreaElement>('textbox', { name: /Правило 1 текстом/ });
    const originalJson = jsonInput.value;
    await userEvent.fill(jsonInput, originalJson.slice(0, -1));
    expect(jsonInput).toHaveAttribute('aria-invalid', 'true');

    await userEvent.click(screen.getByRole('tab', { name: 'Форма' }));
    await userEvent.click(await screen.findByRole('combobox', { name: 'Куда отправить' }));
    await userEvent.click(await screen.findByRole('option', { name: 'proxy' }));
    await waitFor(() => {
      expect(findValue(ConfigDocumentState.getState().draft ?? '', ['route', 'rules', 0, 'outbound'])).toBe('proxy');
    });

    await userEvent.click(screen.getByRole('tab', { name: 'JSON' }));
    const editedJson = await screen.findByRole<HTMLTextAreaElement>('textbox', { name: /Правило 1 текстом/ });
    if (editedJson.hasAttribute('readonly')) {
      await userEvent.click(screen.getByRole('button', { name: 'Показать секреты' }));
    }
    expect(editedJson).toHaveValue(originalJson.slice(0, -1));
    await userEvent.fill(editedJson, originalJson);

    const conflict = await screen.findByRole('alert');
    await userEvent.click(within(conflict).getByRole('button', { name: 'Заменить текстом JSON' }));
    await waitFor(() => {
      expect(findValue(ConfigDocumentState.getState().draft ?? CONFIG, ['route', 'rules', 0, 'outbound'])).toBe(
        'direct'
      );
    });
  });

  it('Editor stages a new domain rule with the name entered before its first condition', async () => {
    await page.viewport(1280, 800);
    const rules = [{ source_ip_cidr: ['192.168.1.100/32'], outbound: 'direct' }];
    worker.use(
      ...configHandlers(editConfig(rules), { seconds: 3600, rules: [{ index: 0, hits: 1, counted: true }], final: 0 }),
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

    await userEvent.click(await screen.findByRole('button', { name: 'Добавить правило' }));
    const nameInput = await screen.findByRole('textbox', { name: 'Имя' });
    await userEvent.fill(nameInput, 'New domain rule');
    expect(ConfigDocumentState.getState().draft).toBeNull();

    await userEvent.click(screen.getByRole('combobox', { name: 'Добавить условие' }));
    await userEvent.click(await screen.findByRole('option', { name: 'Домен' }));

    const domainInput = await screen.findByRole('combobox', { name: /^Домен$/ });
    await userEvent.type(domainInput, 'new-rule.example{Enter}');
    await userEvent.keyboard('{Escape}');

    await waitFor(() => {
      expect(ConfigDocumentState.getState().draft ?? '').toContain('// New domain rule');
    });
    expect(ConfigDocumentState.getState().draft ?? '').toContain('new-rule.example');
  });
});
