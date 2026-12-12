import { readFileSync } from 'node:fs';

import type { Locator } from '@playwright/test';

import { CONFIG_NODE_ADD_NS } from '../src/features/Config/ConfigNodeAdd/i18n/ConfigNodeAdd.namespace.generated.ts';
import { CONFIG_NODE_FORM_NS } from '../src/features/Config/ConfigNodeForm/i18n/ConfigNodeForm.namespace.generated.ts';
import { SECTION_NS } from '../src/pages/Section/i18n/Section.namespace.generated.ts';
import { CONFIG_NODE_NS } from '../src/widgets/Config/ConfigNode/i18n/ConfigNode.namespace.generated.ts';
import { E2E_TAG, expect, test, translate } from './fixtures/index.ts';
import { revealJsonSecrets } from './lib/rawSecrets.ts';

const CONFIG = readFileSync(new URL('./fixtures/manual-vless-xhttp.jsonc', import.meta.url), 'utf8');
const TAG = 'provider-xhttp';
const NEW_TAG = 'manual-xhttp';
const LINK_TAG = 'imported-xhttp';
const SERVER = 'manual.example.net';
const SNI = 'reality.example.net';
const UUID = '01234567-89ab-4cde-8123-456789abcdef';
const PUBLIC_KEY = 'AAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAA';
const PATH = '/provider-uplink';
const NEXT_PATH = '/revised-uplink';
const PORT = 443;
const NEXT_PORT = 8443;
const PROFILE = translate(CONFIG_NODE_ADD_NS, 'guided.profile');
const ADD_TO_DRAFT = translate(CONFIG_NODE_ADD_NS, 'guided.stage');
const CONNECTION = translate(CONFIG_NODE_FORM_NS, 'guided.connection');
const XHTTP = translate(CONFIG_NODE_FORM_NS, 'guided.xhttp');
const DOWNLOAD = 'XHTTP download settings';
const XHTTP_HOST = 'XHTTP host (Host)';
const HOST_LINE = /^ +"host": "uplink\.example\.net",\n/m;
const VIEWPORT = { width: 1440, height: 900 };

function pathField(panel: Locator) {
  return panel
    .getByRole('group', { name: XHTTP, exact: true })
    .getByRole('textbox', { name: 'XHTTP path', exact: true });
}

function portField(panel: Locator) {
  return panel
    .getByRole('group', { name: CONNECTION, exact: true })
    .getByRole('spinbutton', { name: 'Port', exact: true });
}

function nodeJson(panel: Locator, tag: string) {
  return panel.getByRole('textbox', { name: translate(CONFIG_NODE_NS, 'editor.label', { name: tag }) });
}

function advancedSettings(panel: Locator) {
  return panel.getByRole('button', { name: translate(CONFIG_NODE_FORM_NS, 'guided.advanced'), exact: true });
}

async function enterProviderSettings(panel: Locator, tag: string) {
  await panel.getByRole('textbox', { name: /^(Node )?Name$/i }).fill(tag);
  await panel.getByRole('textbox', { name: 'Server address', exact: true }).fill(SERVER);
  await portField(panel).fill(String(PORT));
  await panel.getByLabel('User UUID', { exact: true }).fill(UUID);
  await panel.getByRole('textbox', { name: /^Server name( \(SNI\))?$/ }).fill(SNI);
  await panel.getByLabel('Public key', { exact: true }).fill(PUBLIC_KEY);
  await pathField(panel).fill(PATH);
}

test(
  'adds a VLESS REALITY XHTTP server from provider settings in one draft edit',
  { tag: E2E_TAG.Mock },
  async ({ page, sectionPage, simpleRoutesPage, applyBar }) => {
    await page.setViewportSize(VIEWPORT);
    await simpleRoutesPage.mockConfig({ outbounds: [] });
    await sectionPage.goto('outbounds');
    await page.getByRole('button', { name: translate(SECTION_NS, 'add.open'), exact: true }).click();
    const addPanel = sectionPage.panel(translate(SECTION_NS, 'add.title'));

    await expect(
      addPanel.getByRole('textbox', { name: translate(CONFIG_NODE_ADD_NS, 'field.link.label') })
    ).toBeVisible();
    await addPanel.getByRole('button', { name: PROFILE, exact: true }).click();
    await enterProviderSettings(addPanel, NEW_TAG);
    await expect(applyBar.dirty).toBeHidden();

    await addPanel.getByRole('button', { name: ADD_TO_DRAFT, exact: true }).click();
    await expect(applyBar.dirty).toBeVisible();

    await simpleRoutesPage.jsonView.click();
    await simpleRoutesPage.revealRawSecrets();
    const { configText } = simpleRoutesPage;
    await expect
      .poll(async () => {
        const value: unknown = JSON.parse(await configText.inputValue());
        return value;
      })
      .toEqual({
        outbounds: [
          {
            type: 'vless',
            tag: NEW_TAG,
            server: SERVER,
            server_port: PORT,
            uuid: UUID,
            tls: {
              enabled: true,
              server_name: SNI,
              utls: { enabled: true, fingerprint: 'chrome' },
              reality: { enabled: true, public_key: PUBLIC_KEY },
            },
            transport: { type: 'xhttp', path: PATH, x_padding_bytes: '100-1000' },
          },
        ],
      });
  }
);

