import { useSearch } from '@tanstack/react-router';
import { renderWithRouter as renderScreen } from '@test/renderWithRouter';
import { RULE_SET_LINKS } from '@test/ruleSetLinks';
import { server } from '@test/server';
import { finishSidePanelTransition } from '@test/sidePanel';
import { screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { http, HttpResponse } from 'msw';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { CONFIG_ENDPOINT, ConfigDocumentState, findValue, selectListChanges } from '@entities/Config';
import { DAEMON_ENDPOINT } from '@entities/Daemon';
import { DAEMON_STATUS_FIXTURE } from '@entities/Daemon/__tests__/Daemon.fixture';
import { parseRuleSetSearch, RULE_SET_ENDPOINT } from '@entities/RuleSet';
import { ruleSetHandlers } from '@entities/RuleSet/__tests__/RuleSet.handlers';
import { PANEL_AS_SHEET } from '@shared/lib/media';
import { useShortcuts } from '@shared/lib/shortcuts';

import { RuleSetsPage } from '../ui/RuleSetsPage';

/** The shell runs the shortcuts on every screen; here the screen gets them by itself. */
function RuleSetsWithShortcuts() {
  useShortcuts();

  return <RuleSetsScreen />;
}

function RuleSetsScreen() {
  const { set } = useSearch({ from: '/config/rule-set' });

  return <RuleSetsPage openedTag={set} ruleSetLinks={RULE_SET_LINKS} />;
}

function renderWithRouter(component: typeof RuleSetsScreen, initialEntry?: string) {
  return renderScreen(component, { path: '/config/rule-set', validateSearch: parseRuleSetSearch, initialEntry });
}

const CONFIG = JSON.stringify(
  {
    outbounds: [
      { type: 'direct', tag: 'direct' },
      { type: 'selector', tag: 'proxy', outbounds: ['direct'] },
    ],
    route: {
      rules: [{ rule_set: ['geosite-google'], outbound: 'proxy' }],
      rule_set: [
        {
          type: 'remote',
          tag: 'geosite-google',
          url: 'https://raw.githubusercontent.com/SagerNet/sing-geosite/rule-set/geosite-google.srs',
          update_interval: '24h',
        },
        {
          type: 'remote',
          tag: 'geoip-ru',
          url: 'https://raw.githubusercontent.com/SagerNet/sing-geoip/rule-set/geoip-ru.srs',
          update_interval: '12h',
        },
      ],
    },
    experimental: { cache_file: { enabled: true } },
  },
  null,
  2
);

/** A remote rule set without a cache: an unavailable provider aborts the sing-box start. */
const CONFIG_WITHOUT_CACHE = JSON.stringify(
  {
    outbounds: [{ type: 'direct', tag: 'direct' }],
    route: {
      rule_set: [
        {
          type: 'remote',
          tag: 'geoip-ru',
          url: 'https://raw.githubusercontent.com/SagerNet/sing-geoip/rule-set/geoip-ru.srs',
        },
      ],
    },
  },
  null,
  2
);

/** Rule sets without a download: they do not need a cache, although there is none. */
const CONFIG_WITHOUT_REMOTE = JSON.stringify(
  {
    outbounds: [{ type: 'direct', tag: 'direct' }],
    route: {
      rule_set: [
        { type: 'inline', tag: 'my-list', rules: [{ domain: ['a.example'] }] },
        { type: 'local', tag: 'big-list', format: 'source', path: 'rule-sets/big-list.json' },
      ],
    },
  },
  null,
  2
);

const CACHE_NOTICE = 'Кэш сетов выключен';

/** The header is also a table row, so there is one more row than rule sets. */
const HEADER_ROWS = 1;

describe('rule sets screen', () => {
  beforeEach(() => {
    ConfigDocumentState.getState().reset();
    server.use(
      http.get(CONFIG_ENDPOINT.config(), () => HttpResponse.text(CONFIG)),
      // The screen header opens the version history, and the apply bar polls the daemon.
      http.get(CONFIG_ENDPOINT.versions(), () => HttpResponse.json({ versions: [] })),
      http.get(DAEMON_ENDPOINT.status(), () => HttpResponse.json(DAEMON_STATUS_FIXTURE)),
      http.get(CONFIG_ENDPOINT.ruleSetFiles(), () => HttpResponse.json({ files: {}, etag: null, stats: {} })),
      http.get(RULE_SET_ENDPOINT.cached(), () => HttpResponse.json([])),
      ...ruleSetHandlers
    );
  });

  it('opens the set named in the address and shows where it is used', async () => {
    renderWithRouter(RuleSetsScreen, '/config/rule-set?set=geosite-google');

    expect(await screen.findByRole('button', { name: 'Скрыть подробности о сете geosite-google' })).toHaveAttribute(
      'aria-expanded',
      'true'
    );
    expect(screen.getByRole('link', { name: 'Правило 1' })).toHaveAttribute('href', '/config?rule=1');
  });

  it('leaves every set collapsed for an unknown tag', async () => {
    renderWithRouter(RuleSetsScreen, '/config/rule-set?set=missing');

    const toggles = await screen.findAllByRole('button', { name: /Подробнее о сете/ });
    expect(toggles).toHaveLength(2);
    for (const toggle of toggles) expect(toggle).toHaveAttribute('aria-expanded', 'false');
  });

  it('expands and collapses a set with the keyboard, keeping focus on the toggle', async () => {
    const user = userEvent.setup();
    renderWithRouter(RuleSetsScreen);
    const toggle = await screen.findByRole('button', { name: 'Подробнее о сете geoip-ru' });
    toggle.focus();
    await user.keyboard('{Enter}');

    expect(toggle).toHaveAttribute('aria-expanded', 'true');
    expect(toggle).toHaveFocus();

    await user.keyboard('{Enter}');
    expect(toggle).toHaveAttribute('aria-expanded', 'false');
  });

  it('allows two details panels without adding table rows', async () => {
    const user = userEvent.setup();
    renderWithRouter(RuleSetsScreen, '/config/rule-set?set=geosite-google');

    const second = await screen.findByRole('button', { name: 'Подробнее о сете geoip-ru' });
    await user.click(second);

    expect(second).toHaveAttribute('aria-expanded', 'true');
    expect(screen.getByRole('button', { name: 'Скрыть подробности о сете geosite-google' })).toHaveAttribute(
      'aria-expanded',
      'true'
    );
    const table = screen.getByRole('table', { name: 'Подключённые сеты' });
    expect(table).toHaveAttribute('aria-rowcount', '3');
    expect(within(table).getAllByRole('row')).toHaveLength(3);
  });

  it.each([
    ['not_downloaded', 'Ещё не скачан.'],
    ['memory_only', /Ядро держит список в памяти/],
    ['unreadable', /Сохранённую копию не удалось прочитать как сет правил/],
    ['cache_unavailable', 'Сохранённые копии сейчас недоступны.'],
  ])('explains the remote state %s', async (state, message) => {
    server.use(
      http.get(RULE_SET_ENDPOINT.cached(), () =>
        HttpResponse.json([{ tag: 'geosite-google', state, other_address: false }])
      )
    );

    renderWithRouter(RuleSetsScreen, '/config/rule-set?set=geosite-google');
    expect(await screen.findByText(message)).toBeInTheDocument();
  });

  it('shows the downloaded size and checked time and flags a copy from another address', async () => {
    const checkedAt = 1_757_550_000;
    server.use(
      http.get(RULE_SET_ENDPOINT.cached(), () =>
        HttpResponse.json([
          { tag: 'geosite-google', state: 'cached', other_address: true, checked_at: checkedAt, size: 2048 },
        ])
      )
    );

    renderWithRouter(RuleSetsScreen, '/config/rule-set?set=geosite-google');
    expect(await screen.findByText(/Сохранённая копия скачана с другого адреса/)).toBeInTheDocument();
    expect(screen.getAllByText('2.0 кБ')).toHaveLength(2);
    for (const time of screen.getAllByRole('time')) {
      expect(time).toHaveAttribute('dateTime', new Date(1_757_550_000_000).toISOString());
      expect(time).toHaveAttribute('title');
    }
  });

  it('retries cache metadata without hiding the set list', async () => {
    let attempt = 0;
    server.use(
      http.get(RULE_SET_ENDPOINT.cached(), () => {
        attempt += 1;
        return attempt === 1
          ? HttpResponse.json({}, { status: 503 })
          : HttpResponse.json([{ tag: 'geosite-google', state: 'not_downloaded', other_address: false }]);
      })
    );

    const user = userEvent.setup();
    renderWithRouter(RuleSetsScreen, '/config/rule-set?set=geosite-google');

    expect(await screen.findByText('Не удалось загрузить время проверки и размер.')).toBeInTheDocument();
    expect(screen.getByRole('table', { name: 'Подключённые сеты' })).toBeInTheDocument();
    await user.click(screen.getByRole('button', { name: 'Повторить' }));
    expect(await screen.findByText('Ещё не скачан.')).toBeInTheDocument();
  });

  it('shows a draft-only set without requesting cache metadata', async () => {
    const loadCache = vi.fn<() => Response>(() => HttpResponse.json([]));
    server.use(
      http.get(CONFIG_ENDPOINT.config(), () => HttpResponse.text(CONFIG_WITHOUT_REMOTE)),
      http.get(RULE_SET_ENDPOINT.cached(), loadCache)
    );
    ConfigDocumentState.getState().load(CONFIG_WITHOUT_REMOTE);
    ConfigDocumentState.getState().replace(CONFIG_WITHOUT_CACHE);

    renderWithRouter(RuleSetsScreen, '/config/rule-set?set=geoip-ru');

    expect(await screen.findByText('Есть только в черновике. Ядро получит его после применения.')).toBeInTheDocument();
    expect(loadCache).not.toHaveBeenCalled();
  });

  it('the header names the list columns', async () => {
    renderWithRouter(RuleSetsScreen);

    const table = await screen.findByRole('table', { name: 'Подключённые сеты' });

    expect(
      within(table)
        .getAllByRole('columnheader')
        .map((cell) => cell.textContent)
    ).toEqual(['Сет', 'Источник', 'Проверен', 'Размер', 'Использование', 'Действия над строкой']);
  });

  // The device knows the time and size only of the daemon's own list files: a remote set lives in
  // the sing-box cache, an inline one has no file at all.
  it('shows the update time and size of an own list file and leaves the rest unknown', async () => {
    server.use(
      http.get(CONFIG_ENDPOINT.config(), () => HttpResponse.text(CONFIG_WITHOUT_REMOTE)),
      http.get(CONFIG_ENDPOINT.ruleSetFiles(), () =>
        HttpResponse.json({
          files: { 'big-list.json': '{}' },
          etag: '"lists"',
          stats: { 'big-list.json': { size: 2048, modified_at: 1_757_550_000 } },
        })
      )
    );

    renderWithRouter(RuleSetsScreen);

    const table = await screen.findByRole('table', { name: 'Подключённые сеты' });
    const [inline, local] = within(table).getAllByRole('row').slice(HEADER_ROWS);

    await waitFor(() => {
      expect(within(local).getByText('2.0 кБ')).toBeInTheDocument();
    });
    expect(within(local).getByRole('time')).toHaveAttribute('dateTime', new Date(1_757_550_000_000).toISOString());
    expect(within(inline).getAllByText('неизвестно')).toHaveLength(2);
  });

  it('names the provider and list kind by the daemon catalog', async () => {
    renderWithRouter(RuleSetsScreen);

    const table = await screen.findByRole('table', { name: 'Подключённые сеты' });
    const rows = within(table).getAllByRole('row').slice(HEADER_ROWS);

    expect(rows[0]).toHaveTextContent('v2fly·geosite·google');
    expect(rows[1]).toHaveTextContent('v2fly·geoip·ru');
  });

  // The catalog is needed for hints and labels, not for the list itself: without it the rule sets
  // are visible and removable.
  it('on a catalog failure shows the list and reports the failure', async () => {
    server.use(http.get(RULE_SET_ENDPOINT.catalog(), () => HttpResponse.json({}, { status: 500 })));

    renderWithRouter(RuleSetsScreen);

    const table = await screen.findByRole('table', { name: 'Подключённые сеты' });

    expect(within(table).getAllByRole('row')).toHaveLength(HEADER_ROWS + 2);
    expect(screen.getByText('Не удалось получить каталог сетов')).toBeInTheDocument();
  });

  it('prints the update interval in words', async () => {
    renderWithRouter(RuleSetsScreen);

    expect(await screen.findByText('обновляется раз в сутки')).toBeInTheDocument();
    expect(screen.getByText('обновляется каждые 12 ч')).toBeInTheDocument();
  });

  it('the usage mark leads to the rules filtered by the rule set', async () => {
    renderWithRouter(RuleSetsScreen);

    const table = await screen.findByRole('table', { name: 'Подключённые сеты' });

    expect(within(table).getByRole('link', { name: 'в 1 правиле' })).toHaveAttribute(
      'href',
      '/config?rule_set=geosite-google'
    );
    // An unused rule set is the one the link exists for: the next step
    // after connecting is to refer to it from a rule.
    expect(within(table).getByRole('link', { name: 'ни в одном правиле' })).toHaveAttribute(
      'href',
      '/config?rule_set=geoip-ru'
    );
  });

  it('removing a rule set requires confirmation and names the rules that refer to it', async () => {
    const user = userEvent.setup();

    renderWithRouter(RuleSetsScreen);

    await user.click(await screen.findByRole('button', { name: 'Убрать сет geosite-google' }));

    const dialog = screen.getByRole('alertdialog', { name: 'Убрать сет geosite-google?' });

    expect(dialog).toHaveTextContent('Сет используется в 1 правиле');

    await user.click(within(dialog).getByRole('button', { name: 'Убрать' }));

    await waitFor(() => {
      expect(screen.queryByRole('alertdialog')).not.toBeInTheDocument();
    });
    expect(findValue(ConfigDocumentState.getState().draft ?? '', ['route', 'rule_set'])).toEqual([
      findValue(CONFIG, ['route', 'rule_set', 1]),
    ]);
  });

  it('cancelling the confirmation leaves the rule set in place', async () => {
    const user = userEvent.setup();

    renderWithRouter(RuleSetsScreen);

    await user.click(await screen.findByRole('button', { name: 'Убрать сет geoip-ru' }));
    await user.click(
      within(screen.getByRole('alertdialog', { name: 'Убрать сет geoip-ru?' })).getByRole('button', { name: 'Отмена' })
    );

    await waitFor(() => {
      expect(screen.queryByRole('alertdialog')).not.toBeInTheDocument();
    });
    expect(ConfigDocumentState.getState().draft).toBeNull();
    expect(within(screen.getByRole('table', { name: 'Подключённые сеты' })).getAllByRole('row')).toHaveLength(
      HEADER_ROWS + 2
    );
  });

  it('cancels local deletion without edits, then stages the rule set removal before its file removal', async () => {
    const user = userEvent.setup();
    server.use(
      http.get(CONFIG_ENDPOINT.config(), () =>
        HttpResponse.text(CONFIG_WITHOUT_REMOTE, { headers: { etag: '"config"' } })
      ),
      http.get(CONFIG_ENDPOINT.ruleSetFiles(), () =>
        HttpResponse.json({ files: { 'big-list.json': '{}' }, etag: '"lists"', stats: {} })
      )
    );
    renderWithRouter(RuleSetsScreen);
    const trigger = await screen.findByRole('button', { name: 'Убрать сет big-list' });
    await waitFor(() => {
      expect(ConfigDocumentState.getState().listsEtag).toBe('"lists"');
    });

    function snapshot(state: ReturnType<typeof ConfigDocumentState.getState>) {
      return {
        draft: state.draft,
        lists: selectListChanges(state),
        appliedEtag: state.appliedEtag,
        listsEtag: state.listsEtag,
      };
    }

    const updates: ReturnType<typeof snapshot>[] = [];
    const unsubscribe = ConfigDocumentState.subscribe((state, before) => {
      if (state.draft !== before.draft || state.listsDraft !== before.listsDraft) updates.push(snapshot(state));
    });
    try {
      await user.click(trigger);
      const dialog = screen.getByRole('alertdialog', { name: 'Убрать сет big-list?' });
      await user.click(within(dialog).getByRole('button', { name: 'Отмена' }));
      expect(updates).toHaveLength(0);

      await user.click(trigger);
      await user.click(
        within(screen.getByRole('alertdialog', { name: 'Убрать сет big-list?' })).getByRole('button', {
          name: 'Убрать',
        })
      );

      expect(updates).toHaveLength(2);
      const [node, file] = updates;
      expect(findValue(node.draft ?? '', ['route', 'rule_set'])).toEqual([
        findValue(CONFIG_WITHOUT_REMOTE, ['route', 'rule_set', 0]),
      ]);
      expect(node).toMatchObject({
        lists: { put: {}, remove: [] },
        appliedEtag: '"config"',
        listsEtag: '"lists"',
      });
      expect(file).toEqual({ ...node, lists: { put: {}, remove: ['big-list.json'] } });
    } finally {
      unsubscribe();
    }
  });

  it('search filters rows and is reset by the empty screen button', async () => {
    const user = userEvent.setup();

    renderWithRouter(RuleSetsScreen);

    const table = await screen.findByRole('table', { name: 'Подключённые сеты' });

    expect(within(table).getAllByRole('row')).toHaveLength(2 + HEADER_ROWS);

    const search = screen.getByRole('textbox', { name: 'Поиск по сетам' });

    await user.type(search, 'geoip');

    expect(within(table).getAllByRole('row')).toHaveLength(1 + HEADER_ROWS);
    expect(within(table).getByText('geoip-ru')).toBeInTheDocument();

    await user.clear(search);
    await user.type(search, 'нетакого');

    expect(screen.queryByRole('table', { name: 'Подключённые сеты' })).not.toBeInTheDocument();

    await user.click(screen.getByRole('button', { name: 'Сбросить отбор' }));

    expect(await screen.findByRole('table', { name: 'Подключённые сеты' })).toBeInTheDocument();
  });
});

describe('rule set panel', () => {
  beforeEach(() => {
    ConfigDocumentState.getState().reset();
    server.use(
      http.get(CONFIG_ENDPOINT.config(), () => HttpResponse.text(CONFIG)),
      http.get(CONFIG_ENDPOINT.versions(), () => HttpResponse.json({ versions: [] })),
      http.get(DAEMON_ENDPOINT.status(), () => HttpResponse.json(DAEMON_STATUS_FIXTURE)),
      http.get(CONFIG_ENDPOINT.ruleSetFiles(), () => HttpResponse.json({ files: {}, etag: null, stats: {} })),
      http.get(RULE_SET_ENDPOINT.cached(), () => HttpResponse.json([])),
      ...ruleSetHandlers
    );
  });

  it('the toolbar button opens the form in a panel next to the list and moves focus to its heading', async () => {
    const user = userEvent.setup();

    renderWithRouter(RuleSetsScreen);

    const table = await screen.findByRole('table', { name: 'Подключённые сеты' });
    const open = screen.getByRole('button', { name: 'Подключить сет' });

    await user.click(open);

    const panel = await screen.findByRole('complementary', { name: 'Новый сет' });

    expect(within(panel).getByRole('heading', { name: 'Новый сет' })).toHaveFocus();
    expect(within(panel).getByLabelText('Категория')).toBeInTheDocument();
    expect(open).toHaveAttribute('aria-expanded', 'true');
    // The form does not go into the list card: the rows stay in place.
    expect(within(table).queryByLabelText('Категория')).not.toBeInTheDocument();
  });

  it('Shift+N opens the own list form, N opens the catalog, neither from the search field', async () => {
    const user = userEvent.setup();

    renderWithRouter(RuleSetsWithShortcuts);

    await screen.findByRole('table', { name: 'Подключённые сеты' });

    const custom = screen.getByRole('button', { name: 'Свой список' });
    const catalog = screen.getByRole('button', { name: 'Подключить сет' });

    expect(custom).toHaveAttribute('aria-keyshortcuts', 'Shift+N');

    await user.keyboard('{Shift>}N{/Shift}');

    expect(custom).toHaveAttribute('aria-expanded', 'true');
    expect(catalog).toHaveAttribute('aria-expanded', 'false');

    const search = screen.getByRole('textbox', { name: 'Поиск по сетам' });

    await user.click(search);
    await user.keyboard('{Shift>}N{/Shift}');

    expect(search).toHaveValue('N');
    expect(custom).toHaveAttribute('aria-expanded', 'true');

    await user.click(document.body);
    await user.keyboard('n');

    expect(catalog).toHaveAttribute('aria-expanded', 'true');
  });

  it('Escape closes the panel and returns focus to the button that opened it', async () => {
    const user = userEvent.setup();

    renderWithRouter(RuleSetsScreen);

    await screen.findByRole('table', { name: 'Подключённые сеты' });

    const open = screen.getByRole('button', { name: 'Свой список' });

    await user.click(open);
    await screen.findByRole('complementary', { name: 'Свой список доменов и адресов' });
    await user.keyboard('{Escape}');

    expect(screen.queryByRole('complementary')).not.toBeInTheDocument();

    finishSidePanelTransition();

    expect(open).toHaveFocus();
  });

  it('a custom list from the panel lands in the list, and the panel closes', async () => {
    const user = userEvent.setup();

    renderWithRouter(RuleSetsScreen);

    const table = await screen.findByRole('table', { name: 'Подключённые сеты' });

    await user.click(screen.getByRole('button', { name: 'Свой список' }));

    const panel = await screen.findByRole('complementary', { name: 'Свой список доменов и адресов' });

    await user.type(within(panel).getByLabelText('Имя списка'), 'my-list');
    await user.click(within(panel).getByLabelText('Домены и адреса'));
    await user.paste('example.com');
    await user.click(within(panel).getByRole('button', { name: 'Сохранить в черновик' }));

    await waitFor(() => {
      expect(screen.queryByRole('complementary')).not.toBeInTheDocument();
    });
    expect(within(table).getAllByRole('row')).toHaveLength(3 + HEADER_ROWS);
    expect(within(table).getByText('my-list')).toBeInTheDocument();
  });
  it('the row pencil opens a rule set edit in the panel, the edit goes into the draft as typed', async () => {
    const user = userEvent.setup();

    renderWithRouter(RuleSetsScreen);

    await screen.findByRole('table', { name: 'Подключённые сеты' });
    await user.click(screen.getByRole('button', { name: 'Изменить сет geoip-ru' }));

    const panel = await screen.findByRole('complementary', { name: 'Сет geoip-ru' });

    expect(within(panel).getByRole('heading', { name: 'Сет geoip-ru' })).toHaveFocus();
    expect(within(panel).getByLabelText('Имя')).toHaveValue('geoip-ru');

    await user.clear(within(panel).getByLabelText('Имя'));
    await user.type(within(panel).getByLabelText('Имя'), 'geoip-russia');

    expect(within(panel).getByLabelText('Имя')).toHaveFocus();
    await waitFor(() => {
      expect(findValue(ConfigDocumentState.getState().draft ?? '', ['route', 'rule_set', 1, 'tag'])).toBe(
        'geoip-russia'
      );
    });

    await user.click(within(panel).getByRole('button', { name: 'Готово' }));

    await waitFor(() => {
      expect(screen.queryByRole('complementary')).not.toBeInTheDocument();
    });
    expect(findValue(ConfigDocumentState.getState().draft ?? '', ['route', 'rule_set', 1, 'update_interval'])).toBe(
      '12h'
    );
  });
});

describe('rule set panel on a narrow screen', () => {
  beforeEach(() => {
    ConfigDocumentState.getState().reset();
    server.use(
      http.get(CONFIG_ENDPOINT.config(), () => HttpResponse.text(CONFIG)),
      http.get(CONFIG_ENDPOINT.versions(), () => HttpResponse.json({ versions: [] })),
      http.get(DAEMON_ENDPOINT.status(), () => HttpResponse.json(DAEMON_STATUS_FIXTURE)),
      http.get(CONFIG_ENDPOINT.ruleSetFiles(), () => HttpResponse.json({ files: {}, etag: null, stats: {} })),
      http.get(RULE_SET_ENDPOINT.cached(), () => HttpResponse.json([])),
      ...ruleSetHandlers
    );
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

  it('opens the form as a sheet over the list, not next to it', async () => {
    const user = userEvent.setup();

    renderWithRouter(RuleSetsScreen);

    await screen.findByRole('table', { name: 'Подключённые сеты' });
    await user.click(screen.getByRole('button', { name: 'Подключить сет' }));

    const sheet = await screen.findByRole('dialog', { name: 'Новый сет' });

    expect(within(sheet).getByLabelText('Категория')).toBeInTheDocument();

    await user.keyboard('{Escape}');

    await waitFor(() => {
      expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
    });
  });
});

describe('rule set cache warning', () => {
  beforeEach(() => {
    ConfigDocumentState.getState().reset();
    server.use(
      http.get(CONFIG_ENDPOINT.versions(), () => HttpResponse.json({ versions: [] })),
      http.get(DAEMON_ENDPOINT.status(), () => HttpResponse.json(DAEMON_STATUS_FIXTURE)),
      http.get(CONFIG_ENDPOINT.ruleSetFiles(), () => HttpResponse.json({ files: {}, etag: null, stats: {} })),
      http.get(RULE_SET_ENDPOINT.cached(), () => HttpResponse.json([])),
      ...ruleSetHandlers
    );
  });

  it('a remote rule set without experimental.cache_file: the button enables the cache in the draft, and the warning disappears', async () => {
    server.use(http.get(CONFIG_ENDPOINT.config(), () => HttpResponse.text(CONFIG_WITHOUT_CACHE)));

    const user = userEvent.setup();

    renderWithRouter(RuleSetsScreen);

    expect(await screen.findByText(CACHE_NOTICE)).toBeInTheDocument();

    await user.click(screen.getByRole('button', { name: 'Включить кэш' }));

    const draft = ConfigDocumentState.getState().draft ?? '';

    expect(findValue(draft, ['experimental'])).toEqual({ cache_file: { enabled: true } });
    // The section is appended to the file, not built anew: the rest is untouched.
    expect(findValue(draft, ['route'])).toEqual(findValue(CONFIG_WITHOUT_CACHE, ['route']));
    expect(findValue(draft, ['outbounds'])).toEqual(findValue(CONFIG_WITHOUT_CACHE, ['outbounds']));
    expect(screen.queryByText(CACHE_NOTICE)).not.toBeInTheDocument();
  });

  it('a document without remote rule sets shows no warning', async () => {
    server.use(http.get(CONFIG_ENDPOINT.config(), () => HttpResponse.text(CONFIG_WITHOUT_REMOTE)));

    renderWithRouter(RuleSetsScreen);

    const table = await screen.findByRole('table', { name: 'Подключённые сеты' });

    expect(within(table).getAllByRole('row')).toHaveLength(2 + HEADER_ROWS);
    expect(screen.queryByText(CACHE_NOTICE)).not.toBeInTheDocument();
  });

  it('edits a remote rule set across Form and JSON tabs and jumps to inline http_client in JSON without modifying the draft', async () => {
    const configWithLegacyAndInline = JSON.stringify(
      {
        outbounds: [{ type: 'direct', tag: 'direct' }],
        route: {
          rule_set: [
            {
              type: 'remote',
              tag: 'legacy-set',
              url: 'https://example.test/legacy.srs',
              download_detour: 'direct',
              http_client: { detour: 'direct', connect_timeout: '5s' },
            },
          ],
          rules: [],
        },
        experimental: { cache_file: { enabled: true } },
      },
      null,
      2
    );

    server.use(http.get(CONFIG_ENDPOINT.config(), () => HttpResponse.text(configWithLegacyAndInline)));

    const user = userEvent.setup();

    renderWithRouter(RuleSetsScreen);

    const table = await screen.findByRole('table', { name: 'Подключённые сеты' });
    const row = within(table).getByRole('row', { name: /legacy-set/ });

    await user.click(within(row).getByRole('button', { name: /Изменить/ }));

    expect(await screen.findByRole('tab', { name: 'Форма' })).toHaveAttribute('aria-selected', 'true');
    expect(screen.getByRole('tab', { name: 'JSON' })).toBeInTheDocument();

    await user.click(screen.getByRole('button', { name: 'Справка о поле «Выход для скачивания»' }));
    await user.click(await screen.findByRole('button', { name: 'Открыть настройки HTTP-клиента' }));

    await waitFor(() => {
      expect(screen.getByRole('tab', { name: 'JSON' })).toHaveAttribute('aria-selected', 'true');
    });

    const jsonEditor = screen.getByRole<HTMLTextAreaElement>('textbox', { name: 'JSON сета «legacy-set»' });

    await waitFor(() => {
      expect(jsonEditor).toHaveFocus();
      expect(jsonEditor.value.slice(jsonEditor.selectionStart, jsonEditor.selectionEnd)).toBe('"http_client"');
    });
    expect(ConfigDocumentState.getState().draft).toBeNull();
  });
});
