import { useQueryClient } from '@tanstack/react-query';
import { renderWithRouter } from '@test/renderWithRouter';
import { server } from '@test/server';
import { mockVirtualSizes } from '@test/virtualSizes';
import { act, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { http, HttpResponse } from 'msw';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { ConfigDocumentState, findValue } from '@entities/Config';
import { CONFIG_ENDPOINT, CONFIG_QUERY } from '@entities/Config';
import { createDeviceHandlers } from '@entities/Device/__tests__/Device.handlers';
import { parseRuleSearch } from '@entities/Rule';
import { PANEL_AS_SHEET } from '@shared/lib/media';

import { toSelectedRuleId } from '../lib/Editor.selection';
import { EditorPage } from '../ui/EditorPage';
import {
  CONFIG,
  configHandlers,
  draftRules,
  EDIT_RULES,
  editConfig,
  HITS,
  RECOGNIZED_CONFIG,
} from './EditorPage.fixture';

function serveConfig(text = CONFIG, hits: typeof HITS = HITS) {
  server.use(...configHandlers(text, hits));
}

describe('rules screen', () => {
  beforeEach(() => {
    ConfigDocumentState.getState().reset();
    mockVirtualSizes();
    serveConfig();
  });

  it('the header names the columns, the footer counts the rules', async () => {
    renderWithRouter(EditorPage);

    const table = await screen.findByRole('table', { name: 'Правила маршрутизации' });

    expect(
      within(table)
        .getAllByRole('columnheader')
        .map((cell) => cell.textContent)
    ).toEqual(['№', 'Условия', 'Действие', 'Сработало']);
    expect(screen.getByRole('status')).toHaveTextContent('3 правила');
  });

  it('above the list names the rule check order', async () => {
    renderWithRouter(EditorPage);

    expect(await screen.findByText('сверху вниз, срабатывает первое подходящее')).toBeInTheDocument();
  });

  it('shows the hit count in the rule row', async () => {
    renderWithRouter(EditorPage);

    const table = await screen.findByRole('table', { name: 'Правила маршрутизации' });
    const [, firstRow] = within(table).getAllByRole('row');

    await waitFor(() => {
      expect(firstRow).toHaveTextContent('1 234');
    });
  });

  it('shows how long hits are counted and that a daemon restart resets them', async () => {
    renderWithRouter(EditorPage);

    expect(await screen.findByText('Срабатывания за 2 ч · сбрасываются при перезапуске демона')).toBeInTheDocument();
  });

  it('a rule the core does not show in the connection list gets "not visible", not zero', async () => {
    renderWithRouter(EditorPage);

    const table = await screen.findByRole('table', { name: 'Правила маршрутизации' });
    const [, , dnsRow] = within(table).getAllByRole('row');

    await waitFor(() => {
      expect(dnsRow).toHaveTextContent('—');
    });
    expect(
      within(dnsRow).getByRole('button', { name: /^ядро не считает срабатывания таких правил/ })
    ).toBeInTheDocument();
  });

  it('a process on another config does not hand its count to the rows of this one', async () => {
    serveConfig(CONFIG, { ...HITS, rules: HITS.rules.slice(0, 2) });

    renderWithRouter(EditorPage);

    expect(
      await screen.findByText('Ядро работает с другой версией конфига. Счётчики срабатываний скрыты.')
    ).toBeInTheDocument();
    expect(screen.queryByRole('columnheader', { name: 'Сработало' })).not.toBeInTheDocument();
  });

  it('search filters rows, the footer reports both values', async () => {
    const user = userEvent.setup();

    renderWithRouter(EditorPage);

    await user.type(await screen.findByRole('textbox', { name: 'Поиск по правилам' }), 'github');

    expect(screen.getByRole('status')).toHaveTextContent('Показано 1 из 3');
  });

  it('filtering down to nothing and back keeps the draft clean and the rule the schema did not accept', async () => {
    const user = userEvent.setup();

    renderWithRouter(EditorPage);

    const search = await screen.findByRole('textbox', { name: 'Поиск по правилам' });

    await user.type(search, 'no-such-rule');

    expect(screen.queryByRole('button', { name: /, правило 3(,|$)/ })).not.toBeInTheDocument();

    await user.clear(search);

    expect(await screen.findByRole('button', { name: /, правило 3(,|$)/ })).toBeInTheDocument();
    expect(screen.getAllByRole('button', { name: /, правило \d+(,|$)/ })).toHaveLength(3);
    expect(ConfigDocumentState.getState().draft).toBeNull();
  });

  it('opens the panel from a rule row and closes it', async () => {
    const user = userEvent.setup();

    renderWithRouter(EditorPage);

    await user.click(await screen.findByRole('button', { name: /, правило 1(,|$)/ }));

    const panel = await within(await screen.findByRole('table', { name: 'Правила маршрутизации' })).findByRole(
      'region'
    );

    expect(within(panel).getByText('Правило 1', { selector: 'p' })).toBeInTheDocument();

    await user.click(within(panel).getByRole('button', { name: 'Закрыть панель' }));

    expect(
      within(screen.getByRole('table', { name: 'Правила маршрутизации' })).queryByRole('region')
    ).not.toBeInTheDocument();
  });

  it('the arrow keys move between rule rows and Enter opens the rule in focus', async () => {
    const user = userEvent.setup();

    renderWithRouter(EditorPage);

    (await screen.findByRole('button', { name: /, правило 1(,|$)/ })).focus();
    await user.keyboard('{ArrowDown}{ArrowDown}{ArrowUp}');

    expect(screen.getByRole('button', { name: /, правило 2(,|$)/ })).toHaveFocus();

    await user.keyboard('{Enter}');

    const panel = await within(await screen.findByRole('table', { name: 'Правила маршрутизации' })).findByRole(
      'region'
    );

    expect(within(panel).getByText('Правило 2', { selector: 'p' })).toBeInTheDocument();
  });

  it('focus moves into the panel, and Escape closes it and returns focus to the row', async () => {
    const user = userEvent.setup();

    renderWithRouter(EditorPage);

    const ruleButton = await screen.findByRole('button', { name: /, правило 1(,|$)/ });

    await user.click(ruleButton);

    const panel = await within(await screen.findByRole('table', { name: 'Правила маршрутизации' })).findByRole(
      'region'
    );

    expect(within(panel).getByRole('heading', { name: 'github → proxy' })).toHaveFocus();

    await user.keyboard('{Escape}');

    expect(
      within(screen.getByRole('table', { name: 'Правила маршрутизации' })).queryByRole('region')
    ).not.toBeInTheDocument();

    expect(screen.getByRole('button', { name: /, правило 1(,|$)/ })).toHaveFocus();
  });

  it('the close button returns focus to the row the panel was opened from', async () => {
    const user = userEvent.setup();

    renderWithRouter(EditorPage);

    const ruleButton = await screen.findByRole('button', { name: /, правило 3(,|$)/ });

    await user.click(ruleButton);
    await user.click(
      within(
        await within(await screen.findByRole('table', { name: 'Правила маршрутизации' })).findByRole('region')
      ).getByRole('button', { name: 'Закрыть панель' })
    );

    expect(screen.getByRole('button', { name: /, правило 3(,|$)/ })).toHaveFocus();
  });

  it('the outbound form opens on the value from the config and writes nothing until a change', async () => {
    const user = userEvent.setup();

    renderWithRouter(EditorPage);

    await user.click(await screen.findByRole('button', { name: /, правило 1(,|$)/ }));

    const panel = await within(await screen.findByRole('table', { name: 'Правила маршрутизации' })).findByRole(
      'region'
    );

    expect(within(panel).getByRole('combobox', { name: 'Куда отправить' })).toHaveTextContent('proxy');
    expect(ConfigDocumentState.getState().draft).toBeNull();
  });

  it('an unrecognized node gets no form, but is edited as text', async () => {
    const user = userEvent.setup();

    renderWithRouter(EditorPage);

    await user.click(await screen.findByRole('button', { name: /, правило 3(,|$)/ }));

    const panel = await within(await screen.findByRole('table', { name: 'Правила маршрутизации' })).findByRole(
      'region'
    );

    expect(within(panel).getByText('только текстом')).toBeInTheDocument();
    expect(within(panel).getByRole('tab', { name: 'Форма' })).toHaveAttribute('aria-disabled', 'true');
    expect(within(panel).getByRole('textbox', { name: 'Правило 3 текстом' })).toBeInTheDocument();
  });

  it('broken node JSON does not erase the input and does not go into the draft', async () => {
    const user = userEvent.setup();

    renderWithRouter(EditorPage);

    await user.click(await screen.findByRole('button', { name: /, правило 2(,|$)/ }));

    const panel = await within(await screen.findByRole('table', { name: 'Правила маршрутизации' })).findByRole(
      'region'
    );

    await user.click(within(panel).getByRole('tab', { name: 'JSON' }));

    const editor = within(panel).getByRole('textbox', { name: 'Правило 2 текстом' });

    await user.clear(editor);
    await user.type(editor, '{{ "port": ');

    expect(await within(panel).findByText(/В черновик не записано/)).toBeInTheDocument();
    expect(editor).toHaveValue('{ "port": ');
    expect(ConfigDocumentState.getState().draft).toBeNull();
  });

  it('switching the rule reloads the panel: the node text is taken from the new rule', async () => {
    const user = userEvent.setup();

    renderWithRouter(EditorPage);

    await user.click(await screen.findByRole('button', { name: /, правило 1(,|$)/ }));

    const panel = await within(await screen.findByRole('table', { name: 'Правила маршрутизации' })).findByRole(
      'region'
    );

    await user.click(within(panel).getByRole('tab', { name: 'JSON' }));

    expect(within(panel).getByRole('textbox', { name: 'Правило 1 текстом' })).toHaveValue(
      JSON.stringify({ rule_set: ['github'], outbound: 'proxy' }, null, 2)
    );

    await user.click(screen.getByRole('button', { name: /, правило 2(,|$)/ }));

    // The panel is recreated and opened on the form: choose the tab again.
    await user.click(
      within(
        await within(await screen.findByRole('table', { name: 'Правила маршрутизации' })).findByRole('region')
      ).getByRole('tab', { name: 'JSON' })
    );

    expect(await screen.findByRole('textbox', { name: 'Правило 2 текстом' })).toHaveValue(
      JSON.stringify({ port: 53, action: 'hijack-dns' }, null, 2)
    );
  });

  it('an unrecognized node is written to the draft: only sing-box check may forbid it', async () => {
    const user = userEvent.setup();

    renderWithRouter(EditorPage);

    await user.click(await screen.findByRole('button', { name: /, правило 3(,|$)/ }));

    const panel = await within(await screen.findByRole('table', { name: 'Правила маршрутизации' })).findByRole(
      'region'
    );
    const editor = within(panel).getByRole('textbox', { name: 'Правило 3 текстом' });

    if (editor.hasAttribute('readonly')) {
      await user.click(within(panel).getByRole('button', { name: 'Показать секреты' }));
    }

    await user.clear(editor);
    await user.type(editor, '{{ "action": "quantum-teleport", "port": 443 }');

    await waitFor(() => {
      expect(ConfigDocumentState.getState().draft).not.toBeNull();
    });

    expect(within(panel).getByText('Правило записано в черновик как JSON')).toBeInTheDocument();
    const draft: unknown = JSON.parse(ConfigDocumentState.getState().draft ?? '');

    expect(findValue(JSON.stringify(draft), ['route', 'rules', 2])).toEqual({
      action: 'quantum-teleport',
      port: 443,
    });
  });

  it('a source failure shows the reason and a retry, not an empty list', async () => {
    const user = userEvent.setup();

    server.use(
      http.get(CONFIG_ENDPOINT.config(), () =>
        HttpResponse.json({ code: 'config_missing', message: 'config not found' }, { status: 404 })
      )
    );

    renderWithRouter(EditorPage);

    expect(await screen.findByText('Не удалось загрузить конфиг')).toBeInTheDocument();
    expect(screen.getByText('конфига на устройстве нет')).toBeInTheDocument();

    serveConfig();
    await user.click(screen.getByRole('button', { name: 'Повторить' }));

    expect(await screen.findByRole('table', { name: 'Правила маршрутизации' })).toBeInTheDocument();
  });

  it('a config without rules says so instead of showing an empty space', async () => {
    serveConfig(JSON.stringify({ outbounds: [{ type: 'direct', tag: 'direct' }] }));

    renderWithRouter(EditorPage);

    expect(await screen.findByText('Правил нет')).toBeInTheDocument();
  });

  it('route scalars are edited by the form above the rules: route.final changes, the rules are intact', async () => {
    const user = userEvent.setup();

    serveConfig(RECOGNIZED_CONFIG);
    renderWithRouter(EditorPage);

    const settings = within(await screen.findByRole('region', { name: 'Параметры маршрутизации' }));

    await user.click(settings.getByRole('button', { name: 'Параметры маршрутизации' }));
    await user.click(settings.getByRole('button', { name: /^Ещё параметры/ }));
    await user.type(settings.getByRole('textbox', { name: 'Выход по умолчанию' }), 'proxy');

    await waitFor(() => {
      expect(findValue(ConfigDocumentState.getState().draft ?? '', ['route', 'final'])).toBe('proxy');
    });
    expect(findValue(ConfigDocumentState.getState().draft ?? '', ['route', 'rules', 0, 'outbound'])).toBe('proxy');
  });
});

describe('rule list editing', () => {
  beforeEach(() => {
    ConfigDocumentState.getState().reset();
    mockVirtualSizes();
    serveConfig(editConfig(EDIT_RULES));
  });

  it('names an action in words in the outbound filter and in the row, not as an outbound', async () => {
    const user = userEvent.setup();

    renderWithRouter(EditorPage);

    await user.click(await screen.findByRole('button', { name: 'Действия правил' }));

    const targets = await screen.findByRole('listbox', { name: 'Действия правил' });

    expect(within(targets).getByRole('option', { name: /перехватить DNS/ })).toBeInTheDocument();
    expect(within(targets).queryByRole('option', { name: /hijack-dns/ })).not.toBeInTheDocument();
    expect(screen.getByRole('button', { name: '53 → перехватить DNS, правило 2' })).toBeInTheDocument();
  });

  it('the outbound facet selects several outbounds at once and keeps them in the address', async () => {
    const user = userEvent.setup();
    const { router } = renderWithRouter(EditorPage, { validateSearch: parseRuleSearch });

    await user.click(await screen.findByRole('button', { name: 'Действия правил' }));

    const targets = await screen.findByRole('listbox', { name: 'Действия правил' });

    expect(targets).toHaveAttribute('aria-multiselectable', 'true');

    await user.click(within(targets).getByRole('option', { name: /proxy/ }));

    expect(await screen.findByRole('status')).toHaveTextContent('Показано 1 из 3');
    expect(router.state.location.search).toEqual({ target: 'proxy' });

    await user.click(within(targets).getByRole('option', { name: /direct/ }));

    expect(await screen.findByRole('status')).toHaveTextContent('Показано 2 из 3');
    expect(router.state.location.search).toEqual({ target: ['proxy', 'direct'] });
    expect(screen.getByRole('button', { name: 'Действия правил: выбрано 2' })).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: /, правило 2(,|$)/ })).not.toBeInTheDocument();
  });

  it('opens with the outbounds selected in the address, and the search narrows their counters', async () => {
    const user = userEvent.setup();

    renderWithRouter(EditorPage, { validateSearch: parseRuleSearch, initialEntry: '/?target=hijack-dns' });

    expect(await screen.findByRole('button', { name: '53 → перехватить DNS, правило 2' })).toBeInTheDocument();
    expect(screen.getByRole('status')).toHaveTextContent('Показано 1 из 3');

    await user.type(screen.getByRole('textbox', { name: 'Поиск по правилам' }), 'github');
    await user.click(screen.getByRole('button', { name: 'Действия правил: перехватить DNS' }));

    const targets = await screen.findByRole('listbox', { name: 'Действия правил' });

    expect(within(targets).getByRole('option', { name: /proxy/ })).toHaveTextContent(/1$/);
    expect(within(targets).getByRole('option', { name: /перехватить DNS/ })).toHaveTextContent(/0$/);
  });

  it('opens filtered by an outbound from the address, lets the user add and reset filters, and keeps the draft clean', async () => {
    const user = userEvent.setup();
    const text = editConfig([
      ...EDIT_RULES,
      { domain_suffix: ['legacy.example'], outbound: 'proxy', action: 'future-route' },
      { action: 'quantum-teleport' },
    ]);

    serveConfig(text);
    const { router } = renderWithRouter(EditorPage, {
      validateSearch: parseRuleSearch,
      initialEntry: '/?target=proxy',
    });

    expect(await screen.findByRole('button', { name: 'Действия правил: proxy' })).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'github → proxy, правило 1' })).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'legacy.example → proxy, правило 4' })).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: /, правило 2(,|$)/ })).not.toBeInTheDocument();
    expect(screen.queryByRole('button', { name: /, правило 3(,|$)/ })).not.toBeInTheDocument();
    expect(screen.queryByRole('button', { name: /, правило 5(,|$)/ })).not.toBeInTheDocument();
    expect(screen.getByRole('status')).toHaveTextContent('Показано 2 из 5');
    expect(ConfigDocumentState.getState().draft).toBeNull();

    await user.click(screen.getByRole('button', { name: 'Действия правил: proxy' }));

    const targets = await screen.findByRole('listbox', { name: 'Действия правил' });

    expect(within(targets).getByRole('option', { name: /proxy/ })).toHaveAttribute('aria-selected', 'true');
    expect(within(targets).getByRole('option', { name: /proxy/ })).toHaveTextContent(/2$/);
    expect(within(targets).getByRole('option', { name: /direct/ })).toHaveTextContent(/1$/);

    await user.click(within(targets).getByRole('option', { name: /direct/ }));

    expect(await screen.findByRole('status')).toHaveTextContent('Показано 3 из 5');
    expect(router.state.location.search).toEqual({ target: ['proxy', 'direct'] });
    expect(screen.getByRole('button', { name: 'example.org → direct, правило 3' })).toBeInTheDocument();

    await user.click(screen.getByRole('button', { name: 'Сбросить' }));

    expect(await screen.findByRole('status')).toHaveTextContent('5 правил');
    expect(router.state.location.search).toEqual({});
    expect(screen.getByRole('button', { name: 'Действия правил' })).toBeInTheDocument();
    expect(screen.getByRole('button', { name: /, правило 5(,|$)/ })).toBeInTheDocument();
    expect(ConfigDocumentState.getState().draft).toBeNull();
    expect(ConfigDocumentState.getState().applied).toBe(text);
  });

  it('opens only rules for the linked outbound when a standalone action has the same name', async () => {
    const user = userEvent.setup();
    serveConfig(editConfig([...EDIT_RULES, { domain_suffix: ['dns.example'], outbound: 'hijack-dns' }]));
    const { router } = renderWithRouter(EditorPage, {
      validateSearch: parseRuleSearch,
      initialEntry: '/?target=hijack-dns&targetKind=outbound',
    });

    const facet = await screen.findByRole('button', { name: 'Действия правил: hijack-dns' });
    expect(screen.getByRole('button', { name: 'dns.example → hijack-dns, правило 4' })).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: '53 → перехватить DNS, правило 2' })).not.toBeInTheDocument();
    expect(screen.getByRole('status')).toHaveTextContent('Показано 1 из 4');

    await user.click(facet);

    const targets = await screen.findByRole('listbox', { name: 'Действия правил' });
    expect(within(targets).getByRole('option', { name: /hijack-dns/ })).toHaveTextContent(/1$/);
    expect(within(targets).queryByRole('option', { name: /перехватить DNS/ })).not.toBeInTheDocument();

    await user.click(within(targets).getByRole('option', { name: /direct/ }));

    expect(screen.getByRole('status')).toHaveTextContent('Показано 2 из 4');
    expect(router.state.location.search).toEqual({ target: ['hijack-dns', 'direct'], targetKind: 'outbound' });

    await user.click(screen.getByRole('button', { name: 'Сбросить' }));

    expect(screen.getByRole('status')).toHaveTextContent('4 правила');
    expect(router.state.location.search).toEqual({});
    expect(screen.getByRole('button', { name: '53 → перехватить DNS, правило 2' })).toBeInTheDocument();
    expect(ConfigDocumentState.getState().draft).toBeNull();
  });

  it('an outbound from the address with no matching rules shows the empty filter state and reset clears the address', async () => {
    const user = userEvent.setup();
    const { router } = renderWithRouter(EditorPage, {
      validateSearch: parseRuleSearch,
      initialEntry: '/?target=germany',
    });

    expect(await screen.findByRole('button', { name: 'Действия правил: germany' })).toBeInTheDocument();
    expect(screen.getByText('Ничего не нашлось по этому запросу.')).toBeInTheDocument();
    expect(screen.getByRole('status')).toHaveTextContent('Показано 0 из 3');

    await user.click(screen.getByRole('button', { name: 'Сбросить отбор' }));

    expect(await screen.findByRole('status')).toHaveTextContent('3 правила');
    expect(router.state.location.search).toEqual({});
    expect(ConfigDocumentState.getState().draft).toBeNull();
  });

  it('filters rules by LAN device with deviceLabel names, combines facets, and persists in the address', async () => {
    const user = userEvent.setup();
    const deviceRules = [
      { source_ip_cidr: ['192.168.1.60/32'], outbound: 'proxy' },
      { source_ip_cidr: ['192.168.1.0/24'], outbound: 'direct' },
      { source_mac_address: ['aa:bb:cc:00:0f:ff'], outbound: 'direct' },
      { domain_suffix: ['example.org'], outbound: 'proxy' },
    ];

    serveConfig(editConfig(deviceRules));
    server.use(...createDeviceHandlers());
    const { router } = renderWithRouter(EditorPage, { validateSearch: parseRuleSearch });

    const devicesButton = await screen.findByRole('button', { name: 'Устройства' });
    await user.click(devicesButton);

    const list = await screen.findByRole('listbox', { name: 'Устройства' });

    expect(list).toHaveAttribute('aria-multiselectable', 'true');
    const laptopOption = await within(list).findByRole('option', { name: /Ноутбук/ });
    expect(laptopOption).toHaveTextContent('192.168.1.602');
    expect(within(list).getByRole('option', { name: /Принтер/ })).toHaveTextContent('aa:bb:cc:00:0f:ff1');
    expect(within(list).getByRole('option', { name: /192\.168\.1\.36/ })).toHaveTextContent(/^192\.168\.1\.361$/);

    await user.click(laptopOption);

    expect(await screen.findByRole('status')).toHaveTextContent('Показано 2 из 4');
    expect(router.state.location.search).toEqual({ device: 'aa:bb:cc:00:00:70' });
    expect(screen.getByRole('button', { name: 'Устройства: Ноутбук' })).toBeInTheDocument();

    // Multi-select combines devices with OR.
    await user.click(within(list).getByRole('option', { name: /Принтер/ }));

    expect(await screen.findByRole('status')).toHaveTextContent('Показано 3 из 4');
    expect(router.state.location.search).toEqual({ device: ['aa:bb:cc:00:00:70', 'aa:bb:cc:00:0f:ff'] });
    expect(screen.getByRole('button', { name: 'Устройства: выбрано 2' })).toBeInTheDocument();

    // Combining with Rule actions narrows with AND and updates device counters cleanly.
    await user.keyboard('{Escape}');
    await user.click(screen.getByRole('button', { name: 'Действия правил' }));
    const targets = await screen.findByRole('listbox', { name: 'Действия правил' });
    await user.click(within(targets).getByRole('option', { name: /proxy/ }));

    expect(await screen.findByRole('status')).toHaveTextContent('Показано 1 из 4');
    expect(router.state.location.search).toEqual({
      device: ['aa:bb:cc:00:00:70', 'aa:bb:cc:00:0f:ff'],
      target: 'proxy',
    });

    await user.keyboard('{Escape}');
    await user.click(screen.getByRole('button', { name: 'Устройства: выбрано 2' }));
    expect(
      within(await screen.findByRole('listbox', { name: 'Устройства' })).getByRole('option', { name: /Принтер/ })
    ).toHaveTextContent(/0$/);

    await user.click(screen.getByRole('button', { name: 'Сбросить' }));
    expect(await screen.findByRole('status')).toHaveTextContent('Показано 2 из 4');
    expect(router.state.location.search).toEqual({ target: 'proxy' });
    expect(ConfigDocumentState.getState().draft).toBeNull();
  });

  it('opens filtered by ?device=<ip> from the address and search matches rules by device name', async () => {
    const user = userEvent.setup();
    const deviceRules = [
      { source_ip_cidr: ['192.168.1.60/32'], outbound: 'proxy' },
      { domain_suffix: ['example.org'], outbound: 'direct' },
    ];

    serveConfig(editConfig(deviceRules));
    server.use(...createDeviceHandlers());
    const { router } = renderWithRouter(EditorPage, {
      validateSearch: parseRuleSearch,
      initialEntry: '/?device=192.168.1.60',
    });

    expect(await screen.findByRole('button', { name: 'Устройства: Ноутбук' })).toBeInTheDocument();
    expect(screen.getByRole('status')).toHaveTextContent('Показано 1 из 2');

    await user.click(screen.getByRole('button', { name: 'Устройства: Ноутбук' }));
    await user.click(await screen.findByRole('button', { name: 'Сбросить' }));
    await user.keyboard('{Escape}');

    expect(await screen.findByRole('status')).toHaveTextContent('2 правила');
    expect(router.state.location.search).toEqual({});

    await user.type(screen.getByRole('textbox', { name: 'Поиск по правилам' }), 'ноут');

    expect(await screen.findByRole('status')).toHaveTextContent('Показано 1 из 2');
    expect(screen.getByRole('button', { name: /Ноутбук → proxy, правило 1/ })).toBeInTheDocument();
    expect(ConfigDocumentState.getState().draft).toBeNull();
  });

  it('distinguishes an empty device list from a search miss inside the Devices popover', async () => {
    const user = userEvent.setup();

    serveConfig();
    server.use(...createDeviceHandlers({ devices: [] }));
    renderWithRouter(EditorPage, { validateSearch: parseRuleSearch });

    await user.click(await screen.findByRole('button', { name: 'Устройства' }));
    expect(await screen.findByText('Нет устройств в сети')).toBeInTheDocument();
  });

  it('a new rule closed without a condition leaves the draft untouched', async () => {
    const user = userEvent.setup();

    renderWithRouter(EditorPage);

    await user.click(await screen.findByRole('button', { name: 'Добавить правило' }));

    const panel = await screen.findByRole('complementary', { name: 'Новое правило · место 4' });

    await user.click(within(panel).getByRole('button', { name: 'Закрыть панель' }));

    expect(ConfigDocumentState.getState().draft).toBeNull();
  });

  it('without outbounds and route.final a new rule has nowhere to get an outbound: the button is disabled and says why', async () => {
    serveConfig('{}');

    renderWithRouter(EditorPage);

    expect(await screen.findByRole('button', { name: 'Добавить правило' })).toBeDisabled();
    expect(screen.getByText(/в конфиге нет ни одного выхода и не задан route\.final/)).toBeInTheDocument();
  });

  it('adding with an active search clears the filter: the new rule will be visible in the list', async () => {
    const user = userEvent.setup();

    renderWithRouter(EditorPage);

    const search = await screen.findByRole('textbox', { name: 'Поиск по правилам' });

    await user.type(search, 'github');

    expect(screen.getByRole('status')).toHaveTextContent('Показано 1 из 3');

    await user.click(screen.getByRole('button', { name: 'Добавить правило' }));

    expect(search).toHaveValue('');
    expect(screen.getByRole('status')).toHaveTextContent('3 правила');
    expect(await screen.findByRole('complementary', { name: 'Новое правило · место 4' })).toBeInTheDocument();
  });

  it('deleting after confirmation removes the node and closes the panel, does not touch neighbors', async () => {
    const user = userEvent.setup();

    renderWithRouter(EditorPage);

    await user.click(await screen.findByRole('button', { name: /, правило 2(,|$)/ }));
    await user.click(
      within(
        await within(await screen.findByRole('table', { name: 'Правила маршрутизации' })).findByRole('region')
      ).getByRole('button', { name: 'Удалить правило 2' })
    );
    await user.click(
      within(screen.getByRole('alertdialog', { name: 'Удалить правило 2?' })).getByRole('button', { name: 'Удалить' })
    );

    expect(
      within(screen.getByRole('table', { name: 'Правила маршрутизации' })).queryByRole('region')
    ).not.toBeInTheDocument();
    expect(ConfigDocumentState.getState().draft).toBe(editConfig([EDIT_RULES[0], EDIT_RULES[2]]));
    expect(screen.getByRole('status')).toHaveTextContent('2 правила');
  });

  it('cancelling the confirmation keeps the rule and the panel', async () => {
    const user = userEvent.setup();

    renderWithRouter(EditorPage);

    await user.click(await screen.findByRole('button', { name: /, правило 2(,|$)/ }));
    await user.click(
      within(
        await within(await screen.findByRole('table', { name: 'Правила маршрутизации' })).findByRole('region')
      ).getByRole('button', { name: 'Удалить правило 2' })
    );
    await user.click(
      within(screen.getByRole('alertdialog', { name: 'Удалить правило 2?' })).getByRole('button', { name: 'Отмена' })
    );

    await waitFor(() => {
      expect(screen.queryByRole('alertdialog')).not.toBeInTheDocument();
    });
    expect(ConfigDocumentState.getState().draft).toBeNull();
    expect(
      within(screen.getByRole('table', { name: 'Правила маршрутизации' })).getByRole('region')
    ).toBeInTheDocument();
    expect(screen.getByRole('status')).toHaveTextContent('3 правила');
  });

  it('"Up" moves the rule, and the panel stays on it together with the tab and focus', async () => {
    const user = userEvent.setup();

    renderWithRouter(EditorPage);

    await user.click(await screen.findByRole('button', { name: /, правило 3(,|$)/ }));

    const panel = await within(await screen.findByRole('table', { name: 'Правила маршрутизации' })).findByRole(
      'region'
    );

    await user.click(within(panel).getByRole('tab', { name: 'JSON' }));
    await user.click(within(panel).getByRole('button', { name: 'Поднять правило 3 выше' }));

    expect(draftRules()).toEqual([EDIT_RULES[0], EDIT_RULES[2], EDIT_RULES[1]]);
    expect(within(panel).getByRole('heading', { name: 'example.org → direct' })).toBeInTheDocument();
    expect(within(panel).getByText('Правило 2', { selector: 'p' })).toBeInTheDocument();
    // The panel is not recreated: the open tab stayed, and the node text is the same.
    expect(within(panel).getByRole('tab', { name: 'JSON' })).toHaveAttribute('aria-selected', 'true');
    expect(within(panel).getByRole('textbox', { name: 'Правило 2 текстом' })).toHaveValue(
      JSON.stringify(EDIT_RULES[2], null, 2)
    );
    expect(within(panel).getByRole('button', { name: 'Поднять правило 2 выше' })).toHaveFocus();
  });

  it('cancelling the draft after a move opens in the form the node that is now at the selected place', async () => {
    const user = userEvent.setup();

    renderWithRouter(EditorPage);

    await user.click(await screen.findByRole('button', { name: /, правило 3(,|$)/ }));

    const panel = await within(await screen.findByRole('table', { name: 'Правила маршрутизации' })).findByRole(
      'region'
    );

    await user.click(within(panel).getByRole('button', { name: 'Поднять правило 3 выше' }));
    await user.click(within(panel).getByRole('button', { name: 'Поднять правило 2 выше' }));

    expect(within(panel).getByRole('combobox', { name: 'Куда отправить' })).toHaveTextContent('direct');

    act(() => {
      ConfigDocumentState.getState().discard();
    });

    // The selection stayed at the first position, and there is rule 1 of the file again.
    expect(within(panel).getByRole('heading', { name: 'github → proxy' })).toBeInTheDocument();
    expect(within(panel).getByRole('combobox', { name: 'Куда отправить' })).toHaveTextContent('proxy');
  });

  it('in the first place "Up" goes out and focus goes to "Down", it is not lost', async () => {
    const user = userEvent.setup();

    renderWithRouter(EditorPage);

    await user.click(await screen.findByRole('button', { name: /, правило 2(,|$)/ }));

    const panel = await within(await screen.findByRole('table', { name: 'Правила маршрутизации' })).findByRole(
      'region'
    );

    await user.click(within(panel).getByRole('button', { name: 'Поднять правило 2 выше' }));

    expect(within(panel).getByRole('button', { name: 'Поднять правило 1 выше' })).toBeDisabled();
    expect(within(panel).getByRole('button', { name: 'Опустить правило 1 ниже' })).toHaveFocus();
  });

  it('a moved rule keeps its hit count and is not marked changed', async () => {
    const user = userEvent.setup();

    renderWithRouter(EditorPage);

    await user.click(await screen.findByRole('button', { name: /, правило 1(,|$)/ }));
    await user.click(
      within(
        await within(await screen.findByRole('table', { name: 'Правила маршрутизации' })).findByRole('region')
      ).getByRole('button', { name: 'Опустить правило 1 ниже' })
    );

    const table = screen.getByRole('table', { name: 'Правила маршрутизации' });
    const [, , secondRow] = within(table).getAllByRole('row');

    expect(within(secondRow).getByRole('button', { name: 'github → proxy, правило 2' })).toBeInTheDocument();
    expect(await within(secondRow).findByText('1 234')).toBeInTheDocument();
    expect(screen.queryByText('изменено в черновике', { exact: false })).not.toBeInTheDocument();
  });

  it('the name field writes a comment above the rule and marks the row changed, and an empty field removes it', async () => {
    const user = userEvent.setup();

    renderWithRouter(EditorPage);

    await user.click(await screen.findByRole('button', { name: /, правило 3(,|$)/ }));

    const panel = await within(await screen.findByRole('table', { name: 'Правила маршрутизации' })).findByRole(
      'region'
    );
    const name = within(panel).getByRole('textbox', { name: 'Имя' });

    expect(name).toHaveAttribute('placeholder', 'example.org → direct');

    await user.type(name, 'Work sites');

    await waitFor(() => {
      expect(ConfigDocumentState.getState().draft).toContain('      // Work sites\n      {\n        "domain_suffix"');
    });
    expect(draftRules()).toEqual(EDIT_RULES);
    expect(within(panel).getByRole('heading', { name: 'Work sites' })).toBeInTheDocument();
    expect(
      await screen.findByRole('button', { name: 'Work sites, правило 3, изменено в черновике' })
    ).toBeInTheDocument();

    await user.clear(name);

    await waitFor(() => {
      expect(ConfigDocumentState.getState().draft ?? editConfig(EDIT_RULES)).toBe(editConfig(EDIT_RULES));
    });
  });
});