test(
  'reveals and focuses the incompatible XHTTP mode before staging the node',
  { tag: E2E_TAG.Mock },
  async ({ page, sectionPage, simpleRoutesPage, applyBar }) => {
    await page.setViewportSize(VIEWPORT);
    await simpleRoutesPage.mockConfig({ outbounds: [] });
    await sectionPage.goto('outbounds');
    await page.getByRole('button', { name: translate(SECTION_NS, 'add.open'), exact: true }).click();
    const panel = sectionPage.panel(translate(SECTION_NS, 'add.title'));
    await panel.getByRole('button', { name: PROFILE, exact: true }).click();
    await enterProviderSettings(panel, NEW_TAG);

    const advanced = advancedSettings(panel);
    await advanced.click();
    const mode = panel.getByRole('combobox', { name: 'XHTTP mode', exact: true });
    await mode.click();
    await page.getByRole('option', { name: 'stream-one', exact: true }).click();

    const download = panel.getByRole('group', { name: DOWNLOAD, exact: true });
    await download.getByRole('button', { name: DOWNLOAD, exact: true }).click();
    await download.getByRole('textbox', { name: 'Server address', exact: true }).fill('download.example.net');
    await download.getByRole('spinbutton', { name: 'Port', exact: true }).fill('9443');
    await advanced.click();
    const add = panel.getByRole('button', { name: ADD_TO_DRAFT, exact: true });

    await test.step('shows the conflict at the field and keeps the draft unchanged', async () => {
      await add.click();
      await expect(mode).toBeFocused();
      await expect(mode).toHaveAttribute('aria-invalid', 'true');
      await expect(
        panel.getByRole('alert').filter({ hasText: translate(CONFIG_NODE_FORM_NS, 'error.xhttpDownloadConflict') })
      ).toBeVisible();
      await expect(pathField(panel)).toHaveValue(PATH);
      await expect(applyBar.dirty).toBeHidden();
    });

    await test.step('allows the corrected settings to be staged', async () => {
      await mode.click();
      await page.getByRole('option', { name: 'stream-up', exact: true }).click();
      await add.click();
      await expect(applyBar.dirty).toBeVisible();
    });
  }
);

test(
  'preserves existing node settings and comments across Form and JSON edits',
  { tag: E2E_TAG.Mock },
  async ({ page, sectionPage, simpleRoutesPage, applyBar }) => {
    await page.setViewportSize(VIEWPORT);
    await simpleRoutesPage.mockConfig(CONFIG);
    await sectionPage.goto('outbounds');
    await sectionPage.openNode(TAG);

    const panel = sectionPage.panel(TAG);
    const jsonTab = panel.getByRole('tab', { name: 'JSON', exact: true });
    const formTab = panel.getByRole('tab', { name: translate(CONFIG_NODE_NS, 'tab.form') });
    const json = nodeJson(panel, TAG);
    await expect(portField(panel)).toHaveValue(String(PORT));
    await expect(pathField(panel)).toHaveValue(PATH);
    const advanced = advancedSettings(panel);
    await advanced.click();
    const download = panel.getByRole('button', { name: DOWNLOAD, exact: true });
    await expect(download).toHaveAttribute('aria-expanded', 'true');
    await download.click();
    const host = panel.getByRole('textbox', { name: XHTTP_HOST, exact: true });
    await expect(host).toHaveValue('uplink.example.net');
    await jsonTab.click();
    await revealJsonSecrets(panel, json);
    const original = await json.inputValue();
    const withPort = original.replace(`"server_port": ${PORT}`, `"server_port": ${NEXT_PORT}`);

    await test.step('the form changes only the connection port', async () => {
      await formTab.click();
      const port = portField(panel);
      await port.fill(String(NEXT_PORT));
      await port.blur();
      await jsonTab.click();
      await revealJsonSecrets(panel, json);
      await expect(json).toHaveValue(withPort);
    });

    const withTransport = withPort.replace(PATH, NEXT_PATH).replace(HOST_LINE, '');

    await test.step('JSON changes the path and removes the Host in the form', async () => {
      await json.fill(withTransport);
      await expect(json).not.toHaveAttribute('aria-invalid', 'true');
      await formTab.click();
      await expect(pathField(panel)).toHaveValue(NEXT_PATH);
      if ((await advanced.getAttribute('aria-expanded')) === 'false') await advanced.click();
      if ((await download.getAttribute('aria-expanded')) === 'true') await download.click();
      await expect(host).toHaveValue('');
      await expect(portField(panel)).toHaveValue(String(NEXT_PORT));
      await jsonTab.click();
      await revealJsonSecrets(panel, json);
      await expect(json).toHaveValue(withTransport);
    });

    await test.step('the document retains other keys, explicit defaults and annotations verbatim', async () => {
      await sectionPage.closePanel.click();
      await expect(applyBar.dirty).toBeVisible();
      await simpleRoutesPage.jsonView.click();
      await simpleRoutesPage.revealRawSecrets();
      await expect(simpleRoutesPage.configText).toHaveValue(
        CONFIG.replace(`"server_port": ${PORT}`, `"server_port": ${NEXT_PORT}`)
          .replace(PATH, NEXT_PATH)
          .replace(HOST_LINE, '')
      );
    });
  }
);

