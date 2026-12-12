import { CONFIG_NODE_ADD_NS } from '../src/features/Config/ConfigNodeAdd/i18n/ConfigNodeAdd.namespace.generated.ts';
import { CONFIG_NODE_FORM_NS } from '../src/features/Config/ConfigNodeForm/i18n/ConfigNodeForm.namespace.generated.ts';
import { SECTION_NS } from '../src/pages/Section/i18n/Section.namespace.generated.ts';
import { CONFIG_NODE_NS } from '../src/widgets/Config/ConfigNode/i18n/ConfigNode.namespace.generated.ts';
import { E2E_TAG, expect, test, translate } from './fixtures/index.ts';

const PROFILE = translate(CONFIG_NODE_ADD_NS, 'guided.profiles.mixed');
const ADD_TO_DRAFT = translate(CONFIG_NODE_ADD_NS, 'guided.stage');
const VIEWPORT = { width: 1440, height: 900 };

test(
  'adds a mixed HTTP/SOCKS inbound defaulting to 127.0.0.1 with lowercase user accounts',
  { tag: E2E_TAG.Mock },
  async ({ page, sectionPage, simpleRoutesPage, applyBar }) => {
    await page.setViewportSize(VIEWPORT);
    await simpleRoutesPage.mockConfig({ inbounds: [], outbounds: [{ type: 'direct', tag: 'direct' }] });
    await sectionPage.goto('inbounds');
    await page.getByRole('button', { name: translate(SECTION_NS, 'add.open'), exact: true }).click();
    const panel = sectionPage.panel(translate(SECTION_NS, 'add.title'));

    await panel.getByRole('button', { name: PROFILE, exact: true }).click();
    await expect(panel.getByRole('textbox', { name: 'Listen address', exact: true })).toHaveValue('127.0.0.1');
    await panel.getByRole('textbox', { name: 'Name', exact: true }).fill('mixed-lan');
    await panel.getByRole('textbox', { name: 'Listen address', exact: true }).fill('0.0.0.0');
    await expect(panel.getByText(translate(CONFIG_NODE_FORM_NS, 'guided.mixedBindNetwork'))).toBeVisible();
    await panel.getByRole('spinbutton', { name: 'Listen port', exact: true }).fill('1080');

    await panel
      .getByRole('button', { name: translate(CONFIG_NODE_FORM_NS, 'guided.mixedAddUser'), exact: true })
      .click();
    await panel.getByRole('textbox', { name: 'Username', exact: true }).fill('alice');
    await panel.getByLabel('Password', { exact: true }).fill('secret');

    await panel.getByRole('button', { name: ADD_TO_DRAFT, exact: true }).click();
    await expect(applyBar.dirty).toBeVisible();

    await simpleRoutesPage.jsonView.click();
    await simpleRoutesPage.revealRawSecrets();
    await expect
      .poll(async () => JSON.parse(await simpleRoutesPage.configText.inputValue()) as unknown)
      .toEqual({
        inbounds: [
          {
            type: 'mixed',
            tag: 'mixed-lan',
            listen: '0.0.0.0',
            listen_port: 1080,
            users: [{ username: 'alice', password: 'secret' }],
          },
        ],
        outbounds: [{ type: 'direct', tag: 'direct' }],
      });
  }
);

test(
  'edits a mixed inbound preserving legacy capitalized user keys and JSONC comments',
  { tag: E2E_TAG.Mock },
  async ({ page, sectionPage, simpleRoutesPage }) => {
    await page.setViewportSize(VIEWPORT);
    await simpleRoutesPage.mockConfig(`{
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
    await sectionPage.goto('inbounds');
    await page.getByRole('button', { name: 'mixed-in' }).click();
    const panel = sectionPage.panel('mixed-in');

    await expect(panel.getByRole('textbox', { name: 'Username', exact: true })).toHaveValue('legacy');
    const port = panel.getByRole('spinbutton', { name: 'Listen port', exact: true });
    await port.fill('1081');
    await port.blur();

    await panel.getByRole('tab', { name: 'JSON', exact: true }).click();
    const editor = panel.getByRole('textbox', {
      name: translate(CONFIG_NODE_NS, 'editor.label', { name: 'mixed-in' }),
    });
    await expect(editor).toHaveValue(/"listen_port": 1081/);
    await expect(editor).toHaveValue(/"Username": "legacy"/);

    await sectionPage.closePanel.click();
    await simpleRoutesPage.jsonView.click();
    await simpleRoutesPage.revealRawSecrets();
    await expect(simpleRoutesPage.configText).toHaveValue(/\/\/ keep mixed comment/);
    await expect(simpleRoutesPage.configText).toHaveValue(/"listen_port": 1081/);
    await expect(simpleRoutesPage.configText).toHaveValue(/"Username": "legacy"/);
  }
);
