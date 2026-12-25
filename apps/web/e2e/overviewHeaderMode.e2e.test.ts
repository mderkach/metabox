import { SHARED_NS } from '../src/shared/i18n/Shared.namespace.generated.ts';
import { APP_SIDEBAR_NS } from '../src/widgets/AppSidebar/i18n/AppSidebar.namespace.generated.ts';
import { E2E_TAG, expect, test, translate } from './fixtures/index.ts';

const DESKTOP = { width: 1440, height: 900 };
const SERVER_LINK = 'vless://01234567-89ab-4cde-8123-456789abcdef@server.example.invalid:443#mode-test-server';

function saveTheme(theme: string) {
  localStorage.setItem('theme', theme);
}

test(
  'Overview header mode switch, undo toast, and shell banner stay consistent across Overview, Routes and Connections',
  { tag: E2E_TAG.Mock },
  async ({ page, overviewPage, simpleRoutesPage, applyBar }) => {
    const modePatches: unknown[] = [];
    page.on('request', (request) => {
      if (request.method() === 'PATCH' && new URL(request.url()).pathname === '/api/clash/configs') {
        modePatches.push(request.postDataJSON());
      }
    });

    await page.setViewportSize(DESKTOP);
    await page.addInitScript(saveTheme, 'dark');
    await overviewPage.goto();

    await test.step('switching modes distinguishes undo of the last switch from returning to the default', async () => {
      const globalLabel = translate(SHARED_NS, 'clashMode.allProxy', { outbound: 'proxy' });
      const directLabel = translate(SHARED_NS, 'clashMode.allDirect');

      await overviewPage.routingMode.click();
      await page.getByRole('option', { name: globalLabel, exact: true }).click();
      await expect(overviewPage.routingMode).toContainText(globalLabel);
      await expect(applyBar.dirty).toBeHidden();

      await overviewPage.routingMode.click();
      await page.getByRole('option', { name: directLabel, exact: true }).click();
      await expect(overviewPage.routingMode).toContainText(directLabel);
      expect(modePatches).toEqual([{ mode: 'Global' }, { mode: 'Direct' }]);

      const undo = page.getByRole('button', { name: translate(SHARED_NS, 'clashMode.undo'), exact: true });
      await expect(undo).toBeVisible();
      await undo.click();

      await expect(overviewPage.routingMode).toContainText(globalLabel);
      await expect.poll(() => modePatches).toEqual([{ mode: 'Global' }, { mode: 'Direct' }, { mode: 'Global' }]);
      await expect(
        page.getByRole('button', { name: translate(SHARED_NS, 'clashMode.banner.restoreRules'), exact: true })
      ).toBeVisible();
    });

    await test.step('the active mode and shell banner persist across Routes and Connections until default is restored', async () => {
      const directLabel = translate(SHARED_NS, 'clashMode.allDirect');
      const rulesLabel = translate(SHARED_NS, 'clashMode.rule');
      const restoreRules = page.getByRole('button', {
        name: translate(SHARED_NS, 'clashMode.banner.restoreRules'),
        exact: true,
      });

      await overviewPage.routingMode.click();
      await page.getByRole('option', { name: directLabel, exact: true }).click();
      await expect(overviewPage.routingMode).toContainText(directLabel);
      await expect(page.getByText(translate(SHARED_NS, 'clashMode.banner.direct'))).toBeVisible();

      const nav = page.getByRole('navigation', { name: translate(APP_SIDEBAR_NS, 'nav.label') });
      await nav.getByRole('link', { name: translate(SHARED_NS, 'section.config'), exact: true }).click();
      await expect(simpleRoutesPage.routingMode).toContainText(directLabel);
      await expect(restoreRules).toBeVisible();
      await expect(applyBar.dirty).toBeHidden();

      await nav.getByRole('link', { name: translate(SHARED_NS, 'section.connections'), exact: true }).click();
      await expect(page).toHaveURL('/connections');
      await expect(restoreRules).toBeVisible();

      await restoreRules.click();
      await expect(restoreRules).toBeHidden();

      await nav.getByRole('link', { name: translate(SHARED_NS, 'section.overview'), exact: true }).click();
      await expect(overviewPage.routingMode).toContainText(rulesLabel);
    });
  }
);

test(
  'Routes switches mode without touching a draft and updates Overview',
  { tag: E2E_TAG.Mock },
  async ({ page, overviewPage, simpleRoutesPage, applyBar }) => {
    await page.setViewportSize(DESKTOP);
    await page.addInitScript(saveTheme, 'light');
    await simpleRoutesPage.goto('direct');

    await simpleRoutesPage.addFromOutbounds.click();
    await simpleRoutesPage.stageServer(SERVER_LINK);
    await expect(applyBar.dirty).toBeVisible();

    const directLabel = translate(SHARED_NS, 'clashMode.allDirect');
    await simpleRoutesPage.routingMode.click();
    await page.getByRole('option', { name: directLabel, exact: true }).click();
    await expect(simpleRoutesPage.routingMode).toContainText(directLabel);
    await expect(applyBar.dirty).toBeVisible();

    const nav = page.getByRole('navigation', { name: translate(APP_SIDEBAR_NS, 'nav.label') });
    await nav.getByRole('link', { name: translate(SHARED_NS, 'section.overview'), exact: true }).click();
    await expect(overviewPage.routingMode).toContainText(directLabel);
    await expect(applyBar.dirty).toBeVisible();
  }
);
