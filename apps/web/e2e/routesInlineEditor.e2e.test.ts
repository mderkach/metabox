import { RULE_EDIT_NS } from '../src/features/Rule/RuleEdit/i18n/RuleEdit.namespace.generated.ts';
import { RULE_RAW_NS } from '../src/features/Rule/RuleRaw/i18n/RuleRaw.namespace.generated.ts';
import { SHARED_NS } from '../src/shared/i18n/Shared.namespace.generated.ts';
import { RULE_PANEL_NS } from '../src/widgets/Rule/RulePanel/i18n/RulePanel.namespace.generated.ts';
import { E2E_TAG, expect, test, translate } from './fixtures/index.ts';
import { FOCUS_METER } from './lib/focus.ts';
import { revealJsonSecrets } from './lib/rawSecrets.ts';

const RULE = { title: '192.168.1.100/32 → direct', index: 4 };
const DESKTOP = { width: 1440, height: 900 };
const PHONE = { width: 375, height: 812 };
const MIN_FILTERED_ROWS = 3;
const TARGET_ROW_INDEX = 2;
const NEXT_ROW_INDEX = 3;
const TAB_SWITCH_TRANSITIONS = 2;
const TEXT_CONTRAST_AA = 4.5;

declare const window: { focusMeter: { textContrast: (element: unknown) => Promise<number | null> } };

async function measureTextContrast(element: unknown) {
  return window.focusMeter.textContrast(element);
}

interface SelectionSnapshot {
  start: number;
  end: number;
  value: string;
}

const READ_MAIN_PADDING = 'parseFloat(getComputedStyle(document.querySelector("main")).paddingBottom)';
const READ_SELECTION =
  '(() => { const el = document.querySelector("textarea#config-raw"); return { start: el.selectionStart, end: el.selectionEnd, value: el.value }; })()';
const HAS_HORIZONTAL_OVERFLOW = 'document.documentElement.scrollWidth > window.innerWidth';

const RECORD_VT_SCRIPT = `
  (() => {
    const recorded = [];
    Object.defineProperty(window, '__TAB_VT_CALLS__', { value: recorded, configurable: true });
    const original = Document.prototype.startViewTransition;
    if (typeof original !== 'function') return;
    Document.prototype.startViewTransition = function startViewTransition(arg) {
      const types = arg && typeof arg === 'object' && Array.isArray(arg.types) ? arg.types.map(String) : [];
      recorded.push({ types });
      return original.call(this, arg);
    };
  })();
`;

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
      await configPage.goto();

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

test(
  'inline rule editor works in a long filtered list on phone in light theme without horizontal overflow',
  { tag: E2E_TAG.Mock },
  async ({ page, configPage, applyBar }) => {
    await page.setViewportSize(PHONE);
    await page.addInitScript({ content: "localStorage.setItem('theme', 'light')" });
    await configPage.goto();

    const search = page.getByRole('textbox', { name: /Search/i });

    await search.fill('proxy');

    const rows = configPage.rules.locator('[data-row-focus]');
    const count = await rows.count();

    expect(count).toBeGreaterThan(MIN_FILTERED_ROWS);

    const targetRow = rows.nth(TARGET_ROW_INDEX);

    await targetRow.scrollIntoViewIfNeeded();
    await targetRow.click();

    const editor = configPage.rules.getByRole('region').first();

    await expect(editor).toBeVisible();

    const nextRow = rows.nth(NEXT_ROW_INDEX);
    const editorBox = await editor.boundingBox();
    const nextRowBox = await nextRow.boundingBox();

    if (editorBox === null || nextRowBox === null) {
      throw new Error('Expected inline editor and next row bounding boxes');
    }

    expect(nextRowBox.y).toBeGreaterThanOrEqual(editorBox.y + editorBox.height - 1);

    const overflow = await page.evaluate<boolean>(HAS_HORIZONTAL_OVERFLOW);

    expect(overflow).toBe(false);

    await editor.getByRole('tab', { name: 'JSON' }).click();
    await expect(editor.getByRole('textbox', { name: /as text/i })).toContainText('proxy');

    await editor.getByRole('tab', { name: translate(RULE_PANEL_NS, 'tab.form') }).click();
    await configPage.ruleName.fill('Filtered rule');
    await expect(applyBar.dirty).toBeVisible();
  }
);

