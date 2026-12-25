import { worker } from '@test/browserWorker';
import { renderWithRouter } from '@test/renderWithRouter';
import { screen, waitFor, within } from '@testing-library/react';
import i18next from 'i18next';
import { http, HttpResponse } from 'msw';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { commands, page, userEvent } from 'vitest/browser';

import { CONFIG_ENDPOINT, ConfigDocumentState } from '@entities/Config';
import { DAEMON_ENDPOINT } from '@entities/Daemon';
import { DAEMON_STATUS_FIXTURE } from '@entities/Daemon/__tests__/Daemon.fixture';

import { SectionNodes } from '../ui/SectionNodes';

const NODE = 'node-a-vless-reality';
const INITIAL_SERVER = 'origin.example.invalid';
const VLESS_DOC = JSON.stringify(
  {
    outbounds: [
      {
        type: 'vless',
        tag: NODE,
        server: INITIAL_SERVER,
        server_port: 443,
        uuid: '00000000-0000-0000-0000-000000000001',
      },
    ],
  },
  null,
  2
);

function serveDoc(text: string, onApply?: () => void) {
  worker.use(
    http.get(CONFIG_ENDPOINT.config(), () => HttpResponse.text(text)),
    http.get(CONFIG_ENDPOINT.ruleSetFiles(), () => HttpResponse.json({ files: {}, etag: '"lists"' })),
    http.get(DAEMON_ENDPOINT.status(), () => HttpResponse.json(DAEMON_STATUS_FIXTURE)),
    http.post('/api/apply', () => {
      onApply?.();
      return new HttpResponse(null, { status: 500 });
    })
  );
}

async function revealSecretsIfNeeded(container: HTMLElement, editor: HTMLTextAreaElement) {
  if (editor.hasAttribute('readonly')) {
    await userEvent.click(within(container).getByRole('button', { name: 'Show secrets' }));
  }
}

