import { AUTH_LOGIN_NS } from '../src/features/Auth/AuthLogin/i18n/AuthLogin.namespace.generated.ts';
import { AUTH_LOGOUT_NS } from '../src/features/Auth/AuthLogout/i18n/AuthLogout.namespace.generated.ts';
import { SHARED_NS } from '../src/shared/i18n/Shared.namespace.generated.ts';
import { CONFIG_NODE_NS } from '../src/widgets/Config/ConfigNode/i18n/ConfigNode.namespace.generated.ts';
import { CONFIG_RAW_EDITOR_NS } from '../src/widgets/Config/ConfigRawEditor/i18n/ConfigRawEditor.namespace.generated.ts';
import { E2E_TAG, expect, test, translate } from './fixtures/index.ts';

const DESKTOP = { width: 1280, height: 800, phone: false } as const;
const PHONE = { width: 375, height: 812, phone: true } as const;
const NARROW_STRESS = { width: 320, height: 812 } as const;
const VIEWPORTS = [DESKTOP, PHONE] as const;
const NODE = 'node-a-vless-reality';
const PAGE_WIDTH = 'document.documentElement.scrollWidth';
const MIN_TOUCH_TARGET = 44;

declare const localStorage: {
  getItem: (key: string) => string | null;
  setItem: (key: string, value: string) => void;
};

function setInitPrefs(prefs: { theme?: string; language?: string }) {
  if (prefs.theme !== undefined) {
    localStorage.setItem('theme', prefs.theme);
  }

  if (prefs.language !== undefined) {
    localStorage.setItem('metabox.language', prefs.language);
  }
}

for (const { width, height, phone } of VIEWPORTS) {
  test(
    `raw JSON indent switches without rewriting untouched lines, applies to Enter/Tab/Shift+Tab, syncs with per-entry JSON, and survives reload at ${String(width)} px`,
    { tag: E2E_TAG.Mock },
    async ({ page, sectionPage, applyBar }) => {
      await page.setViewportSize({ width, height });
      await page.goto('/config/raw');

      const indentLabel = translate(SHARED_NS, 'jsonTextarea.indent.label');
      const editorLabel = translate(CONFIG_RAW_EDITOR_NS, 'editor.label');
      const select = page.getByRole('combobox', { name: indentLabel });
      const textarea = page.getByRole('textbox', { name: editorLabel });

      await expect(select).toBeVisible();
      await expect(select).toContainText('Auto (2 spaces)');

      const originalText = await textarea.inputValue();

      await test.step('switching indent mode leaves untouched lines unchanged and keeps config clean', async () => {
        await select.click();
        await page.getByRole('option', { name: '4 spaces' }).click();

        await expect(select).toContainText('4 spaces');
        await expect(textarea).toHaveValue(originalText);
        if (!phone) {
          await expect(applyBar.dirty).toBeHidden();
        }
      });

      await test.step('Enter, Tab, and Shift+Tab use the chosen unit on edited lines', async () => {
        await page.getByRole('button', { name: translate(SHARED_NS, 'jsonMask.showSecrets') }).click();
        const revealedOriginal = await textarea.inputValue();

        await textarea.fill('{}');
        await textarea.focus();
        await page.keyboard.press('ArrowLeft');
        await page.keyboard.press('Enter');
        await expect(textarea).toHaveValue('{\n    \n}');

        await page.keyboard.press('Tab');
        await expect(textarea).toHaveValue('{\n        \n}');

        await page.keyboard.press('Shift+Tab');
        await expect(textarea).toHaveValue('{\n    \n}');

        await textarea.fill(revealedOriginal);
        await expect(textarea).toHaveValue(revealedOriginal);
      });

      await test.step('per-entry raw JSON reflects the shared mode and syncs back to whole-config JSON', async () => {
        await sectionPage.goto('outbounds');
        await sectionPage.openNode(NODE);

        const container = phone ? sectionPage.sheet(NODE) : sectionPage.panel(NODE);

        await expect(container).toBeVisible();
        await container.getByRole('tab', { name: 'JSON' }).click();

        const entrySelect = container.getByRole('combobox', { name: indentLabel });
        const entryTextarea = container.getByRole('textbox', {
          name: translate(CONFIG_NODE_NS, 'editor.label', { name: NODE }),
        });

        await expect(entrySelect).toContainText('4 spaces');
        const entryBefore = await entryTextarea.inputValue();

        await entrySelect.click();
        await page.getByRole('option', { name: 'Tab' }).click();

        await expect(entrySelect).toContainText('Tab');
        await expect(entryTextarea).toHaveValue(entryBefore);

        await page.goto('/config/raw');
        await expect(select).toContainText('Tab');

        await page.reload();
        await expect(select).toContainText('Tab');
      });
    }
  );
}