describe('rules screen on a narrow screen', () => {
  beforeEach(() => {
    ConfigDocumentState.getState().reset();
    mockVirtualSizes();
    serveConfig();
    vi.stubGlobal('matchMedia', function matchQuery(media: string) {
      return {
        matches: media === PANEL_AS_SHEET,
        media,
        addEventListener: vi.fn<() => void>(),
        removeEventListener: vi.fn<() => void>(),
      };
    });
  });

  afterEach(() => {
    vi.unstubAllGlobals();
  });

  it('opens a rule inline under its row on a narrow screen, not as a sheet', async () => {
    const user = userEvent.setup();

    renderWithRouter(EditorPage);

    await user.click(await screen.findByRole('button', { name: /, правило 1(,|$)/ }));

    const region = await screen.findByRole('region', { name: 'github → proxy' });

    expect(within(region).getByText('Правило 1', { selector: 'p' })).toBeInTheDocument();
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument();

    await user.keyboard('{Escape}');

    await waitFor(() => {
      expect(screen.queryByRole('region', { name: 'github → proxy' })).not.toBeInTheDocument();
    });
  });
});

describe('rule list editing on a narrow screen', () => {
  beforeEach(() => {
    ConfigDocumentState.getState().reset();
    mockVirtualSizes();
    serveConfig(editConfig(EDIT_RULES));
    vi.stubGlobal('matchMedia', function matchQuery(media: string) {
      return {
        matches: media === PANEL_AS_SHEET,
        media,
        addEventListener: vi.fn<() => void>(),
        removeEventListener: vi.fn<() => void>(),
      };
    });
  });

  afterEach(() => {
    vi.unstubAllGlobals();
  });

  it('the inline editor stays on the moved rule and is not recreated on a narrow screen', async () => {
    const user = userEvent.setup();

    renderWithRouter(EditorPage);

    await user.click(await screen.findByRole('button', { name: /, правило 1(,|$)/ }));

    const region = await screen.findByRole('region', { name: 'github → proxy' });

    await user.click(within(region).getByRole('tab', { name: 'JSON' }));
    await user.click(within(region).getByRole('button', { name: 'Опустить правило 1 ниже' }));

    expect(await within(region).findByText('Правило 2', { selector: 'p' })).toBeInTheDocument();
    expect(screen.getByRole('region', { name: 'github → proxy' })).toBe(region);
    expect(within(region).getByRole('tab', { name: 'JSON' })).toHaveAttribute('aria-selected', 'true');
    expect(draftRules()).toEqual([EDIT_RULES[1], EDIT_RULES[0], EDIT_RULES[2]]);
  });
});

