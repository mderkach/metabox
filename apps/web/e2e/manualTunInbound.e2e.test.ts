import { CONFIG_NODE_ADD_NS } from '../src/features/Config/ConfigNodeAdd/i18n/ConfigNodeAdd.namespace.generated.ts';
import { CONFIG_NODE_FORM_NS } from '../src/features/Config/ConfigNodeForm/i18n/ConfigNodeForm.namespace.generated.ts';
import { SECTION_NS } from '../src/pages/Section/i18n/Section.namespace.generated.ts';
import { E2E_TAG, expect, test, translate } from './fixtures/index.ts';

const TUN_PROFILE = translate(CONFIG_NODE_ADD_NS, 'guided.profiles.tun');
const ADD_TO_DRAFT = translate(CONFIG_NODE_ADD_NS, 'guided.stage');
const CALLOUT_TITLE = translate(CONFIG_NODE_FORM_NS, 'guided.callout.tunInterception.title');
const AUTO_REDIRECT_ERROR = translate(CONFIG_NODE_FORM_NS, 'error.tunAutoRedirectRequiresAutoRoute');
const VIEWPORT = { width: 1440, height: 900 };

test(
  'adds a TUN inbound with interception guidance and enforces auto_redirect dependency',
  { tag: E2E_TAG.Mock },
  async ({ page, sectionPage, simpleRoutesPage, applyBar }) => {
    await page.setViewportSize(VIEWPORT);
    await simpleRoutesPage.mockConfig({ inbounds: [], outbounds: [{ type: 'direct', tag: 'direct' }] });
    await sectionPage.goto('inbounds');

    await page.getByRole('button', { name: translate(SECTION_NS, 'add.open'), exact: true }).click();
    const addPanel = sectionPage.panel(translate(SECTION_NS, 'add.title'));

    await addPanel.getByRole('button', { name: TUN_PROFILE, exact: true }).click();
    await expect(addPanel.getByText(CALLOUT_TITLE)).toBeVisible();

    await addPanel.getByRole('textbox', { name: 'Name', exact: true }).fill('tun-in');
    const addressInput = addPanel.getByRole('textbox', { name: 'Interface addresses', exact: true });
    await addressInput.fill('172.19.0.1/30');
    await addressInput.press('Enter');
    await addPanel.getByRole('textbox', { name: 'Interface name', exact: true }).fill('tun0');
    await addPanel.getByRole('spinbutton', { name: 'MTU', exact: true }).fill('1500');

    // Enabling auto_redirect without auto_route is rejected while preserving entered values.
    await addPanel.getByRole('switch', { name: 'Automatic nftables redirect', exact: true }).click();
    await addPanel.getByRole('button', { name: ADD_TO_DRAFT, exact: true }).click();
    await expect(addPanel.getByText(AUTO_REDIRECT_ERROR)).toBeVisible();
    await expect(applyBar.dirty).toBeHidden();
    await expect(addPanel.getByRole('textbox', { name: 'Name', exact: true })).toHaveValue('tun-in');

    // Enabling auto_route resolves the dependency and stages the TUN inbound.
    await addPanel.getByRole('switch', { name: 'Automatic routes', exact: true }).click();
    await addPanel.getByRole('button', { name: ADD_TO_DRAFT, exact: true }).click();
    await expect(applyBar.dirty).toBeVisible();

    await simpleRoutesPage.jsonView.click();
    const { configText } = simpleRoutesPage;
    await expect
      .poll(async () => {
        const value: unknown = JSON.parse(await configText.inputValue());
        return value;
      })
      .toEqual({
        inbounds: [
          {
            type: 'tun',
            tag: 'tun-in',
            address: '172.19.0.1/30',
            interface_name: 'tun0',
            mtu: 1500,
            auto_route: true,
            auto_redirect: true,
          },
        ],
        outbounds: [{ type: 'direct', tag: 'direct' }],
      });
  }
);
