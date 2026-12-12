import { SHARED_NS } from '../src/shared/i18n/Shared.namespace.generated.ts';
import { CONFIG_NODE_NS } from '../src/widgets/Config/ConfigNode/i18n/ConfigNode.namespace.generated.ts';
import { E2E_TAG, expect, test, translate } from './fixtures/index.ts';
import { revealJsonSecrets } from './lib/rawSecrets.ts';

const NODE = 'node-a-vless-reality';
const DESKTOP = { width: 1440, height: 900, phone: false } as const;
const PHONE = { width: 375, height: 812, phone: true } as const;
const VIEWPORTS = [DESKTOP, PHONE] as const;
const THEMES = ['dark', 'light'] as const;
const REDUCED_MOTIONS = ['no-preference', 'reduce'] as const;
const MIN_TAB_TRANSITIONS = 2;
const JSON_INDENT = 2;

const RECORD_VT_SCRIPT = `
  (() => {
    const recorded = [];
    Object.defineProperty(window, '__NODE_TAB_VT_CALLS__', { value: recorded, configurable: true });
    const original = Document.prototype.startViewTransition;
    if (typeof original !== 'function') return;
    Document.prototype.startViewTransition = function startViewTransition(arg) {
      const types = arg && typeof arg === 'object' && Array.isArray(arg.types) ? arg.types.map(String) : [];
      recorded.push({ types });
      return original.call(this, arg);
    };
  })();
`;

declare const localStorage: { setItem: (key: string, value: string) => void };

function saveTheme(value: string) {
  localStorage.setItem('theme', value);
}

for (const { width, height, phone } of VIEWPORTS) {
  for (const theme of THEMES) {
    for (const reducedMotion of REDUCED_MOTIONS) {
      test(
        `node panel Form/JSON tabs sync draft, retain invalid JSON, support keyboard and respect ${reducedMotion} at ${String(width)} px in ${theme} theme`,
        { tag: E2E_TAG.Mock },
        async ({ page, sectionPage, applyBar }) => {
          let applyCalls = 0;

          await page.route('**/api/config/apply', async (route) => {
            applyCalls += 1;
            await route.continue();
          });

          await page.setViewportSize({ width, height });
          await page.emulateMedia({ reducedMotion });
          await page.addInitScript(saveTheme, theme);
          await page.addInitScript(RECORD_VT_SCRIPT);

          await sectionPage.goto('outbounds');
          await expect(page.locator('html')).toHaveCSS('color-scheme', theme);

          await sectionPage.openNode(NODE);

          const container = phone ? sectionPage.sheet(NODE) : sectionPage.panel(NODE);

          await expect(container).toBeVisible();

          const formTab = container.getByRole('tab', { name: translate(CONFIG_NODE_NS, 'tab.form') });
          const jsonTab = container.getByRole('tab', { name: 'JSON' });
          const jsonLabel = translate(CONFIG_NODE_NS, 'editor.label', { name: NODE });
          const serverInput = container.getByRole('textbox', {
            name: 'Server address',
            exact: true,
          });
          const jsonInput = container.getByRole('textbox', { name: jsonLabel });

          await test.step('retains invalid JSON and validation association across tab switches without premature Apply', async () => {
            await formTab.focus();
            await page.keyboard.press('ArrowRight');
            await expect(jsonTab).toBeFocused();
            await page.keyboard.press('Enter');

            await expect(jsonTab).toHaveAttribute('aria-selected', 'true');
            await revealJsonSecrets(container, jsonInput);

            await jsonInput.fill('{ "type": "vless", ');
            await expect(jsonInput).toHaveAttribute('aria-invalid', 'true');
            await expect(jsonInput).toHaveAccessibleDescription(/Not written to the draft/);
            if (!phone) {
              await expect(applyBar.dirty).toBeHidden();
            }

            await jsonTab.focus();
            await page.keyboard.press('ArrowLeft');
            await expect(formTab).toBeFocused();
            await page.keyboard.press('Enter');

            await expect(formTab).toHaveAttribute('aria-selected', 'true');
            await expect(serverInput).toBeVisible();

            await formTab.focus();
            await page.keyboard.press('ArrowRight');
            await page.keyboard.press('Enter');
            await revealJsonSecrets(container, jsonInput);

            await expect(jsonInput).toHaveValue('{ "type": "vless", ');
            await expect(jsonInput).toHaveAttribute('aria-invalid', 'true');
            await expect(jsonInput).toHaveAccessibleDescription(/Not written to the draft/);
            expect(applyCalls).toBe(0);
          });

          await test.step('syncs valid edits between JSON and Form over the draft without horizontal overflow', async () => {
            await jsonInput.fill(
              JSON.stringify(
                {
                  type: 'vless',
                  tag: NODE,
                  server: 'synced-json.example',
                  server_port: 443,
                  uuid: '00000000-0000-0000-0000-000000000001',
                },
                null,
                JSON_INDENT
              )
            );

            await expect(jsonInput).not.toHaveAttribute('aria-invalid', 'true');
            await expect(container.getByText('synced-json.example:443', { exact: true })).toBeVisible();
            if (!phone) {
              await expect(applyBar.dirty).toBeVisible();
            }

            await formTab.click();
            await expect(serverInput).toHaveValue('synced-json.example');

            await serverInput.fill('synced-form.example');
            await serverInput.blur();

            await jsonTab.click();
            await expect(jsonInput).toHaveValue(/synced-form\.example/);
            expect(applyCalls).toBe(0);

            expect(await page.evaluate<number>('document.documentElement.scrollWidth')).toBeLessThanOrEqual(width);

            const vtSupported = await page.evaluate<boolean>(
              "typeof Document.prototype.startViewTransition === 'function'"
            );

            if (vtSupported && reducedMotion === 'no-preference') {
              await expect
                .poll(async () => page.evaluate<number>('window.__NODE_TAB_VT_CALLS__?.length ?? 0'))
                .toBeGreaterThanOrEqual(MIN_TAB_TRANSITIONS);
            }

            await container.getByRole('button', { name: translate(SHARED_NS, 'action.closePanel') }).click();
            await expect(container).toBeHidden();
            await expect(applyBar.dirty).toBeVisible();
          });
        }
      );
    }
  }
}