test(
  'indent preference persists across sign-out and sign-in while config draft is cleared',
  { tag: E2E_TAG.Mock },
  async ({ page, settingsPage }) => {
    await page.setViewportSize(DESKTOP);
    await settingsPage.goto();
    await settingsPage.setFirstPassword('correct horse');
    await expect(settingsPage.sessions).toBeVisible();

    await page.getByRole('link', { name: translate(SHARED_NS, 'section.config'), exact: true }).click();
    await page.getByRole('tab', { name: 'JSON' }).click();

    const indentLabel = translate(SHARED_NS, 'jsonTextarea.indent.label');
    const editorLabel = translate(CONFIG_RAW_EDITOR_NS, 'editor.label');
    const select = page.getByRole('combobox', { name: indentLabel });
    const textarea = page.getByRole('textbox', { name: editorLabel });

    await select.click();
    await page.getByRole('option', { name: '4 spaces' }).click();
    await expect(select).toContainText('4 spaces');

    await page.getByRole('button', { name: translate(SHARED_NS, 'jsonMask.showSecrets') }).click();
    await textarea.fill('{\n    "log": { "level": "debug" }\n}');
    await expect(textarea).toHaveValue('{\n    "log": { "level": "debug" }\n}');

    await page.getByRole('button', { name: translate(AUTH_LOGOUT_NS, 'label') }).click();

    await expect(page.getByRole('button', { name: translate(AUTH_LOGIN_NS, 'submit') })).toBeVisible();
    await page.getByLabel(translate(AUTH_LOGIN_NS, 'field.password')).fill('correct horse');
    await page.getByRole('button', { name: translate(AUTH_LOGIN_NS, 'submit') }).click();

    await page.getByRole('link', { name: translate(SHARED_NS, 'section.config'), exact: true }).click();
    await page.getByRole('tab', { name: 'JSON' }).click();
    await expect(select).toContainText('4 spaces');
    expect(await page.evaluate(() => localStorage.getItem('metabox.rawEditor.indent'))).toBe('4');
    expect(await page.evaluate(() => localStorage.getItem('metabox.config.draft'))).toBeNull();
  }
);

test(
  'toolbar stays within 320 px at 200% text resize in Russian, light theme, and forced colors',
  { tag: E2E_TAG.Mock },
  async ({ page }) => {
    await page.setViewportSize(NARROW_STRESS);
    await page.emulateMedia({ forcedColors: 'active' });
    await page.addInitScript(setInitPrefs, { theme: 'light', language: 'ru' });

    await page.goto('/config/raw');
    await page.addStyleTag({ content: 'html { font-size: 200% !important; }' });

    const select = page.getByRole('combobox', { name: 'Отступ' });
    const search = page.getByLabel('Поиск по тексту конфига');

    await expect(select).toBeVisible();
    await expect(select).toContainText('Авто (2 пробела)');

    await search.fill('tag');
    await expect(page.getByText(/1 из \d+/)).toBeVisible();

    const box = await select.boundingBox();

    expect(box).not.toBeNull();
    expect(box?.height ?? 0).toBeGreaterThanOrEqual(MIN_TOUCH_TARGET);
    expect(await page.evaluate<number>(PAGE_WIDTH)).toBeLessThanOrEqual(NARROW_STRESS.width);
  }
);
