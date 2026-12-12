import { CONFIG_NODE_ADD_NS } from '../src/features/Config/ConfigNodeAdd/i18n/ConfigNodeAdd.namespace.generated.ts';
import { CONFIG_NODE_FORM_NS } from '../src/features/Config/ConfigNodeForm/i18n/ConfigNodeForm.namespace.generated.ts';
import { SECTION_NS } from '../src/pages/Section/i18n/Section.namespace.generated.ts';
import { CONFIG_NODE_NS } from '../src/widgets/Config/ConfigNode/i18n/ConfigNode.namespace.generated.ts';
import { E2E_TAG, expect, test, translate } from './fixtures/index.ts';

const PROFILE = translate(CONFIG_NODE_ADD_NS, 'guided.profiles.shadowsocks');
const ADD_TO_DRAFT = translate(CONFIG_NODE_ADD_NS, 'guided.stage');
const VIEWPORT = { width: 1440, height: 900 };
const KEY_16 = 'AAAAAAAAAAAAAAAAAAAAAA==';

test(
  'adds a Shadowsocks outbound and validates 2022 base64 key format before staging',
  { tag: E2E_TAG.Mock },
  async ({ page, sectionPage, simpleRoutesPage, applyBar }) => {
    await page.setViewportSize(VIEWPORT);
    await simpleRoutesPage.mockConfig({ outbounds: [] });
    await sectionPage.goto('outbounds');
    await page.getByRole('button', { name: translate(SECTION_NS, 'add.open'), exact: true }).click();
    const panel = sectionPage.panel(translate(SECTION_NS, 'add.title'));

    await panel.getByRole('button', { name: PROFILE, exact: true }).click();
    await panel.getByRole('textbox', { name: 'Name', exact: true }).fill('ss-2022');
    await panel.getByRole('textbox', { name: 'Server address', exact: true }).fill('ss.example.net');
    await panel.getByRole('spinbutton', { name: 'Port', exact: true }).fill('8388');
    await panel.getByRole('combobox', { name: 'Method', exact: true }).click();
    await page.getByRole('option', { name: '2022-blake3-aes-128-gcm', exact: true }).click();

    const password = panel.getByLabel('Password', { exact: true });
    await password.fill('not-a-base64-key');
    await panel.getByRole('button', { name: ADD_TO_DRAFT, exact: true }).click();

    await expect(password).toHaveAttribute('aria-invalid', 'true');
    await expect(
      panel.getByRole('alert').filter({ hasText: translate(CONFIG_NODE_FORM_NS, 'error.shadowsocksKey16') })
    ).toBeVisible();
    await expect(applyBar.dirty).toBeHidden();

    await password.fill(KEY_16);
    await panel.getByRole('button', { name: ADD_TO_DRAFT, exact: true }).click();
    await expect(applyBar.dirty).toBeVisible();

    await simpleRoutesPage.jsonView.click();
    await simpleRoutesPage.revealRawSecrets();
    await expect
      .poll(async () => JSON.parse(await simpleRoutesPage.configText.inputValue()) as unknown)
      .toEqual({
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
  }
);

test(
  'edits a Shadowsocks outbound across Form and JSON while preserving comments and SIP003 options',
  { tag: E2E_TAG.Mock },
  async ({ page, sectionPage, simpleRoutesPage }) => {
    await page.setViewportSize(VIEWPORT);
    await simpleRoutesPage.mockConfig(`{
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
    await sectionPage.goto('outbounds');
    await page.getByRole('button', { name: 'ss-legacy' }).click();
    const panel = sectionPage.panel('ss-legacy');

    const port = panel.getByRole('spinbutton', { name: 'Port', exact: true });
    await port.fill('9388');
    await port.blur();

    await panel.getByRole('tab', { name: 'JSON', exact: true }).click();
    const editor = panel.getByRole('textbox', {
      name: translate(CONFIG_NODE_NS, 'editor.label', { name: 'ss-legacy' }),
    });
    await expect(editor).toHaveValue(/"server_port": 9388/);
    await expect(editor).toHaveValue(/"plugin": "obfs-local"/);

    await sectionPage.closePanel.click();
    await simpleRoutesPage.jsonView.click();
    await expect(simpleRoutesPage.configText).toHaveValue(/\/\/ keep shadowsocks comment/);
    await expect(simpleRoutesPage.configText).toHaveValue(/"server_port": 9388/);
  }
);