describe('rule outbound tone', () => {
  beforeEach(() => {
    ConfigDocumentState.getState().reset();
    mockVirtualSizes();
  });

  it('the outbound is colored by outbound type, not by the tag name', async () => {
    serveConfig(
      JSON.stringify({
        outbounds: [
          { type: 'direct', tag: 'direct' },
          { type: 'vless', tag: 'directional', server: 'example.com', server_port: 443, uuid: 'REDACTED' },
        ],
        route: {
          rules: [
            { domain_suffix: ['example.org'], outbound: 'directional' },
            { domain_suffix: ['ru'], outbound: 'direct' },
          ],
        },
      })
    );

    renderWithRouter(EditorPage);

    const table = await screen.findByRole('table', { name: 'Правила маршрутизации' });
    const [, proxyRow, directRow] = within(table).getAllByRole('row');

    // The subject of the test is the tone itself: the fate of the traffic is read from it.
    expect(within(proxyRow).getByText('directional')).toHaveClass('text-route-proxy');
    expect(within(proxyRow).getByText('directional')).not.toHaveClass('text-route-direct');
    expect(within(directRow).getByText('direct')).toHaveClass('text-route-direct');
  });
});

describe('filter by rule set from the address', () => {
  beforeEach(() => {
    ConfigDocumentState.getState().reset();
    mockVirtualSizes();
    serveConfig();
  });

  function renderWithRuleSet(tag: string) {
    return renderWithRouter(EditorPage, {
      validateSearch: parseRuleSearch,
      initialEntry: `/?rule_set=${tag}`,
    });
  }

  it('shows only rules that refer to the rule set', async () => {
    renderWithRuleSet('github');

    const table = await screen.findByRole('table', { name: 'Правила маршрутизации' });

    expect(within(table).getAllByRole('row')).toHaveLength(2);
    expect(screen.getByRole('status')).toHaveTextContent('Показано 1 из 3');
  });

  it('is cleared by the filter button and leaves the address', async () => {
    const user = userEvent.setup();
    const { router } = renderWithRuleSet('github');

    await user.click(await screen.findByRole('button', { name: 'Снять отбор: сет github' }));

    expect(await screen.findByRole('status')).toHaveTextContent('3 правила');
    expect(router.state.location.search).toEqual({});
  });

  it('a rule set without rules gives an empty filter, and its reset returns the list', async () => {
    const user = userEvent.setup();

    renderWithRuleSet('geoip-ru');

    expect(await screen.findByText('Ничего не нашлось по этому запросу.')).toBeInTheDocument();

    await user.click(screen.getByRole('button', { name: 'Сбросить отбор' }));

    expect(await screen.findByRole('status')).toHaveTextContent('3 правила');
  });
});

