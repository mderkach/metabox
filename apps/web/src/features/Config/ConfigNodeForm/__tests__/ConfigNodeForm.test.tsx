import { act, render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import type { JSONPath } from 'jsonc-parser';
import { useMemo } from 'react';
import { beforeEach, describe, expect, it } from 'vitest';

import {
  ConfigDocumentState,
  findValue,
  isNodeRecognized,
  NODE_REGISTRY,
  useConfigCurrent,
  type NodeRegistry,
} from '@entities/Config';
import { isRecord } from '@shared/lib/isRecord';

import { ConfigNodeForm } from '../ui/ConfigNodeForm';

const TEXT = `{
  // выходы
  "outbounds": [
    { "type": "direct", "tag": "direct" },
    {
      "type": "vmess",
      // узел в Гонконге
      "tag": "hk-01",
      "server": "a.example",
      "server_port": 443,
      "network": "tcp",
      "tls": {
        "enabled": true,
        "server_name": "a.example",
        "alpn": "h2",
      },
    },
  ],
}`;

const VMESS: JSONPath = ['outbounds', 1];

/** The node is read from the store as on the screen: the form sees every text edit. */
function NodeFromStore({
  registry,
  path,
  guidedProfile,
}: {
  registry: NodeRegistry;
  path: JSONPath;
  guidedProfile?: null;
}) {
  const text = useConfigCurrent();
  const node = useMemo(() => (text === null ? undefined : findValue(text, path)), [text, path]);

  return isRecord(node) ? (
    <ConfigNodeForm registry={registry} path={path} node={node} guidedProfile={guidedProfile} />
  ) : null;
}

function renderVmess() {
  return render(<NodeFromStore registry={NODE_REGISTRY.Outbound} path={VMESS} guidedProfile={null} />);
}

function draft(): string {
  return ConfigDocumentState.getState().draft ?? '';
}

function changedLines(before: string, after: string): string[] {
  const lines = before.split('\n');

  return after.split('\n').filter((line, index) => line !== lines[index]);
}

/** Unset node fields are collapsed under "More parameters". */
async function showEmptyFields() {
  await userEvent.click(screen.getByRole('button', { name: /^Ещё параметры/ }));
}

describe('node form by schema', () => {
  beforeEach(() => {
    ConfigDocumentState.getState().reset();
    ConfigDocumentState.getState().load(TEXT);
  });

  it('draws a field by its kind and does not draw the node type', async () => {
    renderVmess();

    expect(screen.getByRole('textbox', { name: 'Адрес сервера' })).toHaveValue('a.example');
    expect(screen.getByRole('spinbutton', { name: 'Порт' })).toHaveValue(443);
    expect(screen.queryByRole('switch', { name: 'Tcp fast open' })).not.toBeInTheDocument();

    await showEmptyFields();

    expect(screen.getByRole('switch', { name: 'Tcp fast open' })).not.toBeChecked();
    expect(screen.queryByRole('combobox', { name: 'Domain strategy' })).not.toBeInTheDocument();
    expect(screen.getByRole('textbox', { name: 'Тайм-аут подключения' })).toHaveAttribute('placeholder', '10s, 1m30s');
    expect(screen.queryByRole('textbox', { name: 'type' })).not.toBeInTheDocument();
    expect(ConfigDocumentState.getState().draft).toBeNull();
  });

  it('uses readable labels and shows the raw key inside contextual help', async () => {
    const user = userEvent.setup();
    renderVmess();

    expect(screen.getByRole('spinbutton', { name: 'Порт' })).toBeInTheDocument();
    expect(screen.queryByText('server_port')).not.toBeInTheDocument();
    await user.click(screen.getByRole('button', { name: 'Справка о поле «Порт»' }));
    expect(within(await screen.findByRole('dialog', { name: 'Порт' })).getByText('server_port')).toBeInTheDocument();
    await user.keyboard('{Escape}');

    await showEmptyFields();

    expect(screen.getByRole('switch', { name: 'Tcp fast open' })).toBeInTheDocument();
  });

  it('a field edit lands as one line: a comment inside the node is intact', async () => {
    const user = userEvent.setup();

    renderVmess();

    const server = screen.getByRole('textbox', { name: 'Адрес сервера' });

    await user.clear(server);
    await user.paste('b.example');

    await waitFor(() => {
      expect(changedLines(TEXT, draft())).toEqual(['      "server": "b.example",']);
    });
    expect(draft()).toContain('// узел в Гонконге');
  });

  it('preserves empty array elements and JSONC comments in sibling arrays when editing tag', async () => {
    const mixedConfig = `{
  "inbounds": [
    { "type": "mixed", "tag": "in", "users": [{}, /* keep */ { "username": "alice" }] }
  ]
}`;
    ConfigDocumentState.getState().reset();
    ConfigDocumentState.getState().load(mixedConfig);
    const user = userEvent.setup();

    render(<NodeFromStore registry={NODE_REGISTRY.Inbound} path={['inbounds', 0]} guidedProfile={null} />);

    const tag = screen.getByRole('textbox', { name: 'Имя' });
    await user.type(tag, 'x');

    await waitFor(() => {
      expect(draft()).toContain('"tag": "inx"');
    });
    expect(draft()).toContain('/* keep */');
    expect(findValue(draft(), ['inbounds', 0, 'users'])).toEqual([{}, { username: 'alice' }]);
  });

  it('a cleared field is removed from the node, not written empty', async () => {
    const user = userEvent.setup();

    renderVmess();

    await user.clear(screen.getByRole('spinbutton', { name: 'Порт' }));
    // An emptied field leaves the node when it is left, not while it is being typed in.
    await user.tab();

    await waitFor(() => {
      expect(findValue(draft(), VMESS)).not.toHaveProperty('server_port');
    });
  });

  it('a flag resets to unset: the key leaves the file', async () => {
    const user = userEvent.setup();

    renderVmess();

    // The tls group is set in the node and open at once.
    await user.click(screen.getByRole('button', { name: 'Сбросить Включено' }));

    await waitFor(() => {
      expect(findValue(draft(), [...VMESS, 'tls'])).toEqual({ server_name: 'a.example', alpn: 'h2' });
    });
  });

  it('a one-string listable stays a string, with two becomes a list', async () => {
    const user = userEvent.setup();

    renderVmess();

    const alpn = screen.getByRole('textbox', { name: 'ALPN' });

    expect(
      within(screen.getByRole('list', { name: 'ALPN: значения' }))
        .getAllByRole('listitem')
        .map((item) => item.textContent)
    ).toEqual(['h2']);

    await user.click(screen.getByRole('button', { name: 'Убрать h2' }));
    await user.type(alpn, 'http/1.1');

    await waitFor(() => {
      expect(findValue(draft(), [...VMESS, 'tls', 'alpn'])).toBe('http/1.1');
    });

    await user.type(alpn, '{Enter}h2');

    await waitFor(() => {
      expect(findValue(draft(), [...VMESS, 'tls', 'alpn'])).toEqual(['http/1.1', 'h2']);
    });
  });

  it('a value set is written in schema order', async () => {
    const user = userEvent.setup();

    renderVmess();

    await user.click(screen.getByRole('button', { name: 'udp' }));

    await waitFor(() => {
      expect(findValue(draft(), [...VMESS, 'network'])).toEqual(['tcp', 'udp']);
    });
  });

  it('a group without values is collapsed, with values it is open', async () => {
    const user = userEvent.setup();

    renderVmess();
    await showEmptyFields();

    expect(screen.getByRole('button', { name: 'TLS' })).toHaveAttribute('aria-expanded', 'true');
    expect(screen.getByRole('textbox', { name: 'Имя сервера' })).toHaveValue('a.example');

    const multiplex = screen.getByRole('button', { name: 'Мультиплексирование' });

    expect(multiplex).toHaveAttribute('aria-expanded', 'false');
    expect(screen.queryByRole('switch', { name: 'Padding' })).not.toBeInTheDocument();

    await user.click(multiplex);

    expect(screen.getByRole('switch', { name: 'Padding' })).toBeInTheDocument();
  });

  it('lets a nested group shrink below its content so it fits a phone width', async () => {
    renderVmess();
    await showEmptyFields();

    // A fieldset keeps `min-width: min-content` by default, which widens the form past the viewport.
    expect(screen.getByRole('group', { name: 'TLS' })).toHaveClass('min-w-0');
  });

  it('names a duration in the wrong format and does not write it', async () => {
    const user = userEvent.setup();

    renderVmess();
    await showEmptyFields();

    const timeoutInput = screen.getByRole('textbox', { name: 'Тайм-аут подключения' });
    await user.click(timeoutInput);
    await user.paste('10 секунд');

    expect(await screen.findByRole('alert')).toHaveTextContent('Длительность в формате 10s, 1m30s, 500ms');

    expect(ConfigDocumentState.getState().draft).toBeNull();
  });

  it('"More parameters" with an invalid field inside does not collapse: the field that holds the writes stays visible', async () => {
    const user = userEvent.setup();

    renderVmess();
    await showEmptyFields();
    const timeoutInput = screen.getByRole('textbox', { name: 'Тайм-аут подключения' });
    await user.click(timeoutInput);
    await user.paste('10 секунд');
    await user.click(screen.getByRole('button', { name: /^Ещё параметры/ }));

    expect(screen.getByRole('button', { name: /^Ещё параметры/ })).toHaveAttribute('aria-expanded', 'true');
    expect(screen.getByRole('alert')).toHaveTextContent('Длительность в формате 10s, 1m30s, 500ms');
  });

  it('a collapsed group with an invalid field inside does not collapse', async () => {
    const user = userEvent.setup();

    renderVmess();
    await showEmptyFields();
    await user.click(screen.getByRole('button', { name: 'Мультиплексирование' }));
    await user.type(screen.getByRole('spinbutton', { name: 'Max connections' }), '1.5');
    await user.click(screen.getByRole('button', { name: 'Мультиплексирование' }));

    expect(screen.getByRole('button', { name: 'Мультиплексирование' })).toHaveAttribute('aria-expanded', 'true');
    expect(screen.getByRole('spinbutton', { name: 'Max connections' })).toHaveAttribute('aria-invalid', 'true');
  });

  it('names a port above 65535 and does not write it', async () => {
    const user = userEvent.setup();

    renderVmess();

    const port = screen.getByRole('spinbutton', { name: 'Порт' });

    await user.clear(port);
    await user.type(port, '65536');

    expect(await screen.findByRole('alert')).toHaveTextContent('Больше максимума поля');

    // Every keystroke writes: the draft keeps the last accepted value, not 65536.
    expect(findValue(draft(), [...VMESS, 'server_port'])).toBe(6553);
  });

  it('a "string or number" field writes digits as a number', async () => {
    const user = userEvent.setup();

    renderVmess();
    await showEmptyFields();

    await user.type(screen.getByRole('textbox', { name: 'Routing mark' }), '255');

    await waitFor(() => {
      expect(findValue(draft(), [...VMESS, 'routing_mark'])).toBe(255);
    });
  });

  it('an unknown kind is edited as JSON text, unparsed text stops the write', async () => {
    const user = userEvent.setup();

    renderVmess();
    await showEmptyFields();

    const resolver = screen.getByRole('textbox', { name: 'Domain resolver' });

    await user.click(resolver);
    await user.paste('{ "server": ');

    expect(screen.getByRole('alert')).toHaveTextContent('JSON не разобран');

    expect(ConfigDocumentState.getState().draft).toBeNull();

    await user.paste('"local" }');

    await waitFor(() => {
      expect(findValue(draft(), [...VMESS, 'domain_resolver'])).toEqual({ server: 'local' });
    });
  });

  it('unparsed text rewritten by a node edit from outside does not hold the write', async () => {
    const user = userEvent.setup();

    renderVmess();
    await showEmptyFields();

    const resolver = screen.getByRole('textbox', { name: 'Domain resolver' });

    await user.click(resolver);
    await user.paste('{ "server": ');

    ConfigDocumentState.getState().edit([...VMESS, 'domain_resolver'], 'local');

    // A set field leaves the collapse for the set ones: the element is mounted again.
    await waitFor(() => {
      expect(screen.getByRole('textbox', { name: 'Domain resolver' })).toHaveValue('"local"');
    });
    expect(screen.queryByRole('alert')).not.toBeInTheDocument();

    const server = screen.getByRole('textbox', { name: 'Адрес сервера' });

    await user.clear(server);
    await user.paste('b.example');

    await waitFor(() => {
      expect(findValue(draft(), [...VMESS, 'server'])).toBe('b.example');
    });
    expect(findValue(draft(), [...VMESS, 'domain_resolver'])).toBe('local');
  });

  it('a text edit of a field changed in the form earlier reaches it once focus left the form', async () => {
    const user = userEvent.setup();

    renderVmess();

    const server = screen.getByRole('textbox', { name: 'Адрес сервера' });

    await user.clear(server);
    await user.paste('form.example');
    await user.click(document.body);

    act(() => {
      ConfigDocumentState.getState().edit([...VMESS, 'server'], 'json.example');
    });

    await waitFor(() => {
      expect(server).toHaveValue('json.example');
    });

    const port = screen.getByRole('spinbutton', { name: 'Порт' });

    await user.clear(port);
    await user.type(port, '8443');

    await waitFor(() => {
      expect(findValue(draft(), [...VMESS, 'server_port'])).toBe(8443);
    });
    expect(findValue(draft(), [...VMESS, 'server'])).toBe('json.example');
  });

  it('a field filled under "More parameters" stays there after focus leaves the form and the node changes', async () => {
    const user = userEvent.setup();

    renderVmess();
    await showEmptyFields();
    await user.click(screen.getByRole('switch', { name: 'Tcp fast open' }));
    await user.click(document.body);

    const server = screen.getByRole('textbox', { name: 'Адрес сервера' });

    await user.clear(server);
    await user.paste('b.example');

    await waitFor(() => {
      expect(findValue(draft(), [...VMESS, 'server'])).toBe('b.example');
    });
    expect(
      within(screen.getByRole('group', { name: /^Ещё параметры/ })).getByRole('switch', { name: 'Tcp fast open' })
    ).toBeChecked();
  });

  it('an edit of the same node by text reaches the form, what was typed is not erased', async () => {
    const user = userEvent.setup();

    renderVmess();

    const server = screen.getByRole('textbox', { name: 'Адрес сервера' });

    await user.clear(server);
    await user.paste('typed.example');

    ConfigDocumentState.getState().edit([...VMESS, 'uuid'], 'REDACTED');

    expect(await screen.findByDisplayValue('REDACTED')).toBeInTheDocument();
    expect(server).toHaveValue('typed.example');
  });
});

/**
 * Golden on the corpus: a node of a real kind is edited by the form, and the file changes
 * by exactly one line: the other bytes, comments and key order are intact.
 */
const CORPUS = import.meta.glob<string>('/src/entities/Config/__tests__/corpus/*.json*', {
  query: '?raw',
  import: 'default',
  eager: true,
});

/**
 * The most expanded recognized outbound of the file with a tag: its form is edited,
 * it has the most neighboring lines, which the edit must not touch.
 */
function richestOutbound(text: string): number | null {
  const outbounds = findValue(text, ['outbounds']);
  let found: { index: number; size: number } | null = null;

  for (const [index, node] of (Array.isArray(outbounds) ? outbounds : []).entries()) {
    const size = isRecord(node) ? Object.keys(node).length : 0;

    if (
      isRecord(node) &&
      typeof node.tag === 'string' &&
      isNodeRecognized(NODE_REGISTRY.Outbound, node) &&
      size > (found?.size ?? 0)
    ) {
      found = { index, size };
    }
  }

  return found?.index ?? null;
}

const GOLDEN = Object.entries(CORPUS).flatMap(([path, text]) => {
  const index = richestOutbound(text);

  return index === null ? [] : [{ name: path.split('/').at(-1), text, index }];
});

/** Comment lines of the file: an edit by the form has no right to touch them. */
function commentLines(text: string): string[] {
  return text.split(/\r?\n/).filter((line) => /^\s*(?:\/\/|\/\*)/.test(line));
}

const WIREGUARD_TEXT = `{
  "endpoints": [
    {
      "type": "wireguard",
      "tag": "wg",
      "address": "10.0.0.2/32",
      "peers": [{ "address": "b.example", "port": 51820, "public_key": "pub", "pre_shared_key": "psk-1" }],
    },
  ],
}`;

const WIREGUARD: JSONPath = ['endpoints', 0];

describe('JSON text field with secrets', () => {
  beforeEach(() => {
    ConfigDocumentState.getState().reset();
    ConfigDocumentState.getState().load(WIREGUARD_TEXT);
  });

  it('shows the secrets inside masked and read-only until revealed', async () => {
    const user = userEvent.setup();

    render(<NodeFromStore registry={NODE_REGISTRY.Endpoint} path={WIREGUARD} />);
    await user.click(screen.getByRole('button', { name: 'Расширенные параметры' }));

    const peers = screen.getByRole('textbox', { name: 'Пиры' });

    expect(peers).toHaveAttribute('readonly');
    expect(peers).not.toHaveDisplayValue(/psk-1/);
    expect(peers).toHaveDisplayValue(/"public_key": "pub"/);

    await user.click(screen.getByRole('button', { name: 'Показать Пиры' }));

    const revealed = screen.getByRole('textbox', { name: 'Пиры' });

    expect(revealed).not.toHaveAttribute('readonly');
    expect(revealed).toHaveDisplayValue(/"pre_shared_key": "psk-1"/);

    await user.click(screen.getByRole('button', { name: 'Скрыть Пиры' }));

    expect(screen.getByRole('textbox', { name: 'Пиры' })).toHaveAttribute('readonly');
  });

  it('the mask does not reach the draft: an edit of a neighbouring field keeps the secret', async () => {
    const user = userEvent.setup();

    render(<NodeFromStore registry={NODE_REGISTRY.Endpoint} path={WIREGUARD} />);

    await user.click(screen.getByRole('button', { name: 'Убрать 10.0.0.2/32' }));
    await user.type(screen.getByRole('textbox', { name: 'Адреса интерфейса' }), '10.0.0.3/32');

    await waitFor(() => {
      expect(findValue(draft(), [...WIREGUARD, 'address'])).toBe('10.0.0.3/32');
    });
    expect(findValue(draft(), [...WIREGUARD, 'peers', 0, 'pre_shared_key'])).toBe('psk-1');
  });

  it('unparsed text of a revealed field that lost its secrets still stops the write', async () => {
    const user = userEvent.setup();

    render(<NodeFromStore registry={NODE_REGISTRY.Endpoint} path={WIREGUARD} />);
    await user.click(screen.getByRole('button', { name: 'Расширенные параметры' }));

    await user.click(screen.getByRole('button', { name: 'Показать Пиры' }));

    const peers = screen.getByRole('textbox', { name: 'Пиры' });

    await user.clear(peers);
    await user.paste('[{ "address": "c.example" }');

    expect(screen.queryByRole('button', { name: 'Скрыть Пиры' })).not.toBeInTheDocument();
    expect(screen.getByText(/JSON не разобран/)).toHaveAttribute('role', 'alert');

    expect(ConfigDocumentState.getState().draft).toBeNull();
  });

  it('a JSON field without secrets has no show button', async () => {
    const user = userEvent.setup();

    ConfigDocumentState.getState().reset();
    ConfigDocumentState.getState().load(WIREGUARD_TEXT.replace(', "pre_shared_key": "psk-1"', ''));

    render(<NodeFromStore registry={NODE_REGISTRY.Endpoint} path={WIREGUARD} />);
    await user.click(screen.getByRole('button', { name: 'Расширенные параметры' }));

    expect(screen.getByRole('textbox', { name: 'Пиры' })).not.toHaveAttribute('readonly');
    expect(screen.queryByRole('button', { name: 'Показать Пиры' })).not.toBeInTheDocument();
  });
});

describe('JSON text field with secrets in other shapes', () => {
  /** The token is made up. */
  const HEADERS_TEXT = `{
  "outbounds": [
    {
      "type": "trojan",
      "tag": "ws",
      "server": "a.example",
      "server_port": 443,
      "transport": { "type": "ws", "path": "/ws", "headers": { "Host": "a.example", "Authorization": ["Bearer t-1"] } },
    },
  ],
}`;

  beforeEach(() => {
    ConfigDocumentState.getState().reset();
    ConfigDocumentState.getState().load(HEADERS_TEXT);
  });

  it('hides an Authorization header in another case and given as a list', async () => {
    const user = userEvent.setup();

    render(<NodeFromStore registry={NODE_REGISTRY.Outbound} path={['outbounds', 0]} />);

    const transport = screen.getByRole('textbox', { name: 'Транспорт' });

    expect(transport).toHaveAttribute('readonly');
    expect(transport).not.toHaveDisplayValue(/Bearer t-1/);
    expect(transport).toHaveDisplayValue(/"Host": "a.example"/);

    await user.click(screen.getByRole('button', { name: 'Показать Транспорт' }));

    expect(screen.getByRole('textbox', { name: 'Транспорт' })).toHaveDisplayValue(/"Bearer t-1"/);
  });
});

describe('node form on the config corpus', () => {
  beforeEach(() => {
    ConfigDocumentState.getState().reset();
  });

  it('the corpus has nodes to edit', () => {
    expect(GOLDEN.length).toBeGreaterThan(0);
  });

  it.each(GOLDEN)('$name: a tag edit by the form changes one line of the file', async ({ text, index }) => {
    const user = userEvent.setup();
    const path = ['outbounds', index];

    ConfigDocumentState.getState().load(text);
    render(<NodeFromStore registry={NODE_REGISTRY.Outbound} path={path} />);

    const tag = screen.getByRole('textbox', { name: 'Имя' });

    await user.click(tag);
    await user.paste('-edited');

    await waitFor(() => {
      expect(changedLines(text, draft())).toHaveLength(1);
    });
    expect(changedLines(text, draft())[0]).toContain('-edited"');
    expect(draft().split(/\r?\n/)).toHaveLength(text.split(/\r?\n/).length);
    expect(commentLines(draft())).toEqual(commentLines(text));
  });
});

describe('subscription tag collision in the editor form', () => {
  it('preserves the draft when a subscription is renamed to a rule set tag', async () => {
    const text =
      '{"providers":[{"type":"remote","tag":"sub","url":"https://example.test/sub"}],"route":{"rule_set":[{"type":"remote","tag":"set"}]}}';
    ConfigDocumentState.getState().reset();
    ConfigDocumentState.getState().load(text);
    const user = userEvent.setup();

    render(<NodeFromStore registry={NODE_REGISTRY.Provider} path={['providers', 0]} />);

    const tag = screen.getByRole('textbox', { name: 'Имя' });

    await user.clear(tag);
    await user.paste('set');
    expect(await screen.findByText(/Этот тег уже использует/)).toBeInTheDocument();
    expect(tag).toHaveValue('set');
    expect(ConfigDocumentState.getState().draft).toBeNull();

    await user.clear(tag);
    await user.paste('backup');
    await waitFor(() => {
      expect(findValue(draft(), ['providers', 0])).toEqual({
        type: 'remote',
        tag: 'backup',
        url: 'https://example.test/sub',
      });
    });
    expect(screen.queryByText(/Этот тег уже использует/)).not.toBeInTheDocument();
  });

  it('rejects renaming a masque outbound to a remote rule set tag while allowing non-masque outbounds', async () => {
    const text =
      '{"outbounds":[{"type":"masque","tag":"cf","server":"engage.cloudflareclient.com","server_port":443,"private_key":"k","peer_public_key":"p","local_address":["172.16.0.2/32"]},{"type":"direct","tag":"direct"}],"route":{"rule_set":[{"type":"remote","tag":["geo","shared"]}]}}';
    ConfigDocumentState.getState().reset();
    ConfigDocumentState.getState().load(text);
    const user = userEvent.setup();

    render(<NodeFromStore registry={NODE_REGISTRY.Outbound} path={['outbounds', 0]} />);

    const tag = screen.getByRole('textbox', { name: 'Имя' });

    await user.clear(tag);
    await user.paste('shared');
    expect(await screen.findByText(/Этот тег уже использует/)).toBeInTheDocument();
    expect(tag).toHaveValue('shared');
    expect(ConfigDocumentState.getState().draft).toBeNull();

    await user.clear(tag);
    await user.paste('cf-alt');
    await waitFor(() => {
      expect(findValue(draft(), ['outbounds', 0, 'tag'])).toBe('cf-alt');
    });
  });
});

describe('deprecated fields in a node form', () => {
  const path = ['outbounds', 0];
  const legacy = {
    type: 'hysteria',
    tag: 'legacy',
    server: '192.0.2.10',
    server_port: 443,
    disable_mtu_discovery: false,
    recv_window_conn: 0,
  };

  beforeEach(() => {
    ConfigDocumentState.getState().reset();
  });

  it('marks explicit false and zero and preserves them through an adjacent change', async () => {
    const user = userEvent.setup();
    const source = JSON.stringify({ outbounds: [legacy] }, null, 2);

    ConfigDocumentState.getState().load(source);
    render(<NodeFromStore registry={NODE_REGISTRY.Outbound} path={path} />);

    expect(screen.getByRole('switch', { name: 'Отключить определение MTU' })).not.toBeChecked();
    expect(screen.getByRole('spinbutton', { name: 'Окно приёма потока' })).toHaveValue(0);
    expect(screen.getAllByText('Устарело')).toHaveLength(2);

    const port = screen.getByRole('spinbutton', { name: 'Порт' });
    await user.clear(port);
    await user.type(port, '8443');
    await user.tab();

    expect(changedLines(source, draft())).toEqual(['      "server_port": 8443,']);
    expect(findValue(draft(), path)).toEqual({ ...legacy, server_port: 8443 });
  });

  it('edits an existing old value and removes only the explicitly selected key', async () => {
    const user = userEvent.setup();

    ConfigDocumentState.getState().load(JSON.stringify({ outbounds: [legacy] }));
    render(<NodeFromStore registry={NODE_REGISTRY.Outbound} path={path} />);

    const receiveWindow = screen.getByRole('spinbutton', { name: 'Окно приёма потока' });
    await user.clear(receiveWindow);
    await user.type(receiveWindow, '2048');
    await waitFor(() => {
      expect(findValue(draft(), [...path, 'recv_window_conn'])).toBe(2048);
    });

    await user.click(screen.getByRole('button', { name: 'Удалить «Окно приёма потока»' }));
    expect(screen.queryByRole('spinbutton', { name: 'Окно приёма потока' })).not.toBeInTheDocument();
    expect(findValue(draft(), [...path, 'recv_window_conn'])).toBeUndefined();
    expect(findValue(draft(), [...path, 'disable_mtu_discovery'])).toBe(false);

    const name = screen.getByRole('textbox', { name: 'Имя' });
    await user.type(name, '-changed');
    await user.tab();
    expect(findValue(draft(), [...path, 'recv_window_conn'])).toBeUndefined();
  });

  it('keeps omitted old fields out of the advanced group', async () => {
    ConfigDocumentState.getState().load(JSON.stringify({ outbounds: [{ type: 'hysteria', tag: 'new' }] }));
    render(<NodeFromStore registry={NODE_REGISTRY.Outbound} path={path} />);

    await showEmptyFields();

    expect(screen.queryByRole('switch', { name: 'Отключить определение MTU' })).not.toBeInTheDocument();
    expect(screen.queryByRole('spinbutton', { name: 'Окно приёма потока' })).not.toBeInTheDocument();
    expect(screen.queryByText('Устарело')).not.toBeInTheDocument();
  });

  it('preserves an explicitly empty deprecated list during a neighbouring edit', async () => {
    const user = userEvent.setup();
    const tunPath = ['inbounds', 0];
    const tun = { type: 'tun', tag: 'legacy-tun', inet4_address: [] };
    ConfigDocumentState.getState().load(JSON.stringify({ inbounds: [tun] }));
    render(<NodeFromStore registry={NODE_REGISTRY.Inbound} path={tunPath} />);

    expect(screen.getByText('Устарело')).toBeInTheDocument();

    await user.type(screen.getByRole('textbox', { name: 'Имя' }), '-edited');
    await user.tab();

    expect(findValue(draft(), tunPath)).toEqual({ ...tun, tag: 'legacy-tun-edited' });

    await user.click(screen.getByRole('button', { name: /^Удалить «/ }));
    expect(findValue(draft(), tunPath)).toEqual({ type: 'tun', tag: 'legacy-tun-edited' });
  });

  it('does not classify a provider download outbound as deprecated', () => {
    ConfigDocumentState.getState().load(
      JSON.stringify({
        providers: [
          { type: 'remote', tag: 'provider', url: 'https://example.test/provider', download_detour: 'direct' },
        ],
      })
    );
    render(<NodeFromStore registry={NODE_REGISTRY.Provider} path={['providers', 0]} />);

    expect(screen.getByRole('textbox', { name: 'Выход для скачивания' })).toHaveValue('direct');
    expect(screen.queryByText('Устарело')).not.toBeInTheDocument();
  });

  it('opens an unset replacement control inside collapsed Advanced without modifying the draft', async () => {
    const user = userEvent.setup();
    const hysteriaPath: JSONPath = ['outbounds', 0];
    const source = JSON.stringify({
      outbounds: [{ type: 'hysteria', tag: 'hy', server: 'hy.example', disable_mtu_discovery: false }],
    });

    ConfigDocumentState.getState().load(source);
    const initialRevision = ConfigDocumentState.getState().revision;

    render(<NodeFromStore registry={NODE_REGISTRY.Outbound} path={hysteriaPath} />);

    expect(screen.queryByRole('switch', { name: 'Disable path mtu discovery' })).not.toBeInTheDocument();

    await user.click(screen.getByRole('button', { name: 'Справка о поле «Отключить определение MTU»' }));
    await user.click(await screen.findByRole('button', { name: 'Перейти к полю «Disable path mtu discovery»' }));

    const replacementControl = await screen.findByRole('switch', { name: 'Disable path mtu discovery' });

    await waitFor(() => {
      expect(replacementControl).toHaveFocus();
    });
    expect(ConfigDocumentState.getState().draft).toBeNull();
    expect(ConfigDocumentState.getState().revision).toBe(initialRevision);
  });

  it('opens an unset replacement control inside a collapsed nested group without modifying the draft', async () => {
    const user = userEvent.setup();
    const inboundPath: JSONPath = ['inbounds', 0];
    const source = JSON.stringify({
      inbounds: [
        {
          type: 'http',
          tag: 'in-http',
          listen: '127.0.0.1',
          tls: { enabled: true, acme: { domain: ['example.com'] } },
        },
      ],
    });

    ConfigDocumentState.getState().load(source);
    render(<NodeFromStore registry={NODE_REGISTRY.Inbound} path={inboundPath} />);

    await user.click(screen.getByRole('button', { name: 'Справка о поле «Acme»' }));
    await user.click(await screen.findByRole('button', { name: 'Перейти к полю «Certificate provider»' }));

    const replacementControl = await screen.findByRole('textbox', { name: 'Certificate provider' });

    await waitFor(() => {
      expect(replacementControl).toHaveFocus();
    });
    expect(ConfigDocumentState.getState().draft).toBeNull();
  });

  it('shows plain deprecation guidance without a link when no single-entry replacement target exists', async () => {
    const user = userEvent.setup();
    const tunPath: JSONPath = ['inbounds', 0];

    ConfigDocumentState.getState().load(JSON.stringify({ inbounds: [{ type: 'tun', tag: 'tun0', gso: true }] }));
    render(<NodeFromStore registry={NODE_REGISTRY.Inbound} path={tunPath} />);

    await user.click(screen.getByRole('button', { name: 'Справка о поле «Gso»' }));

    expect(await screen.findByText('gso')).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: /^Перейти к полю/ })).not.toBeInTheDocument();
    expect(screen.queryByRole('button', { name: /^Открыть / })).not.toBeInTheDocument();
  });
});
