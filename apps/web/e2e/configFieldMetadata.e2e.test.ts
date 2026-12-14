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
      await expect(help.getByText('stream_receive_window', { exact: true })).toBeVisible();
      await expect(help.getByRole('button', { name: 'Перейти к полю «Stream receive window»' })).toBeVisible();
      await expect(help).toBeInViewport({ ratio: 1 });

      await page.keyboard.press('Escape');
      await expect(help).toBeHidden();
      await expect(button).toBeFocused();
    }
  );
});

const REPLACEMENT_CONFIG = `{
  "inbounds": [
    {
      "type": "tun",
      "tag": "legacy-tun",
      "gso": true
    }
  ],
  "outbounds": [
    { "type": "direct", "tag": "direct" },
    {
      "type": "hysteria",
      "tag": "legacy-hysteria",
      "server": "192.0.2.10",
      "server_port": 443,
      "recv_window_conn": 0,
      // keep neighbour comment
      "disable_mtu_discovery": false,
      "up_mbps": 20,
      "down_mbps": 50,
      "auth_str": "example",
      "tls": { "enabled": true, "server_name": "hysteria.example" }
    }
  ],
  "route": {
    "rule_set": [
      {
        "type": "remote",
        "tag": "legacy-rs",
        // keep rule-set comment
        "url": "https://example.test/legacy.srs",
        "download_detour": "direct"
      },
      {
        "type": "remote",
        "tag": "legacy-inline-rs",
        "url": "https://example.test/inline.srs",
        "download_detour": "direct",
        "http_client": { "detour": "direct", "connect_timeout": "5s" }
      }
    ],
    "rules": []
  },
  "experimental": {
    "cache_file": { "enabled": true }
  }
}`;