test(
  'previews, confirms and undoes a destructive rule action change on a phone',
  { tag: E2E_TAG.Mock },
  async ({ page, configPage, applyBar }, testInfo) => {
    await page.setViewportSize(PHONE);
    await configPage.goto();
    await configPage.openRule(RULE.title, RULE.index);

    const reject = translate(RULE_EDIT_NS, 'action.reject');
    const route = translate(RULE_EDIT_NS, 'action.route');
    await configPage.ruleAction.click();
    await page.getByRole('option', { name: reject, exact: true }).click();

    await expect(configPage.ruleActionWarning).toContainText(
      translate(RULE_EDIT_NS, 'actionChange.warning', { action: reject })
    );
    await expect(configPage.ruleActionWarning.getByRole('listitem')).toHaveText('Where to send');
    await expect(configPage.ruleAction.getByText(route, { exact: true })).toBeVisible();
    await expect(configPage.ruleOutbound.getByText('direct', { exact: true })).toBeVisible();
    await expect(applyBar.dirty).toBeHidden();
    expect(await page.evaluate<boolean>(HAS_HORIZONTAL_OVERFLOW)).toBe(false);

    await expect(configPage.ruleActionWarning).toBeInViewport({ ratio: 1 });
    await expect(configPage.confirmRuleAction).toBeInViewport({ ratio: 1 });
    await testInfo.attach('rule-action-warning-375px', { body: await page.screenshot(), contentType: 'image/png' });
    await configPage.confirmRuleAction.click();

    await expect(configPage.ruleAction.getByText(reject, { exact: true })).toBeVisible();
    await expect(configPage.ruleOutbound).toBeHidden();
    await expect(applyBar.dirty).toBeVisible();

    await configPage.rules.getByRole('tab', { name: 'JSON' }).click();
    const jsonInput = configPage.rules.getByRole('textbox', {
      name: translate(RULE_RAW_NS, 'editor.label', { index: RULE.index }),
    });
    const incomplete = '{ "action": ';
    await jsonInput.fill(incomplete);
    await expect(jsonInput).toHaveAttribute('aria-invalid', 'true');

    await page.getByRole('button', { name: translate(RULE_EDIT_NS, 'actionChange.undo'), exact: true }).click();

    await expect(jsonInput).toHaveValue(incomplete);
    await expect(jsonInput).toHaveAttribute('aria-invalid', 'true');
    await configPage.rules.getByRole('tab', { name: translate(RULE_PANEL_NS, 'tab.form') }).click();
    await expect(configPage.ruleAction.getByText(route, { exact: true })).toBeVisible();
    await expect(configPage.ruleOutbound.getByText('direct', { exact: true })).toBeVisible();
    await expect(applyBar.dirty).toBeHidden();
  }
);

for (const theme of ['light', 'dark'] as const) {
  test(
    `the inline rule link to the whole config meets AA text contrast in the ${theme} theme`,
    { tag: E2E_TAG.Mock },
    async ({ page, configPage }) => {
      await page.setViewportSize(PHONE);
      await page.addInitScript({ content: FOCUS_METER });
      await page.addInitScript((value) => {
        localStorage.setItem('theme', value);
      }, theme);
      await configPage.goto();
      await configPage.openRule(RULE.title, RULE.index);
      await expect(page.locator('html')).toHaveCSS('color-scheme', theme);

      const editor = configPage.rules.getByRole('region', { name: RULE.title });
      const link = editor.getByRole('link', { name: translate(RULE_PANEL_NS, 'openInRaw') });

      expect(await link.evaluate(measureTextContrast)).toBeGreaterThanOrEqual(TEXT_CONTRAST_AA);
      await expect(link).toHaveCSS('text-decoration-line', 'underline');

      await link.hover();
      expect(await link.evaluate(measureTextContrast)).toBeGreaterThanOrEqual(TEXT_CONTRAST_AA);
    }
  );
}

