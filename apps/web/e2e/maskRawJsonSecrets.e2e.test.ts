import { CONFIG_APPLY_NS } from '../src/features/Config/ConfigApply/i18n/ConfigApply.namespace.generated.ts';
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
const BROKEN_PREFIX_LEN = 60;

for (const { width, height, phone } of VIEWPORTS) {
  test(
    `raw JSON masks secrets by default, filters search, reveals to edit, and preserves touch targets at ${String(width)} px`,
    { tag: E2E_TAG.Mock },
    async ({ page, sectionPage }) => {
      await page.setViewportSize({ width, height });
      await page.goto('/config/raw');

      const editorLabel = translate(CONFIG_RAW_EDITOR_NS, 'editor.label');
      const searchLabel = translate(CONFIG_RAW_EDITOR_NS, 'search.label');
      const showSecrets = translate(SHARED_NS, 'jsonMask.showSecrets');
      const hideSecrets = translate(SHARED_NS, 'jsonMask.hideSecrets');
      const textarea = page.getByRole('textbox', { name: editorLabel });
      const revealButton = page.getByRole('button', { name: showSecrets });

      await expect(textarea).toBeVisible();
      await expect(textarea).toHaveAttribute('readonly', '');
      await expect(revealButton).toBeVisible();

      if (phone) {
        const box = await revealButton.boundingBox();
        expect(box).not.toBeNull();
        expect(box?.height ?? 0).toBeGreaterThanOrEqual(MIN_TOUCH_TARGET);
      }

      const maskedValue = await textarea.inputValue();
      expect(maskedValue).toContain('••••••');
      expect(maskedValue).toContain('"public_key"');

      await test.step('searching for a hidden secret finds nothing while masked, then finds it after reveal', async () => {
        await revealButton.click();
        await expect(textarea).not.toHaveAttribute('readonly', '');
        const revealedValue = await textarea.inputValue();
        const uniqueSecret = 'unique-secret-e2e-token';
        const withUniqueSecret = revealedValue.replace(/"uuid":\s*"[^"]+"/, `"uuid": "${uniqueSecret}"`);
        await textarea.fill(withUniqueSecret);

        await page.getByRole('button', { name: hideSecrets }).click();
        await expect(textarea).toHaveAttribute('readonly', '');

        const searchInput = page.getByRole('textbox', { name: searchLabel });
        await searchInput.fill(uniqueSecret);
        await expect(page.getByText(translate(CONFIG_RAW_EDITOR_NS, 'search.emptyMasked'))).toBeVisible();

        await page.getByRole('button', { name: showSecrets }).click();
        await expect(
          page.getByText(translate(CONFIG_RAW_EDITOR_NS, 'search.position', { current: 1, total: 1 }))
        ).toBeVisible();
      });

      await test.step('per-entry outbound JSON opens masked and re-masks after switching to Form', async () => {
        await sectionPage.goto('outbounds');
        await sectionPage.openNode(NODE);
        const container = phone ? sectionPage.sheet(NODE) : sectionPage.panel(NODE);
        await expect(container).toBeVisible();

        const formTab = container.getByRole('tab', { name: translate(CONFIG_NODE_NS, 'tab.form') });
        const jsonTab = container.getByRole('tab', { name: 'JSON' });
        await jsonTab.click();
        await expect(jsonTab).toHaveAttribute('aria-selected', 'true');
        const entryTextarea = container.getByRole('textbox', {
          name: translate(CONFIG_NODE_NS, 'editor.label', { name: NODE }),
        });
        await expect(entryTextarea).toHaveAttribute('readonly', '');
        expect(await entryTextarea.inputValue()).toContain('••••••');

        await container.getByRole('button', { name: showSecrets }).click();
        await expect(entryTextarea).not.toHaveAttribute('readonly', '');

        await formTab.click();
        await expect(formTab).toHaveAttribute('aria-selected', 'true');
        await expect(entryTextarea).toBeHidden();
        await jsonTab.click();
        await expect(jsonTab).toHaveAttribute('aria-selected', 'true');
        await expect(entryTextarea).toHaveAttribute('readonly', '');
      });
    }
  );
}

