import { worker } from '@test/browserWorker';
import { renderWithRouter } from '@test/renderWithRouter';
import { screen, waitFor, within } from '@testing-library/react';
import i18next from 'i18next';
import { http, HttpResponse } from 'msw';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { page, userEvent } from 'vitest/browser';

import { CONFIG_ENDPOINT, ConfigDocumentState } from '@entities/Config';
import { DAEMON_ENDPOINT } from '@entities/Daemon';
import { DAEMON_STATUS_FIXTURE } from '@entities/Daemon/__tests__/Daemon.fixture';
import { ConfigSchema } from '@shared/api/generated';
import { parseJsonc } from '@shared/lib/jsonc';

import { SectionNodes } from '../ui/SectionNodes';

const KEY_16 = 'AAAAAAAAAAAAAAAAAAAAAA==';
const REALITY_PUB_KEY = 'AAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAA';
const UUID = '01234567-89ab-4cde-8123-456789abcdef';
const VLESS_SERVER = 'manual.example.net';
const VLESS_SNI = 'reality.example.net';
const VLESS_PATH = '/provider-uplink';

function serveOutbounds(outbounds: readonly unknown[] = []) {
  worker.use(
    http.get(CONFIG_ENDPOINT.config(), () => HttpResponse.text(JSON.stringify({ outbounds }, null, 2))),
    http.get(CONFIG_ENDPOINT.ruleSetFiles(), () => HttpResponse.json({ files: {}, etag: '"lists"' })),
    http.get(DAEMON_ENDPOINT.status(), () => HttpResponse.json(DAEMON_STATUS_FIXTURE))
  );
}

function parseDraft(): unknown {
  const { value, failure } = parseJsonc(ConfigDocumentState.getState().draft ?? '');
  expect(failure).toBeNull();
  expect(ConfigSchema.safeParse(value).success).toBe(true);
  return value;
}

async function openAddPanelElement(): Promise<HTMLElement> {
  await userEvent.click(await screen.findByRole('button', { name: 'Add node' }));
  return screen.findByRole('complementary', { name: 'New node' });
}

async function pickOption(trigger: HTMLElement, optionName: string) {
  await userEvent.click(trigger);
  await userEvent.click(await screen.findByRole('option', { name: optionName }));
}

describe('guided manual node profiles with Base UI dropdowns', () => {
  beforeEach(async () => {
    ConfigDocumentState.getState().reset();
    await page.viewport(1440, 900);
    await i18next.changeLanguage('en');
  });

  afterEach(async () => {
    await i18next.changeLanguage('ru');
  });

  it('reveals and focuses an incompatible VLESS XHTTP mode before staging, then stages once corrected', async () => {
    serveOutbounds();
    renderWithRouter(() => <SectionNodes section='outbounds' />);

    const panel = within(await openAddPanelElement());
    await userEvent.click(panel.getByRole('button', { name: 'VLESS · REALITY · XHTTP' }));

    const connection = within(panel.getByRole('group', { name: 'Connection' }));
    const xhttp = within(panel.getByRole('group', { name: 'XHTTP' }));
    await userEvent.fill(panel.getByRole('textbox', { name: /^(Node )?Name$/i }), 'manual-xhttp');
    await userEvent.fill(panel.getByRole('textbox', { name: 'Server address' }), VLESS_SERVER);
    await userEvent.fill(connection.getByRole('spinbutton', { name: 'Port' }), '443');
    await userEvent.fill(panel.getByLabelText('User UUID'), UUID);
    await userEvent.fill(panel.getByRole('textbox', { name: /^Server name( \(SNI\))?$/ }), VLESS_SNI);
    await userEvent.fill(panel.getByLabelText('Public key'), REALITY_PUB_KEY);
    await userEvent.fill(xhttp.getByRole('textbox', { name: 'XHTTP path' }), VLESS_PATH);

    const advanced = () => panel.getByRole('button', { name: 'Advanced settings' });
    const mode = () => panel.getByRole('combobox', { name: 'XHTTP mode' });
    await userEvent.click(advanced());
    await pickOption(mode(), 'stream-one');

    const downloadGroup = within(panel.getByRole('group', { name: 'XHTTP download settings' }));
    await userEvent.click(downloadGroup.getByRole('button', { name: 'XHTTP download settings' }));
    await userEvent.fill(downloadGroup.getByRole('textbox', { name: 'Server address' }), 'download.example.net');
    await userEvent.fill(downloadGroup.getByRole('spinbutton', { name: 'Port' }), '9443');
    await userEvent.click(advanced());

    const stage = panel.getByRole('button', { name: 'Add to draft' });
    await userEvent.click(stage);

    await waitFor(() => {
      expect(mode()).toHaveFocus();
    });
    expect(mode()).toHaveAttribute('aria-invalid', 'true');
    expect(panel.getByText(/stream-one cannot use separate download settings/i)).toBeVisible();
    expect(ConfigDocumentState.getState().draft).toBeNull();

    await pickOption(mode(), 'stream-up');
    await userEvent.click(stage);

    await waitFor(() => {
      expect(ConfigDocumentState.getState().draft).not.toBeNull();
    });
    expect(parseDraft()).toMatchObject({
      outbounds: [
        {
          type: 'vless',
          tag: 'manual-xhttp',
          transport: {
            type: 'xhttp',
            mode: 'stream-up',
            path: VLESS_PATH,
            x_padding_bytes: '100-1000',
            download: { server: 'download.example.net', server_port: 9443, x_padding_bytes: '100-1000' },
          },
        },
      ],
    });
  });

  it('adds a Shadowsocks outbound and validates 2022 base64 key format via the Method dropdown before staging', async () => {
    serveOutbounds();
    renderWithRouter(() => <SectionNodes section='outbounds' />);

    const panel = within(await openAddPanelElement());
    await userEvent.click(panel.getByRole('button', { name: 'Shadowsocks' }));
    await userEvent.fill(panel.getByRole('textbox', { name: 'Name' }), 'ss-2022');
    await userEvent.fill(panel.getByRole('textbox', { name: 'Server address' }), 'ss.example.net');
    await userEvent.fill(panel.getByRole('spinbutton', { name: 'Port' }), '8388');
    await pickOption(panel.getByRole('combobox', { name: 'Method' }), '2022-blake3-aes-128-gcm');

    const password = panel.getByLabelText('Password');
    await userEvent.fill(password, 'not-a-base64-key');
    await userEvent.click(panel.getByRole('button', { name: 'Add to draft' }));

    expect(password).toHaveAttribute('aria-invalid', 'true');
    expect(panel.getByText(/16-byte base64 pre-shared key/i)).toBeVisible();
    expect(ConfigDocumentState.getState().draft).toBeNull();

    await userEvent.fill(password, KEY_16);
    await userEvent.click(panel.getByRole('button', { name: 'Add to draft' }));

    await waitFor(() => {
      expect(parseDraft()).toEqual({
        outbounds: [
          {
            type: 'shadowsocks',
            tag: 'ss-2022',
            server: 'ss.example.net',
            server_port: 8388,
            method: '2022-blake3-aes-128-gcm',
            password: KEY_16,
          },
        ],
      });
    });
  });
});
