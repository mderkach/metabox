import { CONFIG_NODE_ADD_NS } from '../src/features/Config/ConfigNodeAdd/i18n/ConfigNodeAdd.namespace.generated.ts';
import { SECTION_NS } from '../src/pages/Section/i18n/Section.namespace.generated.ts';
import { CONFIG_NODE_NS } from '../src/widgets/Config/ConfigNode/i18n/ConfigNode.namespace.generated.ts';
import { E2E_TAG, expect, test, translate } from './fixtures/index.ts';

const PROFILE = translate(CONFIG_NODE_ADD_NS, 'guided.profiles.wireguard');
const ADD_TO_DRAFT = translate(CONFIG_NODE_ADD_NS, 'guided.stage');
const VIEWPORT = { width: 1440, height: 900 };
const PRIV_KEY = 'AAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAA=';
const PUB_KEY = 'BBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBA=';
const PUB_KEY_2 = 'CCCCCCCCCCCCCCCCCCCCCCCCCCCCCCCCCCCCCCCCCCA=';

test(
  'adds a single-peer WireGuard endpoint in Endpoints',
  { tag: E2E_TAG.Mock },
  async ({ page, sectionPage, simpleRoutesPage, applyBar }) => {
    await page.setViewportSize(VIEWPORT);
    await simpleRoutesPage.mockConfig({ endpoints: [], outbounds: [{ type: 'direct', tag: 'direct' }] });
    await sectionPage.goto('endpoints');
    await page.getByRole('button', { name: translate(SECTION_NS, 'add.open'), exact: true }).click();
    const panel = sectionPage.panel(translate(SECTION_NS, 'add.title'));

    await panel.getByRole('button', { name: PROFILE, exact: true }).click();
    await panel.getByRole('textbox', { name: 'Name', exact: true }).fill('wg-home');
    await panel.getByRole('textbox', { name: 'Interface addresses', exact: true }).fill('10.0.0.2/32');
    await panel.getByRole('textbox', { name: 'Interface addresses', exact: true }).press('Enter');
    await panel.getByLabel('Private key', { exact: true }).fill(PRIV_KEY);
    await panel.getByRole('textbox', { name: 'Peer address', exact: true }).fill('198.51.100.20');
    await panel.getByRole('spinbutton', { name: 'Peer port', exact: true }).fill('51820');
    await panel.getByRole('textbox', { name: 'Public key', exact: true }).fill(PUB_KEY);
    await panel.getByRole('textbox', { name: 'Allowed IPs', exact: true }).fill('0.0.0.0/0');
    await panel.getByRole('textbox', { name: 'Allowed IPs', exact: true }).press('Enter');

    await panel.getByRole('button', { name: ADD_TO_DRAFT, exact: true }).click();
    await expect(applyBar.dirty).toBeVisible();

    await simpleRoutesPage.jsonView.click();
    await simpleRoutesPage.revealRawSecrets();
    await expect
      .poll(async () => JSON.parse(await simpleRoutesPage.configText.inputValue()) as unknown)
      .toEqual({
        endpoints: [
          {
            type: 'wireguard',
            tag: 'wg-home',
            address: '10.0.0.2/32',
            private_key: PRIV_KEY,
            peers: [
              {
                address: '198.51.100.20',
                port: 51820,
                public_key: PUB_KEY,
                allowed_ips: '0.0.0.0/0',
              },
            ],
          },
        ],
        outbounds: [{ type: 'direct', tag: 'direct' }],
      });
  }
);

test(
  'edits peers[0] on a multi-peer WireGuard endpoint without losing peers[1] or comments',
  { tag: E2E_TAG.Mock },
  async ({ page, sectionPage, simpleRoutesPage }) => {
    await page.setViewportSize(VIEWPORT);
    await simpleRoutesPage.mockConfig(`{
  "endpoints": [
    {
      // keep wireguard comment
      "type": "wireguard",
      "tag": "wg-multi",
      "address": "10.0.0.2/32",
      "private_key": "${PRIV_KEY}",
      "peers": [
        {
          // peer zero comment
          "address": "198.51.100.20",
          "port": 51820,
          "public_key": "${PUB_KEY}",
          "allowed_ips": ["0.0.0.0/0"]
        },
        {
          // peer one comment
          "address": "198.51.100.21",
          "port": 51821,
          "public_key": "${PUB_KEY_2}",
          "allowed_ips": ["10.1.0.0/16"]
        }
      ]
    }
  ]
}
`);
    await sectionPage.goto('endpoints');
    await page.getByRole('button', { name: 'wg-multi' }).click();
    const panel = sectionPage.panel('wg-multi');

    await expect(panel.getByText(/1 additional peer/i)).toBeVisible();
    const peerPort = panel.getByRole('spinbutton', { name: 'Peer port', exact: true });
    await peerPort.fill('51825');
    await peerPort.blur();

    await panel.getByRole('tab', { name: 'JSON', exact: true }).click();
    const editor = panel.getByRole('textbox', {
      name: translate(CONFIG_NODE_NS, 'editor.label', { name: 'wg-multi' }),
    });
    await expect(editor).toHaveValue(/"port": 51825/);
    await expect(editor).toHaveValue(/"address": "198\.51\.100\.21"/);

    await sectionPage.closePanel.click();
    await simpleRoutesPage.jsonView.click();
    await expect(simpleRoutesPage.configText).toHaveValue(/\/\/ peer zero comment/);
    await expect(simpleRoutesPage.configText).toHaveValue(/\/\/ peer one comment/);
    await expect(simpleRoutesPage.configText).toHaveValue(/"port": 51825/);
  }
);