test(
  'repairing stale node JSON preserves the intervening form edit',
  { tag: E2E_TAG.Mock },
  async ({ sectionPage }) => {
    await sectionPage.page.setViewportSize(PHONE);
    await sectionPage.goto('outbounds');
    await sectionPage.openNode(NODE);

    const editor = sectionPage.sheet(NODE);
    const jsonTab = editor.getByRole('tab', { name: 'JSON' });
    const formTab = editor.getByRole('tab', { name: translate(CONFIG_NODE_NS, 'tab.form') });
    const jsonInput = editor.getByRole('textbox', { name: translate(CONFIG_NODE_NS, 'editor.label', { name: NODE }) });
    const server = editor.getByRole('textbox', { name: 'Server address', exact: true });
    const formServer = 'changed-in-form.example';
    const jsonServer = 'changed-in-json.example';
    const latestServer = 'latest-form-edit.example';
    const originalServer = await server.inputValue();
    await jsonTab.click();
    await revealJsonSecrets(editor, jsonInput);
    const originalJson = await jsonInput.inputValue();
    const jsonCandidate = originalJson.replace(originalServer, jsonServer);
    const conflict = editor.getByRole('alert').filter({ hasText: translate(SHARED_NS, 'nodeEditor.conflict.title') });

    await test.step('edit the form while the JSON buffer contains an error', async () => {
      await jsonInput.fill(jsonCandidate.slice(0, -1));
      await expect(jsonInput).toHaveAttribute('aria-invalid', 'true');

      await formTab.click();
      await server.fill(formServer);
      await server.blur();
      await expect(server).toHaveValue(formServer);

      await jsonTab.click();
      await revealJsonSecrets(editor, jsonInput);
      await expect(jsonInput).toHaveValue(jsonCandidate.slice(0, -1));
      await jsonInput.fill(jsonCandidate);
      await expect(conflict).toBeInViewport({ ratio: 1 });
    });

    await test.step('repairing the syntax leaves the form edit in the draft', async () => {
      await formTab.click();
      await expect(server).toHaveValue(formServer);
      await server.fill(latestServer);
      await server.blur();
      await jsonTab.click();
      await revealJsonSecrets(editor, jsonInput);
      await expect(jsonInput).toHaveValue(jsonCandidate);
      expect(await sectionPage.page.evaluate<number>('document.documentElement.scrollWidth')).toBeLessThanOrEqual(
        PHONE.width
      );
      const keep = conflict.getByRole('button', { name: translate(SHARED_NS, 'nodeEditor.conflict.keepDraft') });
      await jsonInput.focus();
      await jsonInput.press('Escape');
      await jsonInput.press('Tab');
      await expect(keep).toBeFocused();
      await keep.press('Enter');
      await expect(conflict).toBeHidden();
      await expect(jsonInput).toBeFocused();
      await revealJsonSecrets(editor, jsonInput);
      await expect(jsonInput).toHaveValue(originalJson.replace(originalServer, latestServer));
    });
  }
);

test(
  'replacing with JSON keeps focus when the new service type has no form',
  { tag: E2E_TAG.Mock },
  async ({ sectionPage, simpleRoutesPage }) => {
    const api = { type: 'api', tag: 'example-api', listen: '127.0.0.1', listen_port: 9091 };
    const rawOnly = { type: 'resolved', tag: api.tag };
    const nextPort = 9092;
    await sectionPage.page.setViewportSize(DESKTOP);
    await simpleRoutesPage.mockConfig({ services: [api] });
    await sectionPage.goto('services');
    await sectionPage.openNode(api.tag);

    const panel = sectionPage.panel(api.tag);
    const form = panel.getByRole('tab', { name: translate(CONFIG_NODE_NS, 'tab.form') });
    const json = panel.getByRole('tab', { name: 'JSON' });
    const input = panel.getByRole('textbox', { name: translate(CONFIG_NODE_NS, 'editor.label', { name: api.tag }) });

    await json.click();
    const candidate = JSON.stringify(rawOnly, null, JSON_INDENT);
    await input.fill(candidate.slice(0, -1));
    await form.click();
    const port = panel.getByRole('spinbutton', { name: 'Listen port' });
    await port.fill(String(nextPort));
    await port.blur();

    await json.click();
    await revealJsonSecrets(panel, input);
    await input.fill(candidate);
    await panel.getByRole('button', { name: translate(SHARED_NS, 'nodeEditor.conflict.useJson') }).click();
    await expect(form).toBeHidden();
    await expect(input).toHaveValue(candidate);
    await expect(input).toBeFocused();
  }
);
