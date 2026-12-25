import { renderWithRouter } from '@test/renderWithRouter';
import { server } from '@test/server';
import { screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import i18next from 'i18next';
import { http, HttpResponse } from 'msw';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';

import { CONFIG_ENDPOINT, ConfigDocumentState, type GenericSection } from '@entities/Config';
import { DAEMON_ENDPOINT } from '@entities/Daemon';
import { DAEMON_STATUS_FIXTURE } from '@entities/Daemon/__tests__/Daemon.fixture';
import { ConfigSchema } from '@shared/api/generated';
import { parseJsonc } from '@shared/lib/jsonc';

import { SectionNodes } from '../ui/SectionNodes';

const PRIV_KEY = 'AAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAA=';
const PUB_KEY = 'BBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBA=';
const PUB_KEY_2 = 'CCCCCCCCCCCCCCCCCCCCCCCCCCCCCCCCCCCCCCCCCCA=';
const REALITY_PUB_KEY = 'AAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAA';
const UUID = '01234567-89ab-4cde-8123-456789abcdef';
const VLESS_SERVER = 'manual.example.net';
const VLESS_SNI = 'reality.example.net';
const VLESS_PATH = '/provider-uplink';
const VLESS_NEXT_PATH = '/revised-uplink';

const VLESS_CORPUS = `{
  // Device-owned config annotation.
  "outbounds": [
    {
      "type": "direct",
      "tag": "network-exit",
    },
    {
      "type": "vless",
      "tag": "provider-xhttp",
      "server": "origin.example.net",
      "server_port": 443,
      "uuid": "${UUID}",
      "detour": "network-exit",
      "tls": {
        "enabled": true,
        "server_name": "${VLESS_SNI}",
        "insecure": false,
        "utls": {
          // The router already chooses the fingerprint.
          "enabled": true,
        },
        "reality": {
          "enabled": true,
          "public_key": "${REALITY_PUB_KEY}",
          "short_id": "4a8f",
        },
      },
      "transport": {
        "type": "xhttp",
        "mode": "auto",
        "host": "uplink.example.net",
        // Keep the provider path annotation.
        "path": "${VLESS_PATH}",
        "no_grpc_header": false,
        "x_padding_bytes": "120-800",
        "xmux": {
          "max_concurrency": "16-32",
        },
        "download": {
          "server": "downlink.example.net",
          "server_port": 9443,
          "x_padding_bytes": "180-600",
          "path": "/provider-downlink",
        },
      },
    },
    {
      "type": "vless",
      "tag": "provider-ws",
      "server": "websocket.example.net",
      "server_port": 443,
      "uuid": "${UUID}",
      "transport": {
        "type": "ws",
        "path": "/ws",
      },
    },
    {
      "type": "unrecognized",
      "tag": "unknown-node",
    },
  ],
}
`;

function serveConfig(text: string | Record<string, unknown>) {
  const body = typeof text === 'string' ? text : JSON.stringify(text, null, 2);
  server.use(
    http.get(CONFIG_ENDPOINT.config(), () => HttpResponse.text(body)),
    http.get(CONFIG_ENDPOINT.ruleSetFiles(), () => HttpResponse.json({ files: {}, etag: '"lists"' })),
    http.get(DAEMON_ENDPOINT.status(), () => HttpResponse.json(DAEMON_STATUS_FIXTURE))
  );
}

function draftText(): string {
  return ConfigDocumentState.getState().draft ?? '';
}

function parseDraft(): unknown {
  const { value, failure } = parseJsonc(draftText());
  expect(failure).toBeNull();
  expect(ConfigSchema.safeParse(value).success).toBe(true);
  return value;
}

function renderSection(section: GenericSection) {
  return renderWithRouter(() => <SectionNodes section={section} />);
}

function encodeBase64Url(text: string): string {
  return btoa(text).replaceAll('+', '-').replaceAll('/', '_').replace(/=+$/, '');
}

async function openAddPanelElement(user: ReturnType<typeof userEvent.setup>): Promise<HTMLElement> {
  await user.click(await screen.findByRole('button', { name: 'Add node' }));
  return screen.findByRole('complementary', { name: 'New node' });
}

async function replaceInput(user: ReturnType<typeof userEvent.setup>, element: HTMLElement, value: string) {
  await user.click(element);
  await user.clear(element);
  if (value !== '') {
    await user.paste(value);
  }
}

describe('guided manual node profiles in SectionNodes', () => {
  beforeEach(async () => {
    ConfigDocumentState.getState().reset();
    await i18next.changeLanguage('en');
  });

  afterEach(async () => {
    await i18next.changeLanguage('ru');
  });

  it('preserves VLESS XHTTP settings and comments across Form and JSON, stages link padding, and keeps other editors available', async () => {
    serveConfig(VLESS_CORPUS);
    const user = userEvent.setup();
    renderSection('outbounds');

    await user.click(await screen.findByRole('button', { name: 'provider-xhttp' }));
    const panel = within(await screen.findByRole('complementary', { name: 'provider-xhttp' }));
    const connectionPort = () =>
      within(panel.getByRole('group', { name: 'Connection' })).getByRole('spinbutton', { name: 'Port' });
    const xhttpPath = () =>
      within(panel.getByRole('group', { name: 'XHTTP' })).getByRole('textbox', { name: 'XHTTP path' });

    expect(connectionPort()).toHaveValue(443);
    expect(xhttpPath()).toHaveValue(VLESS_PATH);

    await user.click(panel.getByRole('button', { name: 'Advanced settings' }));
    const downloadButton = panel.getByRole('button', { name: 'XHTTP download settings' });
    expect(downloadButton).toHaveAttribute('aria-expanded', 'true');
    await user.click(downloadButton);
    expect(panel.getByRole('textbox', { name: 'XHTTP host (Host)' })).toHaveValue('uplink.example.net');

    await replaceInput(user, connectionPort(), '8443');
    await user.tab();

    await user.click(panel.getByRole('tab', { name: 'JSON' }));
    const jsonEditor = panel.getByRole<HTMLTextAreaElement>('textbox', { name: 'Node provider-xhttp as text' });
    if (jsonEditor.hasAttribute('readonly')) {
      await user.click(panel.getByRole('button', { name: 'Show secrets' }));
    }
    expect(jsonEditor.value).toContain('"server_port": 8443');

    const currentNodeText = jsonEditor.value;
    const revisedNodeText = currentNodeText
      .replace(VLESS_PATH, VLESS_NEXT_PATH)
      .replace(/^ +"host": "uplink\.example\.net",\n/m, '');
    await user.clear(jsonEditor);
    await user.paste(revisedNodeText);
    expect(jsonEditor).not.toHaveAttribute('aria-invalid', 'true');

    await user.click(panel.getByRole('tab', { name: 'Form' }));
    expect(xhttpPath()).toHaveValue(VLESS_NEXT_PATH);
    expect(connectionPort()).toHaveValue(8443);
    const advancedToggle = panel.getByRole('button', { name: 'Advanced settings' });
    if (advancedToggle.getAttribute('aria-expanded') === 'false') {
      await user.click(advancedToggle);
    }
    const downloadToggle = panel.getByRole('button', { name: 'XHTTP download settings' });
    if (downloadToggle.getAttribute('aria-expanded') === 'true') {
      await user.click(downloadToggle);
    }
    expect(panel.getByRole('textbox', { name: 'XHTTP host (Host)' })).toHaveValue('');

    expect(draftText()).toBe(
      VLESS_CORPUS.replace('"server_port": 443', '"server_port": 8443')
        .replace(VLESS_PATH, VLESS_NEXT_PATH)
        .replace(/^ +"host": "uplink\.example\.net",\n/m, '')
    );

    await user.click(screen.getByRole('button', { name: 'provider-ws' }));
    const wsPanel = within(await screen.findByRole('complementary', { name: 'provider-ws' }));
    expect(wsPanel.getByRole('tab', { name: 'Form' })).toBeEnabled();
    expect(wsPanel.queryByRole('group', { name: 'XHTTP' })).not.toBeInTheDocument();

    await user.click(screen.getByRole('button', { name: 'unknown-node' }));
    const unknownPanel = within(await screen.findByRole('complementary', { name: 'unknown-node' }));
    expect(
      unknownPanel.getByRole<HTMLTextAreaElement>('textbox', { name: 'Node unknown-node as text' }).value
    ).toContain('"type": "unrecognized"');
    expect(unknownPanel.queryByRole('tab', { name: 'Form', selected: true })).not.toBeInTheDocument();

    const extra = encodeBase64Url(JSON.stringify({ xPaddingBytes: '180-600', noGRPCHeader: true }));
    for (const [tag, params] of [
      ['default-padding', { type: 'xhttp' }],
      ['explicit-padding', { type: 'splithttp', extra }],
    ] as const) {
      const addPanel = within(await openAddPanelElement(user));
      const link = new URL(`vless://${UUID}@${VLESS_SERVER}:443#${tag}`);
      link.search = new URLSearchParams({
        security: 'reality',
        sni: VLESS_SNI,
        pbk: REALITY_PUB_KEY,
        path: VLESS_PATH,
        ...params,
      }).toString();
      await user.click(addPanel.getByRole('textbox', { name: 'Paste a link' }));
      await user.paste(link.href);
      await user.click(addPanel.getByRole('button', { name: 'Add from link' }));
      await screen.findByRole('complementary', { name: tag });
    }

    const { value: finalDoc, failure } = parseJsonc(draftText());
    expect(failure).toBeNull();
    const outbounds =
      typeof finalDoc === 'object' && finalDoc !== null && 'outbounds' in finalDoc && Array.isArray(finalDoc.outbounds)
        ? (finalDoc.outbounds as unknown[])
        : [];
    expect(outbounds.slice(-2)).toEqual([
      {
        type: 'vless',
        tag: 'default-padding',
        server: VLESS_SERVER,
        server_port: 443,
        uuid: UUID,
        tls: {
          enabled: true,
          server_name: VLESS_SNI,
          utls: { enabled: true, fingerprint: 'chrome' },
          reality: { enabled: true, public_key: REALITY_PUB_KEY },
        },
        transport: { type: 'xhttp', path: VLESS_PATH, x_padding_bytes: '100-1000' },
      },
      {
        type: 'vless',
        tag: 'explicit-padding',
        server: VLESS_SERVER,
        server_port: 443,
        uuid: UUID,
        tls: {
          enabled: true,
          server_name: VLESS_SNI,
          utls: { enabled: true, fingerprint: 'chrome' },
          reality: { enabled: true, public_key: REALITY_PUB_KEY },
        },
        transport: { type: 'xhttp', path: VLESS_PATH, x_padding_bytes: '180-600' },
      },
    ]);
  });

  it('edits a Shadowsocks outbound across Form and JSON while preserving comments and SIP003 options', async () => {
    serveConfig(`{
  "outbounds": [
    {
      // keep shadowsocks comment
      "type": "shadowsocks",
      "tag": "ss-legacy",
      "server": "ss.example.net",
      "server_port": 8388,
      "method": "aes-256-gcm",
      "password": "secret",
      "plugin": "obfs-local",
      "plugin_opts": "obfs=http"
    }
  ]
}
`);
    const user = userEvent.setup();
    renderSection('outbounds');

    await user.click(await screen.findByRole('button', { name: 'ss-legacy' }));
    const editPanel = within(await screen.findByRole('complementary', { name: 'ss-legacy' }));
    await replaceInput(user, editPanel.getByRole('spinbutton', { name: 'Port' }), '9388');
    await user.tab();
    await user.click(editPanel.getByRole('tab', { name: 'JSON' }));
    const ssEditor = editPanel.getByRole<HTMLTextAreaElement>('textbox', { name: 'Node ss-legacy as text' });
    expect(ssEditor.value).toContain('"server_port": 9388');
    expect(ssEditor.value).toContain('"plugin": "obfs-local"');
    expect(draftText()).toContain('// keep shadowsocks comment');
  });

  it('adds and edits a Trojan TLS outbound with tls.enabled preset while preserving comments', async () => {
    serveConfig(`{
  "outbounds": [
    {
      // keep trojan comment
      "type": "trojan",
      "tag": "trojan-tls",
      "server": "trojan.example.net",
      "server_port": 443,
      "password": "secret",
      "tls": { "enabled": true, "server_name": "cdn.example.net" }
    }
  ]
}
`);
    const user = userEvent.setup();
    renderSection('outbounds');

    const panel = within(await openAddPanelElement(user));
    await user.click(panel.getByRole('button', { name: 'Trojan (TLS)' }));
    await replaceInput(user, panel.getByRole('textbox', { name: 'Name' }), 'trojan-main');
    await replaceInput(user, panel.getByRole('textbox', { name: 'Server address' }), 'trojan.example.net');
    await replaceInput(user, panel.getByRole('spinbutton', { name: 'Port' }), '443');
    await replaceInput(user, panel.getByLabelText('Password'), 'trojan-secret');
    await user.click(panel.getByRole('button', { name: 'Add to draft' }));

    await waitFor(() => {
      expect(parseDraft()).toEqual({
        outbounds: [
          {
            type: 'trojan',
            tag: 'trojan-tls',
            server: 'trojan.example.net',
            server_port: 443,
            password: 'secret',
            tls: { enabled: true, server_name: 'cdn.example.net' },
          },
          {
            type: 'trojan',
            tag: 'trojan-main',
            server: 'trojan.example.net',
            server_port: 443,
            password: 'trojan-secret',
            tls: { enabled: true },
          },
        ],
      });
    });

    await user.click(screen.getByRole('button', { name: 'trojan-tls' }));
    const editPanel = within(await screen.findByRole('complementary', { name: 'trojan-tls' }));
    await replaceInput(user, editPanel.getByRole('textbox', { name: 'Server name' }), 'edge.example.net');
    await user.tab();
    await user.click(editPanel.getByRole('tab', { name: 'JSON' }));
    expect(editPanel.getByRole<HTMLTextAreaElement>('textbox', { name: 'Node trojan-tls as text' }).value).toContain(
      '"server_name": "edge.example.net"'
    );
    expect(draftText()).toContain('// keep trojan comment');
  });

  it('adds and edits a Hysteria2 outbound while rejecting simultaneous port and port ranges and preserving bandwidth', async () => {
    serveConfig(`{
  "outbounds": [
    {
      // keep hy2 comment
      "type": "hysteria2",
      "tag": "hy2-edit",
      "server": "hy2.example.net",
      "server_port": 443,
      "password": "secret",
      "up_mbps": 50,
      "down_mbps": 200,
      "tls": { "enabled": true }
    }
  ]
}
`);
    const user = userEvent.setup();
    renderSection('outbounds');

    const panel = within(await openAddPanelElement(user));
    await user.click(panel.getByRole('button', { name: 'Hysteria2' }));
    await replaceInput(user, panel.getByRole('textbox', { name: 'Name' }), 'hy2-main');
    await replaceInput(user, panel.getByRole('textbox', { name: 'Server address' }), 'hy2.example.net');
    const port = panel.getByRole('spinbutton', { name: 'Port' });
    await replaceInput(user, port, '443');
    const portRanges = panel.getByRole('textbox', { name: 'Port ranges' });
    await user.type(portRanges, '20000:50000{Enter}');
    await replaceInput(user, panel.getByLabelText('Password'), 'user:pass');

    await user.click(panel.getByRole('button', { name: 'Add to draft' }));
    expect(await panel.findByText(/either a single port or port-hopping ranges, not both/i)).toBeVisible();
    expect(ConfigDocumentState.getState().draft).toBeNull();

    await user.clear(port);
    await user.click(panel.getByRole('button', { name: 'Add to draft' }));

    await waitFor(() => {
      expect(parseDraft()).toEqual({
        outbounds: [
          {
            type: 'hysteria2',
            tag: 'hy2-edit',
            server: 'hy2.example.net',
            server_port: 443,
            password: 'secret',
            up_mbps: 50,
            down_mbps: 200,
            tls: { enabled: true },
          },
          {
            type: 'hysteria2',
            tag: 'hy2-main',
            server: 'hy2.example.net',
            server_ports: '20000:50000',
            password: 'user:pass',
            tls: { enabled: true },
          },
        ],
      });
    });

    await user.click(screen.getByRole('button', { name: 'hy2-edit' }));
    const editPanel = within(await screen.findByRole('complementary', { name: 'hy2-edit' }));
    await replaceInput(user, editPanel.getByRole('spinbutton', { name: 'Port' }), '8443');
    await user.tab();
    await user.click(editPanel.getByRole('tab', { name: 'JSON' }));
    const editor = editPanel.getByRole<HTMLTextAreaElement>('textbox', { name: 'Node hy2-edit as text' });
    expect(editor.value).toContain('"server_port": 8443');
    expect(editor.value).toContain('"up_mbps": 50');
    expect(draftText()).toContain('// keep hy2 comment');
  });

  it('adds a minimal direct outbound with no extra dial keys and renames an existing one preserving dial fields and comments', async () => {
    serveConfig(`{
  "outbounds": [
    {
      // keep direct comment
      "type": "direct",
      "tag": "direct",
      "bind_interface": "wan"
    }
  ]
}
`);
    const user = userEvent.setup();
    renderSection('outbounds');

    const panel = within(await openAddPanelElement(user));
    await user.click(panel.getByRole('button', { name: 'Direct' }));
    await replaceInput(user, panel.getByRole('textbox', { name: 'Name' }), 'direct-wan');
    await user.click(panel.getByRole('button', { name: 'Add to draft' }));

    await waitFor(() => {
      expect(parseDraft()).toEqual({
        outbounds: [
          { type: 'direct', tag: 'direct', bind_interface: 'wan' },
          { type: 'direct', tag: 'direct-wan' },
        ],
      });
    });

    await user.click(screen.getByRole('button', { name: 'direct' }));
    const editPanel = within(await screen.findByRole('complementary', { name: 'direct' }));
    await replaceInput(user, editPanel.getByRole('textbox', { name: 'Name' }), 'direct-main');
    await user.tab();

    const renamedPanel = within(await screen.findByRole('complementary', { name: 'direct-main' }));
    await user.click(renamedPanel.getByRole('tab', { name: 'JSON' }));
    expect(
      renamedPanel.getByRole<HTMLTextAreaElement>('textbox', { name: 'Node direct-main as text' }).value
    ).toContain('"bind_interface": "wan"');
    expect(draftText()).toContain('// keep direct comment');
    expect(draftText()).toContain('"tag": "direct-main"');
  });

  it('adds a single-peer WireGuard endpoint and edits peers[0] on a multi-peer endpoint without losing peers[1] or comments', async () => {
    serveConfig(`{
  "endpoints": [
    {
      // keep wireguard comment
      "type": "wireguard",
      "tag": "wg-multi",
      "address": "10.0.0.2/32",
      "private_key": "${PRIV_KEY}",
      "peers": [
        {
          // peer zero comment
          "address": "198.51.100.20",
          "port": 51820,
          "public_key": "${PUB_KEY}",
          "allowed_ips": ["0.0.0.0/0"]
        },
        {
          // peer one comment
          "address": "198.51.100.21",
          "port": 51821,
          "public_key": "${PUB_KEY_2}",
          "allowed_ips": ["10.1.0.0/16"]
        }
      ]
    }
  ]
}
`);
    const user = userEvent.setup();
    renderSection('endpoints');

    const panel = within(await openAddPanelElement(user));
    await user.click(panel.getByRole('button', { name: 'WireGuard' }));
    await replaceInput(user, panel.getByRole('textbox', { name: 'Name' }), 'wg-home');
    await user.type(panel.getByRole('textbox', { name: 'Interface addresses' }), '10.0.0.2/32{Enter}');
    await user.click(panel.getByLabelText('Private key'));
    await user.paste(PRIV_KEY);
    await replaceInput(user, panel.getByRole('textbox', { name: 'Peer address' }), '198.51.100.20');
    await replaceInput(user, panel.getByRole('spinbutton', { name: 'Peer port' }), '51820');
    await user.click(panel.getByRole('textbox', { name: 'Public key' }));
    await user.paste(PUB_KEY);
    await user.type(panel.getByRole('textbox', { name: 'Allowed IPs' }), '0.0.0.0/0{Enter}');
    await user.click(panel.getByRole('button', { name: 'Add to draft' }));

    await waitFor(() => {
      expect(parseDraft()).toEqual({
        endpoints: [
          {
            type: 'wireguard',
            tag: 'wg-multi',
            address: '10.0.0.2/32',
            private_key: PRIV_KEY,
            peers: [
              {
                address: '198.51.100.20',
                port: 51820,
                public_key: PUB_KEY,
                allowed_ips: ['0.0.0.0/0'],
              },
              {
                address: '198.51.100.21',
                port: 51821,
                public_key: PUB_KEY_2,
                allowed_ips: ['10.1.0.0/16'],
              },
            ],
          },
          {
            type: 'wireguard',
            tag: 'wg-home',
            address: '10.0.0.2/32',
            private_key: PRIV_KEY,
            peers: [
              {
                address: '198.51.100.20',
                port: 51820,
                public_key: PUB_KEY,
                allowed_ips: '0.0.0.0/0',
              },
            ],
          },
        ],
      });
    });

    await user.click(screen.getByRole('button', { name: 'wg-multi' }));
    const editPanel = within(await screen.findByRole('complementary', { name: 'wg-multi' }));
    expect(editPanel.getByText(/1 additional peer/i)).toBeVisible();
    await replaceInput(user, editPanel.getByRole('spinbutton', { name: 'Peer port' }), '51825');
    await user.tab();
    await user.click(editPanel.getByRole('tab', { name: 'JSON' }));
    const editor = editPanel.getByRole<HTMLTextAreaElement>('textbox', { name: 'Node wg-multi as text' });
    expect(editor.value).toContain('"port": 51825');
    expect(editor.value).toContain('"address": "198.51.100.21"');
    expect(draftText()).toContain('// peer zero comment');
    expect(draftText()).toContain('// peer one comment');
  });

  it('adds a mixed inbound defaulting to 127.0.0.1 with lowercase user accounts and edits preserving legacy capitalized keys and comments', async () => {
    serveConfig(`{
  "inbounds": [
    {
      // keep mixed comment
      "type": "mixed",
      "tag": "mixed-in",
      "listen": "127.0.0.1",
      "listen_port": 1080,
      "sniff": true,
      "users": [
        { "Username": "legacy", "Password": "old" }
      ]
    }
  ]
}
`);
    const user = userEvent.setup();
    renderSection('inbounds');

    const panel = within(await openAddPanelElement(user));
    await user.click(panel.getByRole('button', { name: 'Mixed HTTP / SOCKS' }));
    const listen = panel.getByRole('textbox', { name: 'Listen address' });
    expect(listen).toHaveValue('127.0.0.1');
    await replaceInput(user, panel.getByRole('textbox', { name: 'Name' }), 'mixed-lan');
    await replaceInput(user, listen, '0.0.0.0');
    expect(panel.getByText(/exposes this proxy to other devices/i)).toBeVisible();
    await replaceInput(user, panel.getByRole('spinbutton', { name: 'Listen port' }), '1080');
    await user.click(panel.getByRole('button', { name: 'Add account' }));
    await replaceInput(user, panel.getByRole('textbox', { name: 'Username' }), 'alice');
    await replaceInput(user, panel.getByLabelText('Password'), 'secret');
    await user.click(panel.getByRole('button', { name: 'Add to draft' }));

    await waitFor(() => {
      expect(parseDraft()).toEqual({
        inbounds: [
          {
            type: 'mixed',
            tag: 'mixed-in',
            listen: '127.0.0.1',
            listen_port: 1080,
            sniff: true,
            users: [{ Username: 'legacy', Password: 'old' }],
          },
          {
            type: 'mixed',
            tag: 'mixed-lan',
            listen: '0.0.0.0',
            listen_port: 1080,
            users: [{ username: 'alice', password: 'secret' }],
          },
        ],
      });
    });

    await user.click(screen.getByRole('button', { name: 'mixed-in' }));
    const editPanel = within(await screen.findByRole('complementary', { name: 'mixed-in' }));
    expect(editPanel.getByRole('textbox', { name: 'Username' })).toHaveValue('legacy');
    await replaceInput(user, editPanel.getByRole('spinbutton', { name: 'Listen port' }), '1081');
    await user.tab();
    await user.click(editPanel.getByRole('tab', { name: 'JSON' }));
    const editor = editPanel.getByRole<HTMLTextAreaElement>('textbox', { name: 'Node mixed-in as text' });
    expect(editor.value).toContain('"listen_port": 1081');
    expect(editor.value).toContain('"Username": "legacy"');
    expect(draftText()).toContain('// keep mixed comment');
  });
});
