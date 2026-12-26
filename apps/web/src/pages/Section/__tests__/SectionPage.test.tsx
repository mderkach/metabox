import { useSearch } from '@tanstack/react-router';
import { renderWithRouter } from '@test/renderWithRouter';
import { server } from '@test/server';
import { finishSidePanelTransition } from '@test/sidePanel';
import { act, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { http, HttpResponse } from 'msw';
import { beforeEach, describe, expect, it } from 'vitest';

import { CONFIG_ENDPOINT, ConfigDocumentState, findValue, parseSectionSearch } from '@entities/Config';
import { DAEMON_ENDPOINT } from '@entities/Daemon';
import { DAEMON_STATUS_FIXTURE } from '@entities/Daemon/__tests__/Daemon.fixture';

import { SectionNodes } from '../ui/SectionNodes';

/** A VLESS node from the text below: server, port and UUID are what the form will not save it without. */
const HK_01 = { type: 'vless', tag: 'hk-01', server: 'a.example', server_port: 443, uuid: 'REDACTED' };

const CONFIG_TEXT = `{
  // выходы
  "outbounds": [
    { "type": "direct", "tag": "direct" },
    { "type": "vless", "tag": "hk-01", "server": "a.example", "server_port": 443, "uuid": "REDACTED" },
  ],
}`;

function serveConfig(text: string) {
  server.use(
    http.get(CONFIG_ENDPOINT.config(), () => HttpResponse.text(text)),
    http.get(CONFIG_ENDPOINT.ruleSetFiles(), () => HttpResponse.json({ files: {}, etag: '"lists"' })),
    http.get(DAEMON_ENDPOINT.status(), () => HttpResponse.json(DAEMON_STATUS_FIXTURE))
  );
}

function draft(): string {
  return ConfigDocumentState.getState().draft ?? '';
}

/** A list node row: the name button covers it, the type and address sit beside it. */
async function findRow(name: string) {
  await screen.findByRole('button', { name });

  const row = screen.getAllByRole('listitem').find((item) => within(item).queryByRole('button', { name }) !== null);

  if (row === undefined) {
    throw new Error(`no row ${name}`);
  }

  return row;
}

/** Picks a node in the list: it opens in the panel named after it. */
async function openNode(user: ReturnType<typeof userEvent.setup>, name: string) {
  await user.click(await screen.findByRole('button', { name }));

  return screen.getByRole('complementary', { name });
}

function OutboundsSection() {
  return <SectionNodes section='outbounds' />;
}

function ProvidersSection() {
  return <SectionNodes section='providers' />;
}

function DnsRulesSection() {
  return <SectionNodes section='dnsRules' />;
}

function DnsSection() {
  return <SectionNodes section='dns' />;
}

function NtpSection() {
  return <SectionNodes section='ntp' />;
}

function ExperimentalSection() {
  return <SectionNodes section='experimental' />;
}

const DNS_TEXT = `{
  "dns": {
    // серверы
    "servers": [{ "type": "local", "tag": "local" }],
    "rules": [
      { "domain": ["a.example"], "server": "local" },
      { "query_type": ["AAAA"], "action": "reject" },
    ],
  },
}`;

describe('section screen', () => {
  beforeEach(() => {
    ConfigDocumentState.getState().reset();
  });

  it('section nodes are rows with type and address, and none is open', async () => {
    serveConfig(CONFIG_TEXT);

    renderWithRouter(OutboundsSection);

    const row = within(await findRow('hk-01'));

    expect(row.getByRole('button', { name: 'hk-01' })).toHaveAttribute('aria-pressed', 'false');
    expect(row.getByText('vless')).toBeInTheDocument();
    expect(row.getByText('a.example:443')).toBeInTheDocument();
    expect(screen.queryByRole('complementary')).not.toBeInTheDocument();
  });

  it('opens the node by its number from the address, also while the screen is already open', async () => {
    serveConfig(CONFIG_TEXT);

    const { router } = renderWithRouter(
      function OutboundsFromAddress() {
        const { node } = useSearch({ strict: false });

        return <SectionNodes section='outbounds' requestedNode={node} />;
      },
      { validateSearch: parseSectionSearch, initialEntry: '/?node=2' }
    );

    expect(await screen.findByRole('complementary', { name: 'hk-01' })).toBeInTheDocument();

    await act(async () => {
      await router.navigate({ to: '/', search: { node: 1 } });
    });

    expect(await screen.findByRole('complementary', { name: 'direct' })).toBeInTheDocument();
  });

  it('a picked node opens in the panel with focus on its name, another row switches it, Escape closes', async () => {
    serveConfig(CONFIG_TEXT);

    const user = userEvent.setup();

    renderWithRouter(OutboundsSection);

    const panel = within(await openNode(user, 'hk-01'));

    expect(panel.getByRole('heading', { name: 'hk-01' })).toHaveFocus();
    expect(screen.getByRole('button', { name: 'hk-01' })).toHaveAttribute('aria-pressed', 'true');

    await user.click(screen.getByRole('button', { name: 'direct' }));

    expect(screen.getByRole('complementary', { name: 'direct' })).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'hk-01' })).toHaveAttribute('aria-pressed', 'false');

    await user.keyboard('{Escape}');

    await waitFor(() => {
      expect(screen.queryByRole('complementary')).not.toBeInTheDocument();
    });
  });

  it('the arrow keys move between node rows and Enter opens the row in focus', async () => {
    serveConfig(CONFIG_TEXT);

    const user = userEvent.setup();

    renderWithRouter(OutboundsSection);

    (await screen.findByRole('button', { name: 'direct' })).focus();
    await user.keyboard('{ArrowDown}');

    expect(screen.getByRole('button', { name: 'hk-01' })).toHaveFocus();

    await user.keyboard('{ArrowDown}{ArrowUp}');

    expect(screen.getByRole('button', { name: 'direct' })).toHaveFocus();

    await user.keyboard('{ArrowDown}{Enter}');

    expect(await screen.findByRole('complementary', { name: 'hk-01' })).toBeInTheDocument();
  });

  it('the arrow keys on the panel title open the neighbouring node, not past the ends', async () => {
    serveConfig(CONFIG_TEXT);

    const user = userEvent.setup();

    renderWithRouter(OutboundsSection);
    await openNode(user, 'direct');

    await user.keyboard('{ArrowUp}');

    expect(screen.getByRole('complementary', { name: 'direct' })).toBeInTheDocument();

    await user.keyboard('{ArrowDown}');

    const panel = await screen.findByRole('complementary', { name: 'hk-01' });

    expect(within(panel).getByRole('heading', { name: 'hk-01' })).toHaveFocus();

    await user.keyboard('{ArrowDown}');

    expect(screen.getByRole('complementary', { name: 'hk-01' })).toBeInTheDocument();
  });

  it('Escape closes the node panel and returns focus to its row', async () => {
    serveConfig(CONFIG_TEXT);

    const user = userEvent.setup();

    renderWithRouter(OutboundsSection);

    const row = await screen.findByRole('button', { name: 'hk-01' });

    await user.click(row);
    await user.keyboard('{Escape}');

    await waitFor(() => {
      expect(screen.queryByRole('complementary')).not.toBeInTheDocument();
    });

    finishSidePanelTransition();

    expect(row).toHaveFocus();
  });

  it('the close button returns focus to the row the panel was opened from', async () => {
    serveConfig(CONFIG_TEXT);

    const user = userEvent.setup();

    renderWithRouter(OutboundsSection);

    const row = await screen.findByRole('button', { name: 'direct' });
    const panel = within(await openNode(user, 'direct'));

    await user.click(panel.getByRole('button', { name: 'Закрыть панель' }));

    finishSidePanelTransition();

    expect(row).toHaveFocus();
  });

  it('the add panel and a node panel replace each other', async () => {
    serveConfig(CONFIG_TEXT);

    const user = userEvent.setup();

    renderWithRouter(OutboundsSection);

    const add = await screen.findByRole('button', { name: 'Добавить запись' });

    await openNode(user, 'hk-01');

    expect(add).toHaveAttribute('aria-expanded', 'false');

    await user.click(add);

    expect(screen.getByRole('complementary', { name: 'Новая запись' })).toBeInTheDocument();
    expect(screen.queryByRole('complementary', { name: 'hk-01' })).not.toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'hk-01' })).toHaveAttribute('aria-pressed', 'false');

    await openNode(user, 'hk-01');

    expect(screen.queryByRole('complementary', { name: 'Новая запись' })).not.toBeInTheDocument();
    expect(add).toHaveAttribute('aria-expanded', 'false');
  });

  it('opens an outbound node with a form, and the same node as text on the JSON tab', async () => {
    serveConfig(CONFIG_TEXT);

    const user = userEvent.setup();

    renderWithRouter(OutboundsSection);

    const node = within(await openNode(user, 'hk-01'));

    expect(node.getByRole('tab', { name: 'Форма' })).toHaveAttribute('aria-selected', 'true');
    expect(node.getByRole('textbox', { name: 'Адрес сервера' })).toHaveValue('a.example');

    await user.click(node.getByRole('tab', { name: 'JSON' }));

    const rawBox = node.getByRole('textbox', { name: 'Запись hk-01 текстом' });
    expect(rawBox).toHaveAttribute('readonly');
    expect(rawBox).toHaveValue(JSON.stringify({ ...HK_01, uuid: '••••••' }, null, 2));

    await user.click(node.getByRole('button', { name: 'Показать секреты' }));
    expect(rawBox).toHaveValue(JSON.stringify(HK_01, null, 2));
    expect(screen.getByRole('button', { name: 'direct' })).toHaveAttribute('aria-pressed', 'false');
  });

  it('a field edit by the form lands as one line: the comment and the neighboring node are intact', async () => {
    serveConfig(CONFIG_TEXT);

    const user = userEvent.setup();

    renderWithRouter(OutboundsSection);

    const node = within(await openNode(user, 'hk-01'));

    const server = node.getByRole('textbox', { name: 'Адрес сервера' });

    await user.clear(server);
    await user.type(server, 'b.example');

    await waitFor(() => {
      expect(findValue(ConfigDocumentState.getState().draft ?? '{}', ['outbounds', 1, 'server'])).toBe('b.example');
    });

    const draft = ConfigDocumentState.getState().draft ?? '';
    const lines = CONFIG_TEXT.split('\n');

    expect(draft.split('\n').filter((line, index) => line !== lines[index])).toHaveLength(1);
    expect(draft).toContain('// выходы');
    expect(findValue(draft, ['outbounds', 0])).toEqual({ type: 'direct', tag: 'direct' });
  });

  it('a node edit by text goes into the draft precisely: the comment and the neighboring node are intact', async () => {
    serveConfig(CONFIG_TEXT);

    const user = userEvent.setup();

    renderWithRouter(OutboundsSection);

    const node = within(await openNode(user, 'direct'));

    await user.click(node.getByRole('tab', { name: 'JSON' }));

    const editor = node.getByRole('textbox', { name: 'Запись direct текстом' });

    await user.clear(editor);
    await user.paste('{ "type": "direct", "tag": "main" }');

    await waitFor(() => {
      expect(ConfigDocumentState.getState().draft).toContain('"tag": "main"');
    });

    const draft = ConfigDocumentState.getState().draft ?? '';

    expect(draft).toContain('// выходы');
    expect(draft).toContain('"hk-01"');
  });

  it('an empty list section is called empty, not broken', async () => {
    serveConfig(CONFIG_TEXT);

    renderWithRouter(ProvidersSection);

    expect(await screen.findByText('Записей нет')).toBeInTheDocument();
  });

  it('a DNS rule edit lands in dns.rules: servers and the comment are intact', async () => {
    serveConfig(DNS_TEXT);

    const user = userEvent.setup();

    renderWithRouter(DnsRulesSection);

    const node = within(await openNode(user, 'dns.rules[1]'));

    const editor = node.getByRole('textbox', { name: 'Запись dns.rules[1] текстом' });

    await user.clear(editor);
    await user.paste('{ "query_type": ["HTTPS"], "action": "reject" }');

    await waitFor(() => {
      expect(ConfigDocumentState.getState().draft).toContain('"HTTPS"');
    });

    const draft = ConfigDocumentState.getState().draft ?? '';

    expect(findValue(draft, ['dns', 'rules', 1])).toEqual({ query_type: ['HTTPS'], action: 'reject' });
    expect(findValue(draft, ['dns', 'rules', 0])).toEqual({ domain: ['a.example'], server: 'local' });
    expect(findValue(draft, ['dns', 'servers'])).toEqual([{ type: 'local', tag: 'local' }]);
    expect(draft).toContain('// серверы');
  });

  it('dns scalars are edited by the form above the servers: one line, servers and the comment are intact', async () => {
    const text = `{
  "dns": {
    // серверы
    "servers": [{ "type": "local", "tag": "local" }],
    "final": "local",
  },
}`;
    const user = userEvent.setup();

    serveConfig(text);
    renderWithRouter(DnsSection);

    const settings = within(await screen.findByRole('region', { name: 'Параметры DNS' }));

    expect(screen.getByRole('button', { name: 'local' })).toBeInTheDocument();

    await user.click(settings.getByRole('button', { name: 'Параметры DNS' }));
    await user.clear(settings.getByRole('textbox', { name: 'DNS-сервер по умолчанию' }));
    await user.type(settings.getByRole('textbox', { name: 'DNS-сервер по умолчанию' }), 'remote');

    await waitFor(() => {
      expect(findValue(draft(), ['dns', 'final'])).toBe('remote');
    });
    expect(
      draft()
        .split('\n')
        .filter((line, index) => line !== text.split('\n')[index])
    ).toEqual(['    "final": "remote",']);
    expect(draft()).toContain('// серверы');
    expect(findValue(draft(), ['dns', 'servers', 0, 'tag'])).toBe('local');
  });

  it('experimental opens with a form: the secret is hidden, its edit lands as one line', async () => {
    const text = `{
  "experimental": {
    // панель
    "clash_api": { "external_controller": "127.0.0.1:9090", "secret": "old" },
  },
}`;
    const user = userEvent.setup();

    serveConfig(text);
    renderWithRouter(ExperimentalSection);

    const node = within(await screen.findByRole('region', { name: 'experimental' }));
    const secret = node.getByLabelText('Секрет');

    expect(screen.getAllByRole('region')).toHaveLength(1);
    expect(secret).toHaveAttribute('type', 'password');

    await user.clear(secret);
    await user.type(secret, 'new');

    await waitFor(() => {
      expect(findValue(draft(), ['experimental', 'clash_api', 'secret'])).toBe('new');
    });
    expect(
      draft()
        .split('\n')
        .filter((line, index) => line !== text.split('\n')[index])
    ).toEqual(['    "clash_api": { "external_controller": "127.0.0.1:9090", "secret": "new" },']);
  });

  it('a node without a tag and type is named by the path in the file, not by the tab name', async () => {
    serveConfig(DNS_TEXT);

    renderWithRouter(DnsRulesSection);

    expect(await screen.findByRole('button', { name: 'dns.rules[0]' })).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'dnsRules[0]' })).not.toBeInTheDocument();
  });

  it('a missing ntp opens as an empty node, saving creates the section', async () => {
    serveConfig(CONFIG_TEXT);

    const user = userEvent.setup();

    renderWithRouter(NtpSection);

    const editor = await screen.findByRole('textbox', { name: 'Запись ntp текстом' });

    expect(editor).toHaveValue('{}');

    await user.clear(editor);
    await user.paste('{ "enabled": true, "server": "time.example" }');

    await waitFor(() => {
      expect(findValue(ConfigDocumentState.getState().draft ?? '{}', ['ntp'])).toEqual({
        enabled: true,
        server: 'time.example',
      });
    });

    const draft = ConfigDocumentState.getState().draft ?? '';

    expect(draft).toContain('// выходы');
    expect(findValue(draft, ['outbounds', 1])).toEqual(HK_01);
  });

  it('the toolbar button opens a panel with focus on the heading, Escape closes and returns focus', async () => {
    serveConfig(CONFIG_TEXT);

    const user = userEvent.setup();

    renderWithRouter(OutboundsSection);

    const open = await screen.findByRole('button', { name: 'Добавить запись' });

    await user.click(open);

    const panel = screen.getByRole('complementary', { name: 'Новая запись' });

    expect(within(panel).getByRole('heading', { name: 'Новая запись' })).toHaveFocus();
    expect(open).toHaveAttribute('aria-expanded', 'true');

    await user.keyboard('{Escape}');

    await waitFor(() => {
      expect(screen.queryByRole('complementary')).not.toBeInTheDocument();
    });

    finishSidePanelTransition();

    expect(open).toHaveFocus();
  });

  it('adds an outbound from a share link and opens it in the node form', async () => {
    serveConfig(CONFIG_TEXT);

    const user = userEvent.setup();
    const publicKey = 'jNXHt1yRo0vDuchQlIP6Z0ZvjT3KtzVI-T4E7RoLJS0';

    renderWithRouter(OutboundsSection);

    await user.click(await screen.findByRole('button', { name: 'Добавить запись' }));

    const panel = within(screen.getByRole('complementary', { name: 'Новая запись' }));

    await user.click(panel.getByRole('textbox', { name: 'Вставить ссылку' }));
    await user.paste(
      `vless://${HK_01.uuid}@b.example:8443?security=reality&sni=www.example&fp=chrome&pbk=${publicKey}&sid=ab#nl-01`
    );
    await user.click(panel.getByRole('button', { name: 'Добавить по ссылке' }));

    await waitFor(() => {
      expect(findValue(draft(), ['outbounds', 2])).toEqual({
        type: 'vless',
        tag: 'nl-01',
        server: 'b.example',
        server_port: 8443,
        uuid: HK_01.uuid,
        tls: {
          enabled: true,
          server_name: 'www.example',
          utls: { enabled: true, fingerprint: 'chrome' },
          reality: { enabled: true, public_key: publicKey, short_id: 'ab' },
        },
      });
    });
    expect(draft()).toContain('// выходы');

    const node = within(await screen.findByRole('complementary', { name: 'nl-01' }));

    expect(await node.findByRole('textbox', { name: 'Адрес сервера' })).toHaveValue('b.example');
  });

  it('names a link it cannot read and writes nothing', async () => {
    serveConfig(CONFIG_TEXT);

    const user = userEvent.setup();

    renderWithRouter(OutboundsSection);

    await user.click(await screen.findByRole('button', { name: 'Добавить запись' }));

    const panel = within(screen.getByRole('complementary', { name: 'Новая запись' }));

    await user.click(panel.getByRole('textbox', { name: 'Вставить ссылку' }));
    await user.paste('tuic://uuid:pass@example.com:443');
    await user.click(panel.getByRole('button', { name: 'Добавить по ссылке' }));

    expect(await panel.findByRole('alert')).toHaveTextContent(
      'Ссылка не распознана: поддерживаются vless://, vmess://, trojan://, ss:// и hysteria2://'
    );
    expect(ConfigDocumentState.getState().draft).toBeNull();
  });

  it('an object section and a list without a registry have no add button', async () => {
    serveConfig(DNS_TEXT);

    renderWithRouter(DnsRulesSection);

    expect(await screen.findByRole('button', { name: 'dns.rules[0]' })).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Добавить запись' })).not.toBeInTheDocument();
  });

  it('deletes a node after a confirmation that names what still points to it', async () => {
    serveConfig(`{
  // выходы
  "outbounds": [
    { "type": "direct", "tag": "direct" },
    { "type": "vless", "tag": "hk-01", "server": "a.example", "server_port": 443, "uuid": "REDACTED" },
  ],
  "route": { "rules": [{ "domain": ["a.example"], "outbound": "hk-01" }], "final": "hk-01" },
}`);

    const user = userEvent.setup();

    renderWithRouter(OutboundsSection);

    const node = within(await openNode(user, 'hk-01'));

    await user.click(node.getByRole('button', { name: 'Удалить «hk-01»' }));

    const dialog = await screen.findByRole('alertdialog', { name: 'Удалить «hk-01»?' });

    expect(
      within(dialog)
        .getAllByRole('listitem')
        .map((item) => item.textContent)
    ).toEqual(['правило 1', 'параметр route.final']);

    await user.click(within(dialog).getByRole('button', { name: 'Удалить' }));

    await waitFor(() => {
      expect(findValue(draft(), ['outbounds'])).toEqual([{ type: 'direct', tag: 'direct' }]);
    });
    expect(draft()).toContain('// выходы');
    expect(screen.queryByRole('complementary', { name: 'hk-01' })).not.toBeInTheDocument();
  });

  it('an object section node has no delete button', async () => {
    serveConfig('{ "ntp": { "enabled": true } }');

    renderWithRouter(NtpSection);

    expect(await screen.findByRole('region', { name: 'ntp' })).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: /Удалить/ })).not.toBeInTheDocument();
  });

  it('names a group type in words beside its config key', async () => {
    serveConfig(
      '{ "outbounds": [{ "type": "urltest", "tag": "auto", "outbounds": ["a"] }, { "type": "direct", "tag": "a" }] }'
    );

    renderWithRouter(OutboundsSection);

    const node = within(await findRow('auto'));

    expect(node.getByText('выбирает сама по задержке')).toBeInTheDocument();
    expect(node.getByText('urltest')).toBeInTheDocument();
  });

  it('the outbound add panel has one main button: adding by link, the manual one is secondary', async () => {
    serveConfig(CONFIG_TEXT);

    const user = userEvent.setup();

    renderWithRouter(OutboundsSection);

    await user.click(await screen.findByRole('button', { name: 'Добавить запись' }));

    const panel = within(screen.getByRole('complementary', { name: 'Новая запись' }));

    expect(panel.getByRole('button', { name: 'Добавить по ссылке' })).toHaveClass('bg-primary');
    expect(panel.getByRole('button', { name: 'Добавить' })).not.toHaveClass('bg-primary');
  });

  it('announces omitted link parameters before adding a REALITY server and enables hybrid key exchange in the opened form', async () => {
    serveConfig(CONFIG_TEXT);
    const user = userEvent.setup();

    renderWithRouter(OutboundsSection);
    await user.click(await screen.findByRole('button', { name: 'Добавить запись' }));

    const addPanel = within(screen.getByRole('complementary', { name: 'Новая запись' }));
    const linkField = addPanel.getByRole('textbox', { name: 'Вставить ссылку' });
    const longParam = `unmapped-${'parameter'.repeat(18)}`;
    const base =
      'vless://01234567-89ab-4cde-8123-456789abcdef@proxy.example:443?security=reality&sni=example.com&pbk=AAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAA';

    await user.click(linkField);
    await user.paste(`${base}&${longParam}=hidden&spx=%2Fsecret#reality-check`);

    const warning = screen.getByRole('status');
    expect(warning).toHaveTextContent(longParam);
    expect(warning).toHaveTextContent('spx');
    expect(warning).not.toHaveTextContent('hidden');
    expect(warning).not.toHaveTextContent('/secret');

    await user.clear(linkField);
    await user.paste(`${base}&support-x25519mlkem768=true#reality-check`);
    expect(warning).toBeEmptyDOMElement();

    await user.tab();
    const submitLink = addPanel.getByRole('button', { name: 'Добавить по ссылке' });
    expect(submitLink).toHaveFocus();
    await user.keyboard('{Enter}');

    const openedPanel = within(await screen.findByRole('complementary', { name: 'reality-check' }));
    expect(openedPanel.getByRole('switch', { name: 'Гибридный обмен ключами' })).toBeChecked();
  });
});