test.describe('deprecated field replacement navigation', () => {
  test.beforeEach(async ({ page }) => {
    await page.route(
      (url) => url.pathname === '/mocks/browser.ts',
      async (route) => {
        const response = await route.fetch();
        const handler = `worker.use(http.get('/api/config', () => HttpResponse.text(${JSON.stringify(REPLACEMENT_CONFIG)}, { headers: { ETag: '"replacement-nav"' } } )));`;
        await route.fulfill({ response, body: `${await response.text()}\n${handler}` });
      }
    );
  });

  test(
    'deprecated field help jumps to unset replacement inside collapsed Advanced and keeps edit and removal separate',
    { tag: E2E_TAG.Mock },
    async ({ page, sectionPage, applyBar }) => {
      await page.setViewportSize({ width: 1440, height: 900 });
      await sectionPage.goto('outbounds');
      await sectionPage.openNode(LEGACY);
      const panel = sectionPage.panel(LEGACY);

      const helpTrigger = panel.getByRole('button', {
        name: translate(SHARED_NS, 'configField.help', { name: 'Disable MTU discovery' }),
      });
      await helpTrigger.focus();
      await helpTrigger.press('Enter');

      const help = page.getByRole('dialog', { name: 'Disable MTU discovery' });
      await expect(help.getByText('disable_path_mtu_discovery', { exact: true })).toBeVisible();
      const action = help.getByRole('button', { name: 'Open Disable path mtu discovery' });
      await action.focus();
      await action.press('Enter');

      await expect(help).toBeHidden();
      const replacementSwitch = panel.getByRole('switch', { name: 'Disable path mtu discovery' });
      await expect(replacementSwitch).toBeVisible();
      await expect(replacementSwitch).toBeFocused();
      await expect(page.getByRole('button', { name: translate(CONFIG_APPLY_NS, 'bar.apply') })).toHaveCount(0);

      await replacementSwitch.click();
      await panel.getByRole('tab', { name: 'JSON' }).click();
      const editor = panel.getByRole('textbox', { name: translate(CONFIG_NODE_NS, 'editor.label', { name: LEGACY }) });
      await expect(editor).toHaveValue(/"disable_path_mtu_discovery": true/);
      await expect(editor).toHaveValue(/"disable_mtu_discovery": false/);

      await panel.getByRole('tab', { name: translate(CONFIG_NODE_NS, 'tab.form') }).click();
      await panel
        .getByRole('button', {
          name: translate(SHARED_NS, 'configField.removeNamed', { name: 'Disable MTU discovery' }),
        })
        .click();

      await panel.getByRole('tab', { name: 'JSON' }).click();
      await expect(editor).toHaveValue(/"disable_path_mtu_discovery": true/);
      await expect(editor).not.toHaveValue(/"disable_mtu_discovery"/);
      await sectionPage.closePanel.click();

      await applyBar.apply();
      await applyBar.showChangesText();
      const diff = applyBar.diff.getByRole('table', { name: translate(CONFIG_APPLY_NS, 'diff.caption') });
      await expect(diff.getByRole('row', { name: /−.*"disable_mtu_discovery": false/ })).toBeVisible();
      await expect(diff.getByRole('row', { name: /\+.*"disable_path_mtu_discovery": true/ })).toBeVisible();
      await expect(diff.getByRole('row', { name: /\/\/ keep neighbour comment/ })).toBeVisible();
    }
  );

  test(
    'deprecated field help without a single-entry target shows plain guidance without an action button',
    { tag: E2E_TAG.Mock },
    async ({ page, sectionPage }) => {
      await page.setViewportSize({ width: 1440, height: 900 });
      await sectionPage.goto('inbounds');
      await sectionPage.openNode('legacy-tun');
      const panel = sectionPage.panel('legacy-tun');

      await panel.getByRole('button', { name: translate(SHARED_NS, 'configField.help', { name: 'Gso' }) }).click();

      const help = page.getByRole('dialog', { name: 'Gso' });
      await expect(help.getByText('gso', { exact: true })).toBeVisible();
      await expect(help.getByRole('button', { name: /^Open / })).toHaveCount(0);
      await expect(help.getByRole('link')).toHaveCount(0);
    }
  );

  test(
    'remote rule-set download_detour help opens http_client in Form or JSON without modifying the draft',
    { tag: E2E_TAG.Mock },
    async ({ page }) => {
      await page.setViewportSize({ width: 1440, height: 900 });
      await page.goto('/config/rule-set');

      const unsetRow = page.getByRole('row', { name: /legacy-rs/ });
      await unsetRow.getByRole('button', { name: /Edit/ }).click();

      const unsetPanel = page.getByRole('complementary', { name: 'Rule set legacy-rs' });
      await unsetPanel
        .getByRole('button', { name: translate(SHARED_NS, 'configField.help', { name: 'Outbound for downloads' }) })
        .click();
      const unsetHelp = page.getByRole('dialog', { name: 'Outbound for downloads' });
      await expect(unsetHelp.getByText('http_client', { exact: true })).toBeVisible();
      await unsetHelp.getByRole('button', { name: 'Open HTTP client settings' }).click();

      await expect(unsetHelp).toBeHidden();
      const httpClientInput = unsetPanel.getByRole('combobox', { name: 'HTTP client' });
      await expect(httpClientInput).toBeVisible();
      await expect(httpClientInput).toBeFocused();
      await expect(page.getByRole('button', { name: translate(CONFIG_APPLY_NS, 'bar.apply') })).toHaveCount(0);

      await page.keyboard.press('Escape');
      await unsetPanel.getByRole('tab', { name: 'JSON' }).click();
      const unsetJsonEditor = unsetPanel.getByRole('textbox', { name: 'JSON of rule set legacy-rs' });
      await expect(unsetJsonEditor).toHaveValue(/"download_detour": "direct"/);
      await unsetPanel.getByRole('button', { name: translate(SHARED_NS, 'action.closePanel') }).click();

      const inlineRow = page.getByRole('row', { name: /legacy-inline-rs/ });
      await inlineRow.getByRole('button', { name: /Edit/ }).click();

      const inlinePanel = page.getByRole('complementary', { name: 'Rule set legacy-inline-rs' });
      await inlinePanel
        .getByRole('button', { name: translate(SHARED_NS, 'configField.help', { name: 'Outbound for downloads' }) })
        .click();
      const inlineHelp = page.getByRole('dialog', { name: 'Outbound for downloads' });
      await inlineHelp.getByRole('button', { name: 'Open HTTP client settings' }).click();

      await expect(inlineHelp).toBeHidden();
      await expect(inlinePanel.getByRole('tab', { name: 'JSON' })).toHaveAttribute('aria-selected', 'true');
      const jsonEditor = inlinePanel.getByRole('textbox', { name: 'JSON of rule set legacy-inline-rs' });
      await expect(jsonEditor).toBeFocused();
      const selected = await jsonEditor.evaluate(
        (element: { value: string; selectionStart: number; selectionEnd: number }) =>
          element.value.slice(element.selectionStart, element.selectionEnd)
      );
      expect(selected).toBe('"http_client"');
      await expect(page.getByRole('button', { name: translate(CONFIG_APPLY_NS, 'bar.apply') })).toHaveCount(0);
    }
  );
});
