import { CONFIG_NODE_ADD_NS } from '../src/features/Config/ConfigNodeAdd/i18n/ConfigNodeAdd.namespace.generated.ts';
import { CONFIG_NODE_FORM_NS } from '../src/features/Config/ConfigNodeForm/i18n/ConfigNodeForm.namespace.generated.ts';
import { SECTION_NS } from '../src/pages/Section/i18n/Section.namespace.generated.ts';
import { CONFIG_NODE_NS } from '../src/widgets/Config/ConfigNode/i18n/ConfigNode.namespace.generated.ts';
import { E2E_TAG, expect, test, translate } from './fixtures/index.ts';

const PROFILE = translate(CONFIG_NODE_ADD_NS, 'guided.profiles.hysteria2');
const ADD_TO_DRAFT = translate(CONFIG_NODE_ADD_NS, 'guided.stage');
const VIEWPORT = { width: 1440, height: 900 };

test(
  'adds a Hysteria2 outbound validating port conflict and Salamander obfs password',
  { tag: E2E_TAG.Mock },
  async ({ page, sectionPage, simpleRoutesPage, applyBar }) => {
    await page.setViewportSize(VIEWPORT);
    await simpleRoutesPage.mockConfig({ outbounds: [] });
    await sectionPage.goto('outbounds');
    await page.getByRole('button', { name: translate(SECTION_NS, 'add.open'), exact: true }).click();
    const panel = sectionPage.panel(translate(SECTION_NS, 'add.title'));

    await panel.getByRole('button', { name: PROFILE, exact: true }).click();
    await panel.getByRole('textbox', { name: 'Name', exact: true }).fill('hy2-main');
    await panel.getByRole('textbox', { name: 'Server address', exact: true }).fill('hy2.example.net');
    const port = panel.getByRole('spinbutton', { name: 'Port', exact: true });
    await port.fill('443');
    await panel.getByRole('textbox', { name: 'Port ranges', exact: true }).fill('20000:50000');
    await panel.getByRole('textbox', { name: 'Port ranges', exact: true }).press('Enter');
    await panel.getByLabel('Password', { exact: true }).fill('user:pass');

    await panel.getByRole('button', { name: ADD_TO_DRAFT, exact: true }).click();
    await expect(
      panel.getByRole('alert').filter({ hasText: translate(CONFIG_NODE_FORM_NS, 'error.hysteria2PortConflict') })
    ).toBeVisible();
    await expect(applyBar.dirty).toBeHidden();

    await port.fill('');
    await panel.getByRole('button', { name: ADD_TO_DRAFT, exact: true }).click();
    await expect(applyBar.dirty).toBeVisible();

    await simpleRoutesPage.jsonView.click();
    await simpleRoutesPage.revealRawSecrets();
    await expect
      .poll(async () => JSON.parse(await simpleRoutesPage.configText.inputValue()) as unknown)
      .toEqual({
        outbounds: [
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
  }
);

test(
  'edits a Hysteria2 outbound across Form and JSON preserving comments and bandwidth',
  { tag: E2E_TAG.Mock },
  async ({ page, sectionPage, simpleRoutesPage }) => {
    await page.setViewportSize(VIEWPORT);
    await simpleRoutesPage.mockConfig(`{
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
    await sectionPage.goto('outbounds');
    await page.getByRole('button', { name: 'hy2-edit' }).click();
    const panel = sectionPage.panel('hy2-edit');

    const port = panel.getByRole('spinbutton', { name: 'Port', exact: true });
    await port.fill('8443');
    await port.blur();

    await panel.getByRole('tab', { name: 'JSON', exact: true }).click();
    const editor = panel.getByRole('textbox', {
      name: translate(CONFIG_NODE_NS, 'editor.label', { name: 'hy2-edit' }),
    });
    await expect(editor).toHaveValue(/"server_port": 8443/);
    await expect(editor).toHaveValue(/"up_mbps": 50/);

    await sectionPage.closePanel.click();
    await simpleRoutesPage.jsonView.click();
    await simpleRoutesPage.revealRawSecrets();
    await expect(simpleRoutesPage.configText).toHaveValue(/\/\/ keep hy2 comment/);
    await expect(simpleRoutesPage.configText).toHaveValue(/"server_port": 8443/);
  }
);
