import { CONFIG_NODE_FORM_NS } from '../src/features/Config/ConfigNodeForm/i18n/ConfigNodeForm.namespace.generated.ts';
import { CONFIG_NODE_NS } from '../src/widgets/Config/ConfigNode/i18n/ConfigNode.namespace.generated.ts';
import { E2E_TAG, expect, test, translate } from './fixtures/index.ts';
import { revealJsonSecrets } from './lib/rawSecrets.ts';

const NODE = 'node-a-vless-reality';
// The longest enum list of the mock VLESS node: its last value is wider than a phone sheet allows in one row.
const ENUM_LIST = 'Curve preferences';
const SHEET_WIDTH = { Small: 375, Common: 400, Tablet: 768 } as const;
const PHONE_HEIGHT = 812;
const FOCUS_INSIDE_DIALOG = 'Boolean(document.activeElement?.closest(\'[role="dialog"]\'))';

for (const width of Object.values(SHEET_WIDTH)) {
  for (const theme of ['dark', 'light'] as const) {
    test(
      `the node panel opens as a sheet that holds the form at ${String(width)} px, ${theme} theme`,
      { tag: E2E_TAG.Mock },
      async ({ page, sectionPage }) => {
        await page.setViewportSize({ width, height: PHONE_HEIGHT });
        await page.addInitScript((value) => {
          localStorage.setItem('theme', value);
        }, theme);
        await sectionPage.goto('outbounds');

        const opener = page.getByRole('button', { name: NODE, exact: true });
        const sheet = sectionPage.sheet(NODE);
        const heading = sheet.getByRole('heading', { name: NODE, exact: true });

        await test.step('the node opens in a bottom sheet without widening the page', async () => {
          await opener.press('Enter');

          await expect(heading).toBeFocused();
          await expect(page.locator('html')).toHaveCSS('color-scheme', theme);
          expect(await page.evaluate<number>('document.documentElement.scrollWidth')).toBeLessThanOrEqual(width);
        });

        await test.step('reverse Tab stays inside the sheet', async () => {
          await page.keyboard.press('Shift+Tab');
          await expect.poll(async () => page.evaluate<boolean>(FOCUS_INSIDE_DIALOG)).toBe(true);
        });

        await test.step('an enum list wraps inside the sheet', async () => {
          const sheetBox = await sheet.boundingBox();
          const values = sheet.getByRole('group', { name: ENUM_LIST, exact: true }).getByRole('button');
          const last = await values.last().boundingBox();

          expect(sheetBox).not.toBeNull();
          expect(last).not.toBeNull();
          expect((last?.x ?? 0) + (last?.width ?? 0)).toBeLessThanOrEqual((sheetBox?.x ?? 0) + (sheetBox?.width ?? 0));
        });

        await test.step('a required field cleared in the sheet is reported, and a new value is written', async () => {
          const server = sectionPage.serverAddressOnSheet(NODE);
          const required = sheet.getByText(translate(CONFIG_NODE_FORM_NS, 'error.required'));

          await server.fill('');
          await server.blur();
          await expect(required).toBeVisible();

          await server.fill('node-b.example.invalid');
          await server.blur();
          await expect(required).toBeHidden();
        });

        await test.step('short JSON keeps the sheet and its tabs in place', async () => {
          const formTab = sheet.getByRole('tab', { name: translate(CONFIG_NODE_NS, 'tab.form') });
          const jsonTab = sheet.getByRole('tab', { name: 'JSON' });
          const json = sheet.getByRole('textbox', {
            name: translate(CONFIG_NODE_NS, 'editor.label', { name: NODE }),
          });
          const compactNode = JSON.stringify({ type: 'vless', tag: NODE });

          async function readGeometry() {
            return Promise.all([sheet.boundingBox(), heading.boundingBox(), formTab.boundingBox()]);
          }

          await formTab.focus();
          const geometry = await readGeometry();

          await page.keyboard.press('ArrowRight');
          await page.keyboard.press('Enter');
          await revealJsonSecrets(sheet, json);
          await json.fill(compactNode);
          await expect(json).not.toHaveAttribute('aria-invalid', 'true');

          await expect.poll(readGeometry).toEqual(geometry);

          await jsonTab.focus();
          await page.keyboard.press('ArrowLeft');
          await page.keyboard.press('Enter');
          await expect(formTab).toBeFocused();
          await expect(formTab).toHaveAttribute('aria-selected', 'true');
          await expect(sectionPage.serverAddressOnSheet(NODE)).toHaveValue('');
          await expect.poll(readGeometry).toEqual(geometry);
        });

        await test.step('Escape closes the sheet and restores focus to the node row', async () => {
          await sectionPage.closePanel.press('Escape');

          await expect(sheet).toBeHidden();
          await expect(opener).toBeFocused();
        });
      }
    );
  }
}
