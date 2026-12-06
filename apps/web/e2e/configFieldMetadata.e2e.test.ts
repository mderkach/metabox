import { readFileSync } from 'node:fs';

import { CONFIG_APPLY_NS } from '../src/features/Config/ConfigApply/i18n/ConfigApply.namespace.generated.ts';
import { SHARED_NS } from '../src/shared/i18n/Shared.namespace.generated.ts';
import { CONFIG_NODE_NS } from '../src/widgets/Config/ConfigNode/i18n/ConfigNode.namespace.generated.ts';
import { E2E_TAG, expect, test, translate } from './fixtures/index.ts';

const LEGACY = 'legacy-hysteria';
const CURRENT = 'current-hysteria';
const LEGACY_CONFIG = readFileSync(new URL('./fixtures/deprecated-fields.json', import.meta.url), 'utf8');
const OLD_KEYS = ['recv_window_conn', 'disable_mtu_discovery'];
const EDITED_DIFF_LINES = 2;

test.beforeEach(async ({ page }) => {
  await page.route(
    (url) => url.pathname === '/mocks/browser.ts',
    async (route) => {
      const response = await route.fetch();
      const handler = `worker.use(http.get('/api/config', () => HttpResponse.text(${JSON.stringify(LEGACY_CONFIG)}, { headers: { ETag: '"deprecated-fields"' } } )));`;
      await route.fulfill({ response, body: `${await response.text()}\n${handler}` });
    }
  );
});

test(
  'configured legacy fields survive Form, JSON and the Apply diff',
  { tag: E2E_TAG.Mock },
  async ({ page, sectionPage, applyBar }) => {
    await page.setViewportSize({ width: 1440, height: 900 });
    await sectionPage.goto('outbounds');
    const deprecated = translate(SHARED_NS, 'configField.deprecated');

    await test.step('the current node shows no deprecated settings, even in advanced settings', async () => {
      await sectionPage.openNode(CURRENT);
      const panel = sectionPage.panel(CURRENT);

      await expect(panel.getByText(deprecated, { exact: true })).toHaveCount(0);
      await panel.getByRole('button', { name: /More options/ }).click();
      await expect(panel.getByText(deprecated, { exact: true })).toHaveCount(0);
      await sectionPage.closePanel.click();
    });

    await sectionPage.openNode(LEGACY);
    const panel = sectionPage.panel(LEGACY);

    await test.step('help shows the exact key and legacy status is visible with both falsy values', async () => {
      await expect(panel.getByText(deprecated, { exact: true })).toHaveCount(OLD_KEYS.length);
      const name = panel.getByRole('button', { name: translate(SHARED_NS, 'configField.help', { name: 'Name' }) });

      await name.scrollIntoViewIfNeeded();
      await name.press('Enter');
      const help = page.getByRole('dialog', { name: 'Name' });
      await expect(help.getByText(translate(SHARED_NS, 'configField.key'))).toBeVisible();
      await expect(help.getByText('tag', { exact: true })).toBeVisible();
      await page.keyboard.press('Escape');
      await expect(help).toBeHidden();
      await expect(name).toBeFocused();
    });

    await test.step('the adjacent port edit is the only change in the document and Apply diff', async () => {
      const port = panel.getByRole('spinbutton', { name: 'Port', exact: true });
      await port.fill('8443');
      await port.blur();
      await panel.getByRole('tab', { name: 'JSON' }).click();

      const editor = panel.getByRole('textbox', { name: translate(CONFIG_NODE_NS, 'editor.label', { name: LEGACY }) });
      await expect(editor).toHaveValue(/"server_port": 8443/);
      await expect(editor).toHaveValue(/"recv_window_conn": 0/);
      await expect(editor).toHaveValue(/"disable_mtu_discovery": false/);
      await panel.getByRole('tab', { name: translate(CONFIG_NODE_NS, 'tab.form') }).click();
      await expect(panel.getByText(deprecated, { exact: true })).toHaveCount(OLD_KEYS.length);
      await sectionPage.closePanel.click();

      await applyBar.apply();
      await applyBar.showChangesText(EDITED_DIFF_LINES);
      const diff = applyBar.diff.getByRole('table', { name: translate(CONFIG_APPLY_NS, 'diff.caption') });
      await expect(diff.getByRole('row', { name: /−.*"server_port": 443/ })).toBeVisible();
      await expect(diff.getByRole('row', { name: /\+.*"server_port": 8443/ })).toBeVisible();
      for (const key of OLD_KEYS) {
        await expect(diff.getByRole('row', { name: new RegExp(`[−+]\\s*"${key}"`) })).toHaveCount(0);
        await expect(diff.getByRole('row', { name: new RegExp(`"${key}"`) })).toBeVisible();
      }
    });
  }
);

test(
  'rule summary help exposes the schema key without opening the rule',
  { tag: E2E_TAG.Mock },
  async ({ page, configPage }) => {
    await page.setViewportSize({ width: 1440, height: 900 });
    await configPage.goto();
    const name = translate(SHARED_NS, 'matcher.domain_suffix');
    const button = page.getByRole('button', { name: translate(SHARED_NS, 'configField.help', { name }) });

    await test.step('the row shows the named condition and its value', async () => {
      await expect(page.getByText('example.test', { exact: true })).toBeVisible();
      await expect(page.getByText('domain_suffix', { exact: true })).toHaveCount(0);
    });

    await test.step('click opens only the field help and Escape restores the trigger', async () => {
      await button.click();
      const help = page.getByRole('dialog', { name });
      await expect(help.getByText('domain_suffix', { exact: true })).toBeVisible();
      await expect(page.getByRole('tab', { name: translate(CONFIG_NODE_NS, 'tab.form') })).toHaveCount(0);
      await page.keyboard.press('Escape');
      await expect(help).toBeHidden();
      await expect(button).toBeFocused();
    });
  }
);

test.describe('Russian field help on a narrow screen', () => {
  test.use({ locale: 'ru-RU' });

  test(
    'long legacy help stays inside the sheet, with the key and keyboard focus',
    { tag: E2E_TAG.Mock },
    async ({ page, sectionPage }) => {
      await page.setViewportSize({ width: 375, height: 812 });
      await sectionPage.goto('outbounds');
      await sectionPage.openNode(LEGACY);
      const sheet = sectionPage.sheet(LEGACY);
      const button = sheet.getByRole('button', { name: /Справка.*Окно приёма/ });

      await expect(sheet.getByText('recv_window_conn', { exact: true })).toHaveCount(0);
      await button.press('Space');
      const help = page.getByRole('dialog', { name: /Окно приёма/ });
      await expect(help.getByText('Ключ в JSON', { exact: true })).toBeVisible();
      await expect(help.getByText('recv_window_conn', { exact: true })).toBeVisible();
      await expect(help.getByText(/stream_receive_window/)).toBeVisible();
      await expect(help).toBeInViewport({ ratio: 1 });

      await page.keyboard.press('Escape');
      await expect(help).toBeHidden();
      await expect(button).toBeFocused();
    }
  );
});