describe('rule number from the address', () => {
  beforeEach(() => {
    ConfigDocumentState.getState().reset();
    mockVirtualSizes();
    serveConfig();
  });

  it('opens the rule from a link followed while the screen is already open', async () => {
    const { router } = renderWithRouter(EditorPage, { validateSearch: parseRuleSearch });

    await screen.findByRole('table', { name: 'Правила маршрутизации' });
    expect(
      within(screen.getByRole('table', { name: 'Правила маршрутизации' })).queryByRole('region')
    ).not.toBeInTheDocument();

    await act(async () => {
      await router.navigate({ to: '/', search: { rule: 2 } });
    });

    const panel = await within(await screen.findByRole('table', { name: 'Правила маршрутизации' })).findByRole(
      'region'
    );

    expect(within(panel).getByText('Правило 2', { selector: 'p' })).toBeInTheDocument();
  });

  it('opens a guarded rule when the loaded editor document matches its ETag', async () => {
    const etag = '"verified"';
    server.use(http.get(CONFIG_ENDPOINT.config(), () => HttpResponse.text(CONFIG, { headers: { ETag: etag } })));
    const { router } = renderWithRouter(EditorPage, { validateSearch: parseRuleSearch });

    await act(async () => {
      await router.navigate({ to: '/', search: { rule: 2, ruleEtag: etag } });
    });

    const panel = await within(await screen.findByRole('table', { name: 'Правила маршрутизации' })).findByRole(
      'region'
    );
    expect(within(panel).getByText('Правило 2', { selector: 'p' })).toBeInTheDocument();
  });

  it('keeps an opened guarded rule while the user edits its draft', async () => {
    const etag = '"verified"';
    server.use(http.get(CONFIG_ENDPOINT.config(), () => HttpResponse.text(CONFIG, { headers: { ETag: etag } })));
    const { router } = renderWithRouter(EditorPage, { validateSearch: parseRuleSearch });

    await act(async () => {
      await router.navigate({ to: '/', search: { rule: 2, ruleEtag: etag } });
    });

    await within(await screen.findByRole('table', { name: 'Правила маршрутизации' })).findByRole('region');
    act(() => {
      ConfigDocumentState.getState().replace(CONFIG + '\n// Local edit');
    });

    expect(
      within(within(screen.getByRole('table', { name: 'Правила маршрутизации' })).getByRole('region')).getByText(
        'Правило 2',
        { selector: 'p' }
      )
    ).toBeInTheDocument();
  });

  it('closes an opened guarded position when the applied config is reordered', async () => {
    const user = userEvent.setup();
    const etag = '"verified"';
    const original = editConfig(EDIT_RULES);
    server.use(http.get(CONFIG_ENDPOINT.config(), () => HttpResponse.text(original, { headers: { ETag: etag } })));

    function EditorWithRefresh() {
      const client = useQueryClient();

      return (
        <>
          <button
            type='button'
            onClick={() => {
              void client.invalidateQueries({ queryKey: CONFIG_QUERY.current(), exact: true });
            }}
          >
            Refresh applied config
          </button>
          <EditorPage />
        </>
      );
    }

    const { router } = renderWithRouter(EditorWithRefresh, { validateSearch: parseRuleSearch });

    await act(async () => {
      await router.navigate({ to: '/', search: { rule: 2, ruleEtag: etag } });
    });

    expect(await screen.findByRole('region', { name: '53 → перехватить DNS' })).toBeInTheDocument();

    const reordered = editConfig([EDIT_RULES[1], EDIT_RULES[0], EDIT_RULES[2]]);
    server.use(
      http.get(CONFIG_ENDPOINT.config(), () => HttpResponse.text(reordered, { headers: { ETag: '"reordered"' } }))
    );
    await user.click(screen.getByRole('button', { name: 'Refresh applied config' }));

    expect(await screen.findByRole('button', { name: '53 → перехватить DNS, правило 1' })).toBeInTheDocument();
    expect(
      within(screen.getByRole('table', { name: 'Правила маршрутизации' })).queryByRole('region')
    ).not.toBeInTheDocument();
  });

  it.each(['different revision', 'dirty draft'])('does not open a guarded position on a %s', async (reason) => {
    const etag = '"verified"';
    server.use(http.get(CONFIG_ENDPOINT.config(), () => HttpResponse.text(CONFIG, { headers: { ETag: etag } })));
    if (reason === 'dirty draft') {
      ConfigDocumentState.getState().load(CONFIG, etag);
      ConfigDocumentState.getState().replace(CONFIG + '\n// Existing draft');
    }

    const { router } = renderWithRouter(EditorPage, { validateSearch: parseRuleSearch });

    await act(async () => {
      await router.navigate({
        to: '/',
        search: { rule: 2, ruleEtag: reason === 'dirty draft' ? etag : '"different"' },
      });
    });

    expect(await screen.findByRole('table', { name: 'Правила маршрутизации' })).toBeInTheDocument();
    expect(
      within(screen.getByRole('table', { name: 'Правила маршрутизации' })).queryByRole('region')
    ).not.toBeInTheDocument();
  });

  it('converts the interface number to a node index', () => {
    expect(toSelectedRuleId(1)).toBe('0');
    expect(toSelectedRuleId(7)).toBe('6');
  });

  it('without a number in the address selects nothing', () => {
    expect(toSelectedRuleId(undefined)).toBeNull();
  });

  it('returns focus to an available list control when deleting the expanded rule removes its opener', async () => {
    const user = userEvent.setup();

    renderWithRouter(EditorPage);

    await user.click(await screen.findByRole('button', { name: /, правило 2(,|$)/ }));
    const region = await within(screen.getByRole('table', { name: 'Правила маршрутизации' })).findByRole('region');

    await user.click(within(region).getByRole('button', { name: 'Удалить правило 2' }));
    await user.click(
      within(screen.getByRole('alertdialog', { name: 'Удалить правило 2?' })).getByRole('button', { name: 'Удалить' })
    );

    expect(screen.getByRole('button', { name: /, правило 2(,|$)/ })).toHaveFocus();
  });
});