test(
  'inline rule editor preserves invalid JSON, validation state, and ViewTransitions across keyboard tab switches',
  { tag: E2E_TAG.Mock },
  async ({ page, configPage, applyBar }) => {
    let applyCalls = 0;

    await page.route('**/api/config/apply', async (route) => {
      applyCalls += 1;
      await route.continue();
    });

    await page.setViewportSize(DESKTOP);
    await page.emulateMedia({ reducedMotion: 'no-preference' });
    await page.addInitScript(RECORD_VT_SCRIPT);
    await configPage.goto();

    await configPage.openRule(RULE.title, RULE.index);

    const editor = configPage.rules.getByRole('region', { name: RULE.title });
    const formTab = editor.getByRole('tab', { name: translate(RULE_PANEL_NS, 'tab.form') });
    const jsonTab = editor.getByRole('tab', { name: 'JSON' });
    const jsonLabel = translate(RULE_RAW_NS, 'editor.label', { index: RULE.index });

    await test.step('switches to JSON via keyboard and triggers a local ViewTransition', async () => {
      await formTab.focus();
      await page.keyboard.press('ArrowRight');
      await expect(jsonTab).toBeFocused();
      await page.keyboard.press('Enter');

      await expect(jsonTab).toHaveAttribute('aria-selected', 'true');
      await expect(editor.getByRole('textbox', { name: jsonLabel })).toBeVisible();
    });

    await test.step('retains invalid JSON and its validation association across Form and JSON switches without Apply', async () => {
      const jsonInput = editor.getByRole('textbox', { name: jsonLabel });

      await jsonInput.fill('{ "domain": ');
      await expect(jsonInput).toHaveAttribute('aria-invalid', 'true');
      await expect(jsonInput).toHaveAccessibleDescription(/Not written to the draft/);
      await expect(applyBar.dirty).toBeHidden();

      await jsonTab.focus();
      await page.keyboard.press('ArrowLeft');
      await page.keyboard.press('Enter');
      await expect(formTab).toHaveAttribute('aria-selected', 'true');
      await expect(configPage.ruleName).toBeVisible();

      await formTab.focus();
      await page.keyboard.press('ArrowRight');
      await page.keyboard.press('Enter');
      await expect(jsonTab).toHaveAttribute('aria-selected', 'true');

      await expect(jsonInput).toHaveValue('{ "domain": ');
      await expect(jsonInput).toHaveAttribute('aria-invalid', 'true');
      await expect(jsonInput).toHaveAccessibleDescription(/Not written to the draft/);
      expect(applyCalls).toBe(0);

      const vtSupported = await page.evaluate<boolean>("typeof Document.prototype.startViewTransition === 'function'");

      if (vtSupported) {
        await expect
          .poll(async () => page.evaluate<number>('window.__TAB_VT_CALLS__?.length ?? 0'))
          .toBeGreaterThanOrEqual(TAB_SWITCH_TRANSITIONS);
      }
    });
  }
);

test('repairing stale rule JSON preserves the intervening form edit', { tag: E2E_TAG.Mock }, async ({ configPage }) => {
  await configPage.page.setViewportSize(DESKTOP);
  await configPage.goto();
  await configPage.openRule(RULE.title, RULE.index);

  const editor = configPage.rules.getByRole('region', { name: /^192\.168\.1\.100\/32 →/ });
  const jsonTab = editor.getByRole('tab', { name: 'JSON' });
  const formTab = editor.getByRole('tab', { name: translate(RULE_PANEL_NS, 'tab.form') });
  const jsonInput = editor.getByRole('textbox', {
    name: translate(RULE_RAW_NS, 'editor.label', { index: RULE.index }),
  });
  const outbound = editor.getByRole('combobox', { name: translate(RULE_EDIT_NS, 'field.outbound.label') });
  const formOutbound = 'proxy';
  const editedTitle = RULE.title.replace('direct', formOutbound);
  const edited = configPage.editedRuleRow(editedTitle, RULE.index);
  const conflict = editor.getByRole('alert').filter({ hasText: translate(SHARED_NS, 'nodeEditor.conflict.title') });

  await test.step('change the outbound in Form while the JSON buffer contains an error', async () => {
    await jsonTab.click();
    const json = await jsonInput.inputValue();
    await jsonInput.fill(json.slice(0, -1));
    await expect(jsonInput).toHaveAttribute('aria-invalid', 'true');

    await formTab.click();
    await outbound.click();
    await configPage.page.getByRole('option', { name: formOutbound, exact: true }).click();
    await expect(edited).toBeVisible();

    await jsonTab.click();
    await revealJsonSecrets(editor, jsonInput);
    await expect(jsonInput).toHaveValue(json.slice(0, -1));
    await jsonInput.fill(json);
    await expect(conflict).toBeInViewport({ ratio: 1 });
  });

  await test.step('repairing the syntax leaves the new outbound in the draft', async () => {
    await formTab.click();
    await expect(edited).toBeVisible();
    await jsonTab.click();
    await conflict.getByRole('button', { name: translate(SHARED_NS, 'nodeEditor.conflict.useJson') }).click();
    await expect(conflict).toBeHidden();
    await expect(configPage.ruleRow(RULE.title, RULE.index)).toBeVisible();
    await formTab.click();
    await expect(outbound).toContainText('direct');
  });
});
