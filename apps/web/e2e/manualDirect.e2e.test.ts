import { CONFIG_NODE_ADD_NS } from '../src/features/Config/ConfigNodeAdd/i18n/ConfigNodeAdd.namespace.generated.ts';
import { SECTION_NS } from '../src/pages/Section/i18n/Section.namespace.generated.ts';
import { CONFIG_NODE_NS } from '../src/widgets/Config/ConfigNode/i18n/ConfigNode.namespace.generated.ts';
import { E2E_TAG, expect, test, translate } from './fixtures/index.ts';

const PROFILE = translate(CONFIG_NODE_ADD_NS, 'guided.profiles.direct');
const ADD_TO_DRAFT = translate(CONFIG_NODE_ADD_NS, 'guided.stage');
const VIEWPORT = { width: 1440, height: 900 };

test(
  'adds a minimal direct outbound from tag alone with no extra dial keys',
  { tag: E2E_TAG.Mock },
  async ({ page, sectionPage, simpleRoutesPage, applyBar }) => {
    await page.setViewportSize(VIEWPORT);
    await simpleRoutesPage.mockConfig({ outbounds: [] });
    await sectionPage.goto('outbounds');
    await page.getByRole('button', { name: translate(SECTION_NS, 'add.open'), exact: true }).click();
    const panel = sectionPage.panel(translate(SECTION_NS, 'add.title'));

    await panel.getByRole('button', { name: PROFILE, exact: true }).click();
    await panel.getByRole('textbox', { name: 'Name', exact: true }).fill('direct-wan');
    await panel.getByRole('button', { name: ADD_TO_DRAFT, exact: true }).click();

    await expect(applyBar.dirty).toBeVisible();
    await simpleRoutesPage.jsonView.click();
    await expect
      .poll(async () => JSON.parse(await simpleRoutesPage.configText.inputValue()) as unknown)
      .toEqual({ outbounds: [{ type: 'direct', tag: 'direct-wan' }] });
  }
);

test(
  'edits a direct outbound preserving untouched dial fields and comments',
  { tag: E2E_TAG.Mock },
  async ({ page, sectionPage, simpleRoutesPage }) => {
    await page.setViewportSize(VIEWPORT);
    await simpleRoutesPage.mockConfig(`{
  "outbounds": [
    {
      // keep direct comment
      "type": "direct",
      "tag": "direct",
      "bind_interface": "wan"
    }
  ]
}
`);
    await sectionPage.goto('outbounds');
    await page.getByRole('button', { name: 'direct' }).click();
    const panel = sectionPage.panel('direct');

    const name = panel.getByRole('textbox', { name: 'Name', exact: true });
    await name.fill('direct-main');
    await page.keyboard.press('Tab');

    const renamedPanel = sectionPage.panel('direct-main');
    await renamedPanel.getByRole('tab', { name: 'JSON', exact: true }).click();
    const editor = renamedPanel.getByRole('textbox', {
      name: translate(CONFIG_NODE_NS, 'editor.label', { name: 'direct-main' }),
    });
    await expect(editor).toHaveValue(/"bind_interface": "wan"/);

    await sectionPage.closePanel.click();
    await simpleRoutesPage.jsonView.click();
    await expect(simpleRoutesPage.configText).toHaveValue(/\/\/ keep direct comment/);
    await expect(simpleRoutesPage.configText).toHaveValue(/"tag": "direct-main"/);
  }
);