describe('node panel Form and JSON tab conflicts, focus retention and ViewTransitions', () => {
  beforeEach(async () => {
    ConfigDocumentState.getState().reset();
    await i18next.changeLanguage('en');
  });

  afterEach(async () => {
    await commands.emulateMedia({ reducedMotion: 'no-preference' });
    await i18next.changeLanguage('ru');
    vi.restoreAllMocks();
  });

  it('repairing stale node JSON preserves the intervening form edit', async () => {
    await page.viewport(375, 812);
    serveDoc(VLESS_DOC);
    renderWithRouter(() => <SectionNodes section='outbounds' />);

    await userEvent.click(await screen.findByRole('button', { name: NODE }));
    const sheetElement = await screen.findByRole('dialog', { name: NODE });
    const sheet = within(sheetElement);
    const jsonTab = () => sheet.getByRole('tab', { name: 'JSON' });
    const formTab = () => sheet.getByRole('tab', { name: 'Form' });
    const findJsonInput = async () =>
      sheet.findByRole<HTMLTextAreaElement>('textbox', { name: `Node ${NODE} as text` });
    const findServerInput = async () => sheet.findByRole('textbox', { name: 'Server address' });

    const formServer = 'changed-in-form.example';
    const jsonServer = 'changed-in-json.example';
    const latestServer = 'latest-form-edit.example';

    await userEvent.click(jsonTab());
    const firstJson = await findJsonInput();
    await revealSecretsIfNeeded(sheetElement, firstJson);
    const originalJson = firstJson.value;
    const jsonCandidate = originalJson.replace(INITIAL_SERVER, jsonServer);

    await userEvent.fill(firstJson, jsonCandidate.slice(0, -1));
    expect(firstJson).toHaveAttribute('aria-invalid', 'true');

    await userEvent.click(formTab());
    const firstServer = await findServerInput();
    await userEvent.fill(firstServer, formServer);
    await userEvent.tab();
    expect(firstServer).toHaveValue(formServer);

    await userEvent.click(jsonTab());
    const secondJson = await findJsonInput();
    await revealSecretsIfNeeded(sheetElement, secondJson);
    expect(secondJson).toHaveValue(jsonCandidate.slice(0, -1));
    await userEvent.fill(secondJson, jsonCandidate);

    const conflict = await sheet.findByRole('alert');
    expect(within(conflict).getByText('The draft entry changed')).toBeVisible();

    await userEvent.click(formTab());
    const secondServer = await findServerInput();
    expect(secondServer).toHaveValue(formServer);
    await userEvent.fill(secondServer, latestServer);
    await userEvent.tab();

    await userEvent.click(jsonTab());
    const thirdJson = await findJsonInput();
    await revealSecretsIfNeeded(sheetElement, thirdJson);
    expect(thirdJson).toHaveValue(jsonCandidate);
    expect(document.documentElement.scrollWidth).toBeLessThanOrEqual(375);

    const keepButton = within(sheet.getByRole('alert')).getByRole('button', { name: 'Keep draft' });
    thirdJson.focus();
    await userEvent.keyboard('{Escape}{Tab}');
    expect(keepButton).toHaveFocus();
    await userEvent.keyboard('{Enter}');

    await waitFor(() => {
      expect(sheet.queryByRole('alert')).not.toBeInTheDocument();
    });
    const finalJson = await findJsonInput();
    expect(finalJson).toHaveFocus();
    await revealSecretsIfNeeded(sheetElement, finalJson);
    expect(finalJson).toHaveValue(originalJson.replace(INITIAL_SERVER, latestServer));
  });

  it('replacing with JSON keeps focus when the new service type has no form', async () => {
    await page.viewport(1440, 900);
    const api = { type: 'api', tag: 'example-api', listen: '127.0.0.1', listen_port: 9091 };
    const rawOnly = { type: 'resolved', tag: api.tag };
    serveDoc(JSON.stringify({ services: [api] }, null, 2));

    renderWithRouter(() => <SectionNodes section='services' />);
    await userEvent.click(await screen.findByRole('button', { name: api.tag }));

    const panelElement = await screen.findByRole('complementary', { name: api.tag });
    const panel = within(panelElement);
    const jsonTab = () => panel.getByRole('tab', { name: 'JSON' });
    const formTab = () => panel.getByRole('tab', { name: 'Form' });
    const findJsonInput = async () =>
      panel.findByRole<HTMLTextAreaElement>('textbox', { name: `Node ${api.tag} as text` });

    await userEvent.click(jsonTab());
    const candidate = JSON.stringify(rawOnly, null, 2);
    const firstJson = await findJsonInput();
    await userEvent.fill(firstJson, candidate.slice(0, -1));

    await userEvent.click(formTab());
    await userEvent.fill(await panel.findByRole('spinbutton', { name: 'Listen port' }), '9092');
    await userEvent.tab();

    await userEvent.click(jsonTab());
    const secondJson = await findJsonInput();
    await revealSecretsIfNeeded(panelElement, secondJson);
    await userEvent.fill(secondJson, candidate);
    await userEvent.click(await panel.findByRole('button', { name: 'Replace with JSON' }));

    await waitFor(() => {
      expect(panel.queryByRole('tab', { name: 'Form' })).not.toBeInTheDocument();
    });
    const finalJson = await findJsonInput();
    expect(finalJson).toHaveValue(candidate);
    expect(finalJson).toHaveFocus();
  });

  it('syncs Form and JSON tabs over the draft with ViewTransitions under normal motion without premature Apply', async () => {
    await page.viewport(1440, 900);
    await commands.emulateMedia({ reducedMotion: 'no-preference' });
    const applyCalls = vi.fn<() => void>();
    serveDoc(VLESS_DOC, applyCalls);

    const vtSupported = 'startViewTransition' in document;
    const vtSpy = vtSupported ? vi.spyOn(document, 'startViewTransition') : null;

    renderWithRouter(() => <SectionNodes section='outbounds' />);
    await userEvent.click(await screen.findByRole('button', { name: NODE }));

    const panelElement = await screen.findByRole('complementary', { name: NODE });
    const panel = within(panelElement);
    const formTab = () => panel.getByRole('tab', { name: 'Form' });
    const jsonTab = () => panel.getByRole('tab', { name: 'JSON' });
    const findJsonInput = async () =>
      panel.findByRole<HTMLTextAreaElement>('textbox', { name: `Node ${NODE} as text` });

    formTab().focus();
    await userEvent.keyboard('{ArrowRight}{Enter}');
    await waitFor(() => {
      expect(jsonTab()).toHaveAttribute('aria-selected', 'true');
    });
    const jsonEditor = await findJsonInput();
    await revealSecretsIfNeeded(panelElement, jsonEditor);

    await userEvent.fill(jsonEditor, '{ "type": "vless", ');
    expect(jsonEditor).toHaveAttribute('aria-invalid', 'true');
    expect(jsonEditor).toHaveAccessibleDescription(/Not written to the draft/);
    expect(ConfigDocumentState.getState().draft).toBeNull();

    jsonTab().focus();
    await userEvent.keyboard('{ArrowLeft}{Enter}');
    await waitFor(() => {
      expect(formTab()).toHaveAttribute('aria-selected', 'true');
    });
    expect(await panel.findByRole('textbox', { name: 'Server address' })).toBeVisible();

    formTab().focus();
    await userEvent.keyboard('{ArrowRight}{Enter}');
    const retainedJson = await findJsonInput();
    await revealSecretsIfNeeded(panelElement, retainedJson);
    expect(retainedJson).toHaveValue('{ "type": "vless", ');
    expect(retainedJson).toHaveAttribute('aria-invalid', 'true');
    expect(retainedJson).toHaveAccessibleDescription(/Not written to the draft/);

    await userEvent.fill(
      retainedJson,
      JSON.stringify(
        {
          type: 'vless',
          tag: NODE,
          server: 'synced-json.example',
          server_port: 443,
          uuid: '00000000-0000-0000-0000-000000000001',
        },
        null,
        2
      )
    );
    expect(retainedJson).not.toHaveAttribute('aria-invalid', 'true');
    expect(panel.getByText('synced-json.example:443')).toBeVisible();

    await userEvent.click(formTab());
    const serverField = await panel.findByRole('textbox', { name: 'Server address' });
    expect(serverField).toHaveValue('synced-json.example');
    await userEvent.fill(serverField, 'synced-form.example');
    await userEvent.tab();

    await userEvent.click(jsonTab());
    const updatedJson = await findJsonInput();
    await revealSecretsIfNeeded(panelElement, updatedJson);
    expect(updatedJson.value).toContain('synced-form.example');
    expect(document.documentElement.scrollWidth).toBeLessThanOrEqual(1440);
    expect(vtSpy === null || vtSpy.mock.calls.length >= 2).toBe(true);
    expect(applyCalls).not.toHaveBeenCalled();
  });

  it('per-entry outbound JSON opens masked and re-masks after switching to Form', async () => {
    await page.viewport(1280, 800);
    serveDoc(VLESS_DOC);
    renderWithRouter(() => <SectionNodes section='outbounds' />);

    await userEvent.click(await screen.findByRole('button', { name: NODE }));
    const panelElement = await screen.findByRole('complementary', { name: NODE });
    const panel = within(panelElement);

    const formTab = () => panel.getByRole('tab', { name: 'Form' });
    const jsonTab = () => panel.getByRole('tab', { name: 'JSON' });
    await userEvent.click(jsonTab());

    const entryTextarea = await panel.findByRole<HTMLTextAreaElement>('textbox', { name: `Node ${NODE} as text` });
    expect(entryTextarea).toHaveAttribute('readonly');
    expect(entryTextarea.value).toContain('••••••');

    await userEvent.click(panel.getByRole('button', { name: 'Show secrets' }));
    expect(entryTextarea).not.toHaveAttribute('readonly');

    await userEvent.click(formTab());
    await waitFor(() => {
      expect(formTab()).toHaveAttribute('aria-selected', 'true');
    });

    await userEvent.click(jsonTab());
    await waitFor(() => {
      expect(jsonTab()).toHaveAttribute('aria-selected', 'true');
      expect(entryTextarea).toHaveAttribute('readonly');
    });
  });
});
