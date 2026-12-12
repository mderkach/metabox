import { CONFIG_NODE_ADD_NS } from '../src/features/Config/ConfigNodeAdd/i18n/ConfigNodeAdd.namespace.generated.ts';
import { SECTION_NS } from '../src/pages/Section/i18n/Section.namespace.generated.ts';
import { CONFIG_NODE_NS } from '../src/widgets/Config/ConfigNode/i18n/ConfigNode.namespace.generated.ts';
import { E2E_TAG, expect, test, translate } from './fixtures/index.ts';

const PROFILE = translate(CONFIG_NODE_ADD_NS, 'guided.profiles.trojan-tls');
const ADD_TO_DRAFT = translate(CONFIG_NODE_ADD_NS, 'guided.stage');
const VIEWPORT = { width: 1440, height: 900 };

test(
  'adds a Trojan TLS outbound with tls.enabled preset in one draft edit',
  { tag: E2E_TAG.Mock },
  async ({ page, sectionPage, simpleRoutesPage, applyBar }) => {
    await page.setViewportSize(VIEWPORT);
    await simpleRoutesPage.mockConfig({ outbounds: [] });
    await sectionPage.goto('outbounds');
    await page.getByRole('button', { name: translate(SECTION_NS, 'add.open'), exact: true }).click();
    const panel = sectionPage.panel(translate(SECTION_NS, 'add.title'));

    await panel.getByRole('button', { name: PROFILE, exact: true }).click();
    await panel.getByRole('textbox', { name: 'Name', exact: true }).fill('trojan-main');
    await panel.getByRole('textbox', { name: 'Server address', exact: true }).fill('trojan.example.net');
    await panel.getByRole('spinbutton', { name: 'Port', exact: true }).fill('443');
    await panel.getByLabel('Password', { exact: true }).fill('trojan-secret');
    await panel.getByRole('button', { name: ADD_TO_DRAFT, exact: true }).click();

    await expect(applyBar.dirty).toBeVisible();
    await simpleRoutesPage.jsonView.click();
    await simpleRoutesPage.revealRawSecrets();
    await expect
      .poll(async () => JSON.parse(await simpleRoutesPage.configText.inputValue()) as unknown)
      .toEqual({
        outbounds: [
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
  }
);

test(
  'edits Trojan TLS preserving comments and keeps non-TLS Trojan on generic schema editor',
  { tag: E2E_TAG.Mock },
  async ({ page, sectionPage, simpleRoutesPage }) => {
    await page.setViewportSize(VIEWPORT);
    await simpleRoutesPage.mockConfig(`{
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
    await sectionPage.goto('outbounds');
    await page.getByRole('button', { name: 'trojan-tls' }).click();
    const panel = sectionPage.panel('trojan-tls');

    const sni = panel.getByRole('textbox', { name: 'Server name', exact: true });
    await sni.fill('edge.example.net');
    await sni.blur();

    await panel.getByRole('tab', { name: 'JSON', exact: true }).click();
    const editor = panel.getByRole('textbox', {
      name: translate(CONFIG_NODE_NS, 'editor.label', { name: 'trojan-tls' }),
    });
    await expect(editor).toHaveValue(/"server_name": "edge\.example\.net"/);

    await sectionPage.closePanel.click();
    await simpleRoutesPage.jsonView.click();
    await expect(simpleRoutesPage.configText).toHaveValue(/\/\/ keep trojan comment/);
    await expect(simpleRoutesPage.configText).toHaveValue(/"server_name": "edge\.example\.net"/);
  }
);
