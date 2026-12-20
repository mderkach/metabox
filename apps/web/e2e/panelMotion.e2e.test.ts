import type { Locator, Page } from '@playwright/test';

import { SHARED_NS } from '../src/shared/i18n/Shared.namespace.generated.ts';
import { APP_SIDEBAR_NS } from '../src/widgets/AppSidebar/i18n/AppSidebar.namespace.generated.ts';
import { CONFIG_RAW_EDITOR_NS } from '../src/widgets/Config/ConfigRawEditor/i18n/ConfigRawEditor.namespace.generated.ts';
import { CONFIG_TABS_NS } from '../src/widgets/Config/ConfigTabs/i18n/ConfigTabs.namespace.generated.ts';
import { E2E_TAG, expect, test, translate } from './fixtures/index.ts';

const MODULE = '/mocks/overviewStates.ts';
const VIEWPORT = { width: 1440, height: 900 };

interface RecordedTransition {
  types: string[];
}

declare const window: {
  __METABOX_TRANSITIONS__?: RecordedTransition[];
};

async function installNormalOverview(page: Page) {
  await page.addInitScript(() => {
    localStorage.setItem('theme', 'light');
  });
  await page.route(
    (url) => url.pathname === '/mocks/browser.ts',
    async (route) => {
      const response = await route.fetch();
      await route.fulfill({
        response,
        body: `${await response.text()}\nimport { overviewStateHandlers } from "${MODULE}";\nworker.use(...overviewStateHandlers("normal"));`,
      });
    }
  );
}

async function recordViewTransitions(page: Page) {
  await page.addInitScript(`
    (() => {
      const recorded = [];
      Object.defineProperty(window, '__METABOX_TRANSITIONS__', { value: recorded, configurable: true });
      const original = Document.prototype.startViewTransition;
      if (typeof original !== 'function') return;
      Document.prototype.startViewTransition = function startViewTransition(arg) {
        const types = arg && typeof arg === 'object' && Array.isArray(arg.types) ? arg.types.map(String) : [];
        recorded.push({ types });
        return original.call(this, arg);
      };
    })();
  `);
}

async function disableViewTransitionApi(page: Page) {
  await page.addInitScript(`
    Object.defineProperty(Document.prototype, 'startViewTransition', {
      value: undefined,
      configurable: true,
      writable: true,
    });
  `);
}

async function boundingBox(locator: Locator) {
  await expect(locator).toBeVisible();
  const box = await locator.boundingBox();
  if (box === null) throw new Error('Visible element has no bounds');

  return box;
}

