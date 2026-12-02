import { APP_NS } from '../src/app/i18n/App.namespace.generated.ts';
import { RULE_ADD_NS } from '../src/features/Rule/RuleAdd/i18n/RuleAdd.namespace.generated.ts';
import { RULE_SETS_NS } from '../src/pages/RuleSets/i18n/RuleSets.namespace.generated.ts';
import { SECTION_NS } from '../src/pages/Section/i18n/Section.namespace.generated.ts';
import { RULE_PANEL_NS } from '../src/widgets/Rule/RulePanel/i18n/RulePanel.namespace.generated.ts';
import { E2E_TAG, expect, test, translate } from './fixtures/index.ts';

// The first two DNS servers of the mock config.
const FIRST = 'dns-hosts';
const SECOND = 'dns-direct-cf';

test('moves through the list and the node panel from the keyboard', { tag: E2E_TAG.Mock }, async ({ sectionPage }) => {
  const { page } = sectionPage;

  const firstRow = page.getByRole('button', { name: FIRST, exact: true });

  await sectionPage.goto('dns');
  await expect(firstRow).toBeVisible();

  await test.step('? opens the list of shortcuts, Escape closes it', async () => {
    await page.keyboard.press('?');

    const help = page.getByRole('dialog', { name: translate(APP_NS, 'shortcuts.title') });

    await expect(help).toBeVisible();

    await page.keyboard.press('Escape');

    await expect(help).toBeHidden();
  });

  await test.step('the arrow keys move between rows and Enter opens the row in focus', async () => {
    await firstRow.focus();
    await page.keyboard.press('ArrowDown');
    await page.keyboard.press('Enter');

    await expect(sectionPage.panel(SECOND)).toBeVisible();
  });

  await test.step('the arrow keys on the panel title open the neighbouring node', async () => {
    await page.keyboard.press('ArrowUp');

    await expect(sectionPage.panel(FIRST)).toBeVisible();
  });
});

test(
  'Shift+N opens the own list form and N the catalog on the Rule sets screen',
  { tag: E2E_TAG.Mock },
  async ({ page }) => {
    const custom = page.getByRole('button', { name: translate(RULE_SETS_NS, 'custom.open'), exact: true });
    const catalog = page.getByRole('button', { name: translate(RULE_SETS_NS, 'add.open'), exact: true });

    await page.goto('/config/rule-set');
    await expect(custom).toBeVisible();

    await test.step('Shift+N opens the own list form', async () => {
      await page.keyboard.press('Shift+N');

      await expect(page.getByRole('complementary', { name: translate(RULE_SETS_NS, 'custom.title') })).toBeVisible();
      await expect(custom).toHaveAttribute('aria-expanded', 'true');
    });

    await test.step('after Escape, N opens the catalog', async () => {
      await page.keyboard.press('Escape');
      await page.keyboard.press('N');

      await expect(catalog).toHaveAttribute('aria-expanded', 'true');
    });
  }
);

test(
  'desktop add actions stay reachable while editing a node or rule',
  { tag: E2E_TAG.Mock },
  async ({ page, sectionPage, configPage, applyBar }) => {
    await page.setViewportSize({ width: 1280, height: 800 });
    await page.emulateMedia({ reducedMotion: 'reduce' });

    await test.step('a node overlay leaves the list toolbar clickable', async () => {
      const node = 'node-a-vless-reality';
      await sectionPage.goto('outbounds');
      await sectionPage.openNode(node);
      await expect(sectionPage.panel(node)).toBeVisible();

      const addNode = page.getByRole('button', { name: translate(SECTION_NS, 'add.open'), exact: true });
      await addNode.click();
      await expect(sectionPage.panel(translate(SECTION_NS, 'add.title'))).toBeVisible();
      await expect(applyBar.dirty).toBeHidden();
    });

    await test.step('the inline rule editor leaves the rule toolbar clickable', async () => {
      const title = '192.168.1.100/32 → direct';
      const position = 4;
      await configPage.goto();
      await configPage.openRule(title, position);
      await expect(configPage.rules.getByRole('region', { name: title })).toBeVisible();

      const addRule = page.getByRole('button', { name: translate(RULE_ADD_NS, 'add'), exact: true });
      await addRule.click();
      await expect(page.getByText(translate(RULE_PANEL_NS, 'creating'), { exact: true })).toBeVisible();
      await expect(applyBar.dirty).toBeHidden();
    });
  }
);
