import { RULE_PANEL_NS } from '../src/widgets/Rule/RulePanel/i18n/RulePanel.namespace.generated.ts';
import { E2E_TAG, expect, test, translate } from './fixtures/index.ts';

const RULE = { title: '192.168.1.100/32 → direct', index: 4 };
const DESKTOP = { width: 1440, height: 900 };

interface SelectionSnapshot {
  start: number;
  end: number;
  value: string;
}

const READ_MAIN_PADDING = 'parseFloat(getComputedStyle(document.querySelector("main")).paddingBottom)';
const READ_SELECTION =
  '(() => { const el = document.querySelector("textarea#config-raw"); return { start: el.selectionStart, end: el.selectionEnd, value: el.value }; })()';

test(
  'inline rule editor supports Form, JSON, whole-config link, focus return and reduced motion on desktop',
  { tag: E2E_TAG.Mock },
  async ({ page, configPage, applyBar }) => {
    await page.setViewportSize(DESKTOP);
    await page.emulateMedia({ reducedMotion: 'reduce' });
    await configPage.goto();

    const rowButton = configPage.ruleRow(RULE.title, RULE.index);

    await test.step('opens with keyboard and expands inline below its row', async () => {
      await rowButton.focus();
      await page.keyboard.press('Enter');

      await expect(rowButton).toHaveAttribute('aria-expanded', 'true');
      const editor = configPage.rules.getByRole('region', { name: RULE.title });

      await expect(editor).toBeVisible();

      const rowBox = await rowButton.boundingBox();
      const editorBox = await editor.boundingBox();

      if (rowBox === null || editorBox === null) {
        throw new Error('Expected row and inline editor bounding boxes');
      }

      expect(editorBox.y).toBeGreaterThanOrEqual(rowBox.y + rowBox.height - 1);
    });

    await test.step('reordering the expanded rule keeps following rows below the inline editor without overlap', async () => {
      const editor = configPage.rules.getByRole('region', { name: RULE.title });

      await editor.getByRole('button', { name: `Move rule ${String(RULE.index)} down` }).click();
      await expect(configPage.ruleRow(RULE.title, RULE.index + 1)).toHaveAttribute('aria-expanded', 'true');

      await expect(async () => {
        const movedRowBox = await configPage.ruleRow(RULE.title, RULE.index + 1).boundingBox();
        const editorBox = await editor.boundingBox();
        const nextRowBox = await configPage.rules
          .locator('[data-row-focus]')
          .nth(RULE.index + 1)
          .boundingBox();

        if (movedRowBox === null || editorBox === null || nextRowBox === null) {
          throw new Error('Expected moved row, inline editor, and following row bounding boxes');
        }

        expect(editorBox.y).toBeGreaterThanOrEqual(movedRowBox.y + movedRowBox.height - 1);
        expect(nextRowBox.y).toBeGreaterThanOrEqual(editorBox.y + editorBox.height - 1);
      }).toPass();

      await editor.getByRole('button', { name: `Move rule ${String(RULE.index + 1)} up` }).click();
      await expect(configPage.ruleRow(RULE.title, RULE.index)).toHaveAttribute('aria-expanded', 'true');
    });

    await test.step('edits in Form, switches to JSON, and reserves space for the draft bar', async () => {
      await configPage.ruleName.fill('Office printer');
      await expect(applyBar.dirty).toBeVisible();

      await expect.poll(async () => page.evaluate<number>(READ_MAIN_PADDING)).toBeGreaterThan(0);

      const editor = configPage.rules.getByRole('region', { name: 'Office printer' });

      await editor.getByRole('tab', { name: 'JSON' }).click();
      await expect(editor.getByRole('textbox', { name: /4/ })).toContainText('192.168.1.100/32');
    });

    await test.step('links to the same rule in the whole-config editor', async () => {
      const editor = configPage.rules.getByRole('region', { name: 'Office printer' });

      await editor.getByRole('link', { name: translate(RULE_PANEL_NS, 'openInRaw') }).click();
      await expect(page).toHaveURL(`/config/raw?rule=${String(RULE.index)}`);

      const rawTextarea = page.locator('textarea#config-raw');

      await expect(rawTextarea).toBeFocused();
      const selection = await page.evaluate<SelectionSnapshot>(READ_SELECTION);

      expect(selection.end).toBeGreaterThan(selection.start);
      expect(selection.value.slice(selection.start, selection.end)).toContain('192.168.1.100/32');
    });

    await test.step('Escape closes the inline editor and returns focus to the row trigger', async () => {
      await page.getByRole('tab', { name: 'Editor', exact: true }).click();

      const opener = configPage.editedRuleRow('Office printer', RULE.index);

      await opener.click();
      const editor = configPage.rules.getByRole('region', { name: 'Office printer' });

      await expect(editor).toBeVisible();
      await page.keyboard.press('Escape');

      await expect(editor).toBeHidden();
      await expect(opener).toBeFocused();
    });
  }
);
