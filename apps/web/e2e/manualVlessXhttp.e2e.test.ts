import type { Locator } from '@playwright/test';

import { CONFIG_NODE_ADD_NS } from '../src/features/Config/ConfigNodeAdd/i18n/ConfigNodeAdd.namespace.generated.ts';
import { CONFIG_NODE_FORM_NS } from '../src/features/Config/ConfigNodeForm/i18n/ConfigNodeForm.namespace.generated.ts';
import { SECTION_NS } from '../src/pages/Section/i18n/Section.namespace.generated.ts';
import { E2E_TAG, expect, test, translate } from './fixtures/index.ts';

const NEW_TAG = 'manual-xhttp';
const SERVER = 'manual.example.net';
const SNI = 'reality.example.net';
const UUID = '01234567-89ab-4cde-8123-456789abcdef';
const PUBLIC_KEY = 'AAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAA';
const PATH = '/provider-uplink';
const PORT = 443;
const PROFILE = translate(CONFIG_NODE_ADD_NS, 'guided.profile');
const ADD_TO_DRAFT = translate(CONFIG_NODE_ADD_NS, 'guided.stage');
const CONNECTION = translate(CONFIG_NODE_FORM_NS, 'guided.connection');
const XHTTP = translate(CONFIG_NODE_FORM_NS, 'guided.xhttp');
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