test.describe('Panel cross-screen ViewTransition lifecycle', () => {
  test.use({ viewport: VIEWPORT, colorScheme: 'light' });

  test(
    'animates route transitions in both directions including browser history and keeps shell navigation geometry stable',
    { tag: E2E_TAG.Mock },
    async ({ page, overviewPage, simpleRoutesPage }) => {
      await page.emulateMedia({ reducedMotion: 'no-preference' });
      await recordViewTransitions(page);
      await installNormalOverview(page);
      await overviewPage.goto();
      await expect(overviewPage.verdict('verdict.ok')).toBeVisible();

      const nav = page.getByRole('navigation', { name: translate(APP_SIDEBAR_NS, 'nav.label') });
      const navBefore = await boundingBox(nav);

      await nav.getByRole('link', { name: translate(SHARED_NS, 'section.proxies'), exact: true }).click();
      await expect(page).toHaveURL('/proxies');
      await expect(
        page.getByRole('heading', { name: translate(SHARED_NS, 'section.proxies'), level: 1 })
      ).toBeVisible();
      expect(await boundingBox(nav)).toEqual(navBefore);

      await page.goBack();
      await expect(page).toHaveURL('/overview');
      await expect(overviewPage.verdict('verdict.ok')).toBeVisible();
      expect(await boundingBox(nav)).toEqual(navBefore);

      await page.goForward();
      await expect(page).toHaveURL('/proxies');
      await expect(
        page.getByRole('heading', { name: translate(SHARED_NS, 'section.proxies'), level: 1 })
      ).toBeVisible();
      expect(await boundingBox(nav)).toEqual(navBefore);

      await nav.getByRole('link', { name: translate(SHARED_NS, 'section.config'), exact: true }).click();
      await expect(page).toHaveURL('/config/simple');
      await expect(simpleRoutesPage.rules).toBeVisible();
      const views = page.getByRole('tablist', { name: translate(CONFIG_TABS_NS, 'views.label') });
      await views.getByRole('tab', { name: translate(CONFIG_TABS_NS, 'views.json'), exact: true }).click();
      await expect(page).toHaveURL('/config/raw');
      await expect(
        views.getByRole('tab', { name: translate(CONFIG_TABS_NS, 'views.json'), selected: true })
      ).toBeVisible();
      await expect(page.getByRole('textbox', { name: translate(CONFIG_RAW_EDITOR_NS, 'editor.label') })).toBeVisible();

      await nav.getByRole('link', { name: translate(SHARED_NS, 'section.overview'), exact: true }).click();
      await expect(page).toHaveURL('/overview');
      await expect(overviewPage.verdict('verdict.ok')).toBeVisible();

      await expect
        .poll(async () => page.evaluate(() => (window.__METABOX_TRANSITIONS__ ?? []).map((entry) => entry.types)))
        .toEqual([
          ['page-forward'],
          ['page-backward'],
          ['page-forward'],
          ['page-backward'],
          ['page-hold'],
          ['page-backward'],
        ]);
    }
  );

  test(
    'removes non-essential animation under prefers-reduced-motion while preserving navigation, state and focus',
    { tag: E2E_TAG.Mock },
    async ({ page, overviewPage }) => {
      await page.emulateMedia({ reducedMotion: 'reduce' });
      await installNormalOverview(page);
      await overviewPage.goto();
      await expect(overviewPage.verdict('verdict.ok')).toBeVisible();

      const nav = page.getByRole('navigation', { name: translate(APP_SIDEBAR_NS, 'nav.label') });

      await test.step('navigates forward and via browser history under reduced motion', async () => {
        await nav.getByRole('link', { name: translate(SHARED_NS, 'section.proxies'), exact: true }).click();
        await expect(page).toHaveURL('/proxies');
        await page.goBack();
        await expect(page).toHaveURL('/overview');
        await expect(overviewPage.verdict('verdict.ok')).toBeVisible();
        await page.goForward();
        await expect(page).toHaveURL('/proxies');
        await nav.getByRole('link', { name: translate(SHARED_NS, 'section.overview'), exact: true }).click();
        await expect(page).toHaveURL('/overview');
      });

      await test.step('suppresses notice and popover animations while keeping focus intact', async () => {
        const directLabel = translate(SHARED_NS, 'clashMode.allDirect');
        const restoreRules = page.getByRole('button', {
          name: translate(SHARED_NS, 'clashMode.banner.restoreRules'),
          exact: true,
        });
        await overviewPage.routingMode.click();
        await page.getByRole('option', { name: directLabel, exact: true }).click();
        await expect(restoreRules).toBeVisible();
        await expect(page.locator('[data-slot="panel-notice"]')).toHaveCSS('animation-name', 'none');

        await restoreRules.click();
        await expect(restoreRules).toBeHidden();
        await expect(overviewPage.routingMode).toBeFocused();

        await overviewPage.internetHelpTrigger.focus();
        await overviewPage.internetHelpTrigger.press('Enter');
        await expect(overviewPage.internetHelpPopover).toBeVisible();
        await expect(overviewPage.internetHelpPopover).toHaveCSS('animation-duration', '0s');
        await page.keyboard.press('Escape');
        await expect(overviewPage.internetHelpPopover).toBeHidden();
        await expect(overviewPage.internetHelpTrigger).toBeFocused();
      });
    }
  );

  test(
    'navigates in both directions and keeps controls usable without the View Transition API',
    { tag: E2E_TAG.Mock },
    async ({ page, overviewPage, simpleRoutesPage }) => {
      await page.emulateMedia({ reducedMotion: 'no-preference' });
      await disableViewTransitionApi(page);
      await installNormalOverview(page);
      await overviewPage.goto();
      await expect(overviewPage.verdict('verdict.ok')).toBeVisible();
      expect(await page.evaluate<string>('typeof document.startViewTransition')).toBe('undefined');

      const nav = page.getByRole('navigation', { name: translate(APP_SIDEBAR_NS, 'nav.label') });

      await nav.getByRole('link', { name: translate(SHARED_NS, 'section.proxies'), exact: true }).click();
      await expect(page).toHaveURL('/proxies');
      await page.goBack();
      await expect(page).toHaveURL('/overview');
      await page.goForward();
      await expect(page).toHaveURL('/proxies');

      await nav.getByRole('link', { name: translate(SHARED_NS, 'section.config'), exact: true }).click();
      await expect(page).toHaveURL('/config/simple');
      await expect(simpleRoutesPage.rules).toBeVisible();
      const views = page.getByRole('tablist', { name: translate(CONFIG_TABS_NS, 'views.label') });
      await views.getByRole('tab', { name: translate(CONFIG_TABS_NS, 'views.json'), exact: true }).click();
      await expect(page).toHaveURL('/config/raw');
      await expect(page.getByRole('textbox', { name: translate(CONFIG_RAW_EDITOR_NS, 'editor.label') })).toBeVisible();

      await page.goBack();
      await expect(page).toHaveURL('/config/simple');
      await nav.getByRole('link', { name: translate(SHARED_NS, 'section.overview'), exact: true }).click();
      await expect(page).toHaveURL('/overview');
      await expect(overviewPage.verdict('verdict.ok')).toBeVisible();
    }
  );
});
