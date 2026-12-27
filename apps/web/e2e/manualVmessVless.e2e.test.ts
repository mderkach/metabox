import { CONFIG_NODE_ADD_NS } from '../src/features/Config/ConfigNodeAdd/i18n/ConfigNodeAdd.namespace.generated.ts';
import { CONFIG_NODE_FORM_NS } from '../src/features/Config/ConfigNodeForm/i18n/ConfigNodeForm.namespace.generated.ts';
import { SECTION_NS } from '../src/pages/Section/i18n/Section.namespace.generated.ts';
import { E2E_TAG, expect, test, translate } from './fixtures/index.ts';

const VMESS_PROFILE = translate(CONFIG_NODE_ADD_NS, 'guided.profiles.vmess');
const VLESS_PROFILE = translate(CONFIG_NODE_ADD_NS, 'guided.profiles.vless');
const ADD_TO_DRAFT = translate(CONFIG_NODE_ADD_NS, 'guided.stage');
const CONNECTION = translate(CONFIG_NODE_FORM_NS, 'guided.connection');
const FLOW_CONFLICT = translate(CONFIG_NODE_FORM_NS, 'error.vlessFlowTransportConflict');
const VIEWPORT = { width: 1440, height: 900 };

test(
  'adds a VMess server with TLS and WebSocket matching minimal vmess:// import shape',
  { tag: E2E_TAG.Mock },
  async ({ page, sectionPage, simpleRoutesPage, applyBar }) => {
    await page.setViewportSize(VIEWPORT);
    await simpleRoutesPage.mockConfig({ outbounds: [] });
    await sectionPage.goto('outbounds');

    await page.getByRole('button', { name: translate(SECTION_NS, 'add.open'), exact: true }).click();
    const addPanel = sectionPage.panel(translate(SECTION_NS, 'add.title'));

    await addPanel.getByRole('button', { name: VMESS_PROFILE, exact: true }).click();
    await addPanel.getByRole('textbox', { name: 'Name', exact: true }).fill('vmess-ws');
    await addPanel.getByRole('textbox', { name: 'Server address', exact: true }).fill('vmess.example.com');
    await addPanel
      .getByRole('group', { name: CONNECTION, exact: true })
      .getByRole('spinbutton', { name: 'Port', exact: true })
      .fill('443');
    await addPanel.getByLabel('User UUID', { exact: true }).fill('01234567-89ab-4cde-8123-456789abcdef');

    await addPanel.getByRole('switch', { name: 'Enabled', exact: true }).click();
    await addPanel.getByRole('textbox', { name: 'Server name', exact: true }).fill('vmess.example.com');

    await addPanel.getByRole('combobox', { name: 'Transport type', exact: true }).click();
    await page.getByRole('option', { name: 'WebSocket (ws)', exact: true }).click();
    await addPanel.getByRole('textbox', { name: 'WebSocket path', exact: true }).fill('/ws');
    await addPanel.getByRole('textbox', { name: 'WebSocket Host', exact: true }).fill('cdn.example.com');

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
            type: 'vmess',
            tag: 'vmess-ws',
            server: 'vmess.example.com',
            server_port: 443,
            uuid: '01234567-89ab-4cde-8123-456789abcdef',
            tls: {
              enabled: true,
              server_name: 'vmess.example.com',
            },
            transport: {
              type: 'ws',
              path: '/ws',
              headers: { Host: 'cdn.example.com' },
            },
          },
        ],
      });
  }
);

test(
  'rejects VLESS Vision flow combined with WebSocket and stages after clearing flow',
  { tag: E2E_TAG.Mock },
  async ({ page, sectionPage, simpleRoutesPage, applyBar }) => {
    await page.setViewportSize(VIEWPORT);
    await simpleRoutesPage.mockConfig({ outbounds: [] });
    await sectionPage.goto('outbounds');

    await page.getByRole('button', { name: translate(SECTION_NS, 'add.open'), exact: true }).click();
    const addPanel = sectionPage.panel(translate(SECTION_NS, 'add.title'));

    await addPanel.getByRole('button', { name: VLESS_PROFILE, exact: true }).click();
    await addPanel.getByRole('textbox', { name: 'Name', exact: true }).fill('vless-ws');
    await addPanel.getByRole('textbox', { name: 'Server address', exact: true }).fill('vless.example.com');
    await addPanel
      .getByRole('group', { name: CONNECTION, exact: true })
      .getByRole('spinbutton', { name: 'Port', exact: true })
      .fill('443');
    await addPanel.getByLabel('User UUID', { exact: true }).fill('01234567-89ab-4cde-8123-456789abcdef');

    await addPanel.getByRole('combobox', { name: 'Security mode', exact: true }).click();
    await page.getByRole('option', { name: 'Certificate TLS', exact: true }).click();
    await addPanel.getByRole('textbox', { name: 'Server name', exact: true }).fill('vless.example.com');

    await addPanel.getByRole('combobox', { name: 'Transport type', exact: true }).click();
    await page.getByRole('option', { name: 'WebSocket (ws)', exact: true }).click();
    await addPanel.getByRole('textbox', { name: 'WebSocket path', exact: true }).fill('/vless-ws');

    await addPanel.getByRole('button', { name: ADD_TO_DRAFT, exact: true }).click();
    await expect(addPanel.getByText(FLOW_CONFLICT)).toBeVisible();
    await expect(applyBar.dirty).toBeHidden();

    await addPanel.getByRole('combobox', { name: 'XTLS mode', exact: true }).click();
    await page.getByRole('option', { name: 'not set', exact: true }).click();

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
            tag: 'vless-ws',
            server: 'vless.example.com',
            server_port: 443,
            uuid: '01234567-89ab-4cde-8123-456789abcdef',
            tls: {
              enabled: true,
              server_name: 'vless.example.com',
              utls: { enabled: true, fingerprint: 'chrome' },
            },
            transport: {
              type: 'ws',
              path: '/vless-ws',
            },
          },
        ],
      });
  }
);
