import { renderWithRouter } from '@test/renderWithRouter';
import { server } from '@test/server';
import { act, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { http, HttpResponse } from 'msw';
import { beforeEach, describe, expect, it } from 'vitest';

import { ConfigDocumentState } from '@entities/Config';
import { CONFIG_ENDPOINT } from '@entities/Config';
import { DAEMON_ENDPOINT } from '@entities/Daemon';
import { DAEMON_STATUS_FIXTURE } from '@entities/Daemon/__tests__/Daemon.fixture';

import { RawConfigPage } from '../ui/RawConfigPage';

const VALID_CONFIG = JSON.stringify({ route: { rules: [{ outbound: 'direct' }] } }, null, 2);

/** The schema will not accept this: `rules` must be a list. */
const UNPARSED_CONFIG = JSON.stringify({ route: { rules: 'всё направо' } }, null, 2);

function serveConfig(text: string) {
  server.use(
    http.get(CONFIG_ENDPOINT.config(), () => HttpResponse.text(text)),
    http.get(CONFIG_ENDPOINT.ruleSetFiles(), () => HttpResponse.json({ files: {}, etag: '"lists"' })),
    // The apply bar lives in the shell and polls the daemon on every screen.
    http.get(DAEMON_ENDPOINT.status(), () => HttpResponse.json(DAEMON_STATUS_FIXTURE))
  );
}

describe('config as text', () => {
  beforeEach(() => {
    ConfigDocumentState.getState().reset();
  });

  it('shows the file from the device as is', async () => {
    serveConfig(VALID_CONFIG);

    renderWithRouter(RawConfigPage);

    const editor = await screen.findByRole('textbox', { name: 'Конфиг текстом' });

    expect(editor).toHaveValue(VALID_CONFIG);
  });

  it('opens when the schema did not accept the config: forms are impossible, text is possible', async () => {
    serveConfig(UNPARSED_CONFIG);

    renderWithRouter(RawConfigPage);

    expect(await screen.findByText('Панель не разобрала этот конфиг')).toBeInTheDocument();
    expect(screen.getByRole('textbox', { name: 'Конфиг текстом' })).toHaveValue(UNPARSED_CONFIG);
  });

  it('a parse error does not erase the typed text', async () => {
    serveConfig(VALID_CONFIG);

    const user = userEvent.setup();

    renderWithRouter(RawConfigPage);

    const editor = await screen.findByRole('textbox', { name: 'Конфиг текстом' });

    await user.clear(editor);
    await user.type(editor, '{{ "route": ');

    expect(await screen.findByRole('alert')).toBeInTheDocument();
    expect(editor).toHaveValue('{ "route": ');
  });

  it('an edit goes to the draft, and the file on the device is not touched', async () => {
    serveConfig(VALID_CONFIG);

    const user = userEvent.setup();

    renderWithRouter(RawConfigPage);

    const editor = await screen.findByRole('textbox', { name: 'Конфиг текстом' });

    await user.type(editor, ' ');

    await waitFor(() => {
      expect(ConfigDocumentState.getState().draft).not.toBeNull();
    });
    expect(ConfigDocumentState.getState().applied).toBe(VALID_CONFIG);
  });

  it('the screen has no rollback button of its own: the apply bar owns the document', async () => {
    serveConfig(VALID_CONFIG);

    renderWithRouter(RawConfigPage);

    await screen.findByRole('textbox', { name: 'Конфиг текстом' });

    expect(screen.queryByRole('button', { name: 'Вернуть версию с устройства' })).not.toBeInTheDocument();
  });

  it('a cancelled draft returns the text to the field, not only to the store', async () => {
    serveConfig(VALID_CONFIG);

    const user = userEvent.setup();

    renderWithRouter(RawConfigPage);

    const editor = await screen.findByRole('textbox', { name: 'Конфиг текстом' });

    await user.type(editor, 'ЛИШНЕЕ');

    await waitFor(() => {
      expect(ConfigDocumentState.getState().draft).not.toBeNull();
    });

    // The cancel is done by the apply bar; the screen must pick it up with the input field.
    act(() => {
      ConfigDocumentState.getState().discard();
    });

    // The editor is recreated together with the document, so the field is looked up again.
    await waitFor(async () => {
      expect(await screen.findByRole('textbox', { name: 'Конфиг текстом' })).toHaveValue(VALID_CONFIG);
    });
  });

  it('stages a DNS alignment repair into the open JSON editor without losing draft ownership', async () => {
    const mismatchConfig = JSON.stringify(
      {
        inbounds: [{ type: 'mixed', tag: 'mixed-in' }],
        outbounds: [
          { type: 'direct', tag: 'direct' },
          { type: 'vless', tag: 'proxy', server: '198.51.100.1', server_port: 443, uuid: 'REDACTED' },
        ],
        dns: {
          servers: [
            { type: 'https', tag: 'dns-direct', server: '1.1.1.1' },
            { type: 'https', tag: 'dns-remote', server: '8.8.8.8', detour: 'proxy' },
          ],
          rules: [{ domain_suffix: ['ok.example'], action: 'route', server: 'dns-remote' }],
          final: 'dns-direct',
        },
        route: {
          rules: [{ domain_suffix: ['ok.example', 'leaked.example'], outbound: 'proxy' }],
          final: 'direct',
        },
      },
      null,
      2
    );

    serveConfig(mismatchConfig);
    const user = userEvent.setup();

    renderWithRouter(RawConfigPage);

    const inspectButton = await screen.findByRole('button', { name: /Показать и исправить/i });
    await user.click(inspectButton);

    await user.click(await screen.findByRole('button', { name: /Исправить DNS в черновике/i }));

    await waitFor(() => {
      expect(ConfigDocumentState.getState().draft ?? '').toContain('"leaked.example"');
    });

    const draft = ConfigDocumentState.getState().draft ?? '';
    const editor = screen.getByRole('textbox', { name: 'Конфиг текстом' });
    expect(draft).toContain('"uuid": "REDACTED"');
    expect(editor).toHaveAttribute('readonly');
    expect(editor).toHaveValue(draft.replace('"uuid": "REDACTED"', '"uuid": "••••••"'));
  });

  it('opens a restored broken-JSONC draft masked fail-closed and reveals the unparsed source on demand', async () => {
    const brokenDraft = '{\n  "outbounds": [\n    {\n      "type": "vless",\n      "uuid": "unclosed-secret\n';
    serveConfig(VALID_CONFIG);
    ConfigDocumentState.getState().load(VALID_CONFIG);
    ConfigDocumentState.getState().replace(brokenDraft);

    const user = userEvent.setup();
    renderWithRouter(RawConfigPage);

    const editor = await screen.findByRole('textbox', { name: 'Конфиг текстом' });
    expect(editor).toHaveAttribute('readonly');
    expect(editor).toHaveValue('{\n  "outbounds": [\n    {\n      "type": "••••••",\n      "uuid": "••••••\n');

    await user.click(screen.getByRole('button', { name: 'Показать секреты' }));
    expect(editor).not.toHaveAttribute('readonly');
    expect(editor).toHaveValue(brokenDraft);
  });

  it('commits clean-dirty transitions immediately, defers intermediate keystrokes, and flushes on blur, pagehide or unmount', async () => {
    serveConfig(VALID_CONFIG);

    const user = userEvent.setup();
    const { unmount } = renderWithRouter(RawConfigPage);

    const editor = await screen.findByRole('textbox', { name: 'Конфиг текстом' });

    await user.type(editor, ' ');
    expect(ConfigDocumentState.getState().draft).toBe(`${VALID_CONFIG} `);

    await user.type(editor, ' ');
    expect(ConfigDocumentState.getState().draft).toBe(`${VALID_CONFIG} `);

    await user.click(screen.getByRole('textbox', { name: 'Поиск по тексту конфига' }));
    expect(ConfigDocumentState.getState().draft).toBe(`${VALID_CONFIG}  `);

    await user.type(editor, ' ');
    expect(ConfigDocumentState.getState().draft).toBe(`${VALID_CONFIG}  `);

    window.dispatchEvent(new Event('pagehide'));
    expect(ConfigDocumentState.getState().draft).toBe(`${VALID_CONFIG}   `);

    await user.type(editor, '{Backspace}{Backspace}{Backspace}');
    expect(ConfigDocumentState.getState().draft).toBeNull();

    await user.type(editor, ' ');
    expect(ConfigDocumentState.getState().draft).toBe(`${VALID_CONFIG} `);

    await user.type(editor, ' ');
    expect(ConfigDocumentState.getState().draft).toBe(`${VALID_CONFIG} `);

    unmount();
    expect(ConfigDocumentState.getState().draft).toBe(`${VALID_CONFIG}  `);
  });
});