test(
  'stages default and explicit XHTTP padding from VLESS links',
  { tag: E2E_TAG.Mock },
  async ({ page, sectionPage, simpleRoutesPage }, testInfo) => {
    await page.setViewportSize(VIEWPORT);
    await simpleRoutesPage.mockConfig({ outbounds: [] });
    await sectionPage.goto('outbounds');
    const extra = Buffer.from(JSON.stringify({ xPaddingBytes: '180-600', noGRPCHeader: true })).toString('base64url');

    for (const [tag, settings] of [
      ['default-padding', { type: 'xhttp' }],
      ['explicit-padding', { type: 'splithttp', extra }],
    ] as const) {
      await page.getByRole('button', { name: translate(SECTION_NS, 'add.open'), exact: true }).click();
      const panel = sectionPage.panel(translate(SECTION_NS, 'add.title'));
      const link = new URL(`vless://${UUID}@${SERVER}:${PORT}#${tag}`);
      link.search = new URLSearchParams({
        security: 'reality',
        sni: SNI,
        pbk: PUBLIC_KEY,
        path: PATH,
        ...settings,
      }).toString();
      await panel.getByRole('textbox', { name: translate(CONFIG_NODE_ADD_NS, 'field.link.label') }).fill(link.href);
      await panel.getByRole('button', { name: translate(CONFIG_NODE_ADD_NS, 'submitLink') }).click();
      await expect(pathField(sectionPage.panel(tag))).toHaveValue(PATH);
      await sectionPage.closePanel.click();
    }

    await simpleRoutesPage.jsonView.click();
    const draft = await simpleRoutesPage.configText.inputValue();
    expect(JSON.parse(draft)).toMatchObject({
      outbounds: [
        { tag: 'default-padding', transport: { type: 'xhttp', path: PATH, x_padding_bytes: '100-1000' } },
        { tag: 'explicit-padding', transport: { type: 'xhttp', path: PATH, x_padding_bytes: '180-600' } },
      ],
    });
    await testInfo.attach('xhttp-import-draft', { body: draft, contentType: 'application/json' });
  }
);

test(
  'keeps link import and existing editors available for other profiles',
  { tag: E2E_TAG.Mock },
  async ({ page, sectionPage, simpleRoutesPage }) => {
    await page.setViewportSize(VIEWPORT);
    await simpleRoutesPage.mockConfig(CONFIG);
    await sectionPage.goto('outbounds');

    await test.step('a supported link still stages its XHTTP parameters', async () => {
      await page.getByRole('button', { name: translate(SECTION_NS, 'add.open'), exact: true }).click();
      const panel = sectionPage.panel(translate(SECTION_NS, 'add.title'));
      const link = new URL(`vless://${UUID}@${SERVER}:${PORT}#${LINK_TAG}`);
      link.search = new URLSearchParams({
        security: 'reality',
        sni: SNI,
        pbk: PUBLIC_KEY,
        type: 'xhttp',
        path: PATH,
      }).toString();
      await panel.getByRole('textbox', { name: translate(CONFIG_NODE_ADD_NS, 'field.link.label') }).fill(link.href);
      await panel.getByRole('button', { name: translate(CONFIG_NODE_ADD_NS, 'submitLink') }).click();
      await expect(pathField(sectionPage.panel(LINK_TAG))).toHaveValue(PATH);
      await sectionPage.closePanel.click();
    });

    await test.step('other known transports keep the schema form and unknown nodes keep JSON', async () => {
      const known = 'provider-ws';
      await sectionPage.openNode(known);
      const knownPanel = sectionPage.panel(known);
      const form = translate(CONFIG_NODE_NS, 'tab.form');
      await expect(knownPanel.getByRole('tab', { name: form })).toBeEnabled();
      await expect(knownPanel.getByRole('group', { name: XHTTP, exact: true })).toHaveCount(0);
      await sectionPage.closePanel.click();

      const unknown = 'unknown-node';
      await sectionPage.openNode(unknown);
      const unknownPanel = sectionPage.panel(unknown);
      await expect(nodeJson(unknownPanel, unknown)).toHaveValue(/"type": "unrecognized"/);
      await expect(unknownPanel.getByRole('tab', { name: form, selected: true })).toHaveCount(0);
    });
  }
);