test(
  'broken JSONC reloads masked fail-closed, pasted placeholder blocks Apply, and Apply diff toggles secrets while submitting exact bytes',
  { tag: E2E_TAG.Mock },
  async ({ page, applyBar }) => {
    await page.setViewportSize(DESKTOP);
    await page.goto('/config/raw');

    const editorLabel = translate(CONFIG_RAW_EDITOR_NS, 'editor.label');
    const showSecrets = translate(SHARED_NS, 'jsonMask.showSecrets');
    const hideSecrets = translate(SHARED_NS, 'jsonMask.hideSecrets');
    const textarea = page.getByRole('textbox', { name: editorLabel });

    await expect(textarea).toHaveAttribute('readonly', '');
    await page.getByRole('button', { name: showSecrets }).click();
    const original = await textarea.inputValue();

    await test.step('broken JSONC draft reloads fail-closed and restores verbatim on reveal', async () => {
      const broken = `${original.slice(0, BROKEN_PREFIX_LEN)}\n  "secret": "unclosed-secret-draft`;
      await textarea.fill(broken);
      await expect(page.getByRole('alert').filter({ hasText: /unclosed/i })).toBeVisible();

      await page.reload();
      await expect(textarea).toHaveAttribute('readonly', '');
      expect(await textarea.inputValue()).not.toContain('unclosed-secret-draft');
      await expect(page.getByText(translate(SHARED_NS, 'jsonMask.statusSyntaxError'))).toBeVisible();

      await page.getByRole('button', { name: showSecrets }).click();
      await expect(textarea).toHaveValue(broken);
    });

    await test.step('pasting a mask placeholder into a secret blocks Apply', async () => {
      const withPlaceholder = original.replace(/"uuid":\s*"[^"]+"/, '"uuid": "••••••"');
      await textarea.fill(withPlaceholder);
      await expect(page.getByRole('alert').filter({ hasText: '••••••' })).toBeVisible();

      await applyBar.apply();
      const dialog = applyBar.diff;
      await expect(dialog).toBeVisible();
      await expect(dialog).toContainText('••••••');
      await expect(
        dialog.getByRole('button', { name: translate(CONFIG_APPLY_NS, 'bar.apply'), exact: true })
      ).toBeDisabled();
      await dialog.getByRole('button', { name: translate(SHARED_NS, 'action.cancel') }).click();
      await expect(dialog).toBeHidden();
    });

    await test.step('Apply diff masks secrets by default, reveals on toggle, resets on close, and posts exact unmasked bytes', async () => {
      const updatedUuid = '22222222-3333-4444-5555-666666666666';
      const edited = original.replace(/"uuid":\s*"[^"]+"/, `"uuid": "${updatedUuid}"`);
      await textarea.fill(edited);

      let postedBody = '';
      page.on('request', (request) => {
        if (request.url().endsWith('/api/apply') && request.method() === 'POST') {
          postedBody = request.postData() ?? '';
        }
      });

      await applyBar.apply();
      const dialog = applyBar.diff;
      await expect(dialog).toBeVisible();

      const diffToggle = dialog.getByRole('button', { name: /Text of the changes|Текст изменений/ });
      if (await diffToggle.isVisible()) {
        await diffToggle.click();
      }

      const table = dialog.getByRole('table');
      await expect(table).toBeVisible();
      await expect(table).not.toContainText(updatedUuid);
      await expect(table).toContainText('••••••');

      await dialog.getByRole('button', { name: showSecrets }).click();
      await expect(table).toContainText(updatedUuid);
      await dialog.getByRole('button', { name: hideSecrets }).click();
      await expect(table).not.toContainText(updatedUuid);

      await applyBar.confirmDiff();
      await expect(applyBar.keepButton).toBeVisible();
      expect(postedBody).toContain(updatedUuid);
      expect(postedBody).not.toContain('••••••');
      await applyBar.keep();
      await expect(applyBar.confirmed).toBeVisible();
    });

    await test.step('no horizontal overflow at 320 px narrow stress viewport', async () => {
      await page.setViewportSize(NARROW_STRESS);
      expect(await page.evaluate<number>(PAGE_WIDTH)).toBeLessThanOrEqual(NARROW_STRESS.width);
    });
  }
);
