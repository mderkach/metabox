import type { Locator, Page } from '@playwright/test';

import { OVERVIEW_NS } from '../src/pages/Overview/i18n/Overview.namespace.generated.ts';
import { SHARED_NS } from '../src/shared/i18n/Shared.namespace.generated.ts';
import { APP_SIDEBAR_NS } from '../src/widgets/AppSidebar/i18n/AppSidebar.namespace.generated.ts';
import { CONFIG_RAW_EDITOR_NS } from '../src/widgets/Config/ConfigRawEditor/i18n/ConfigRawEditor.namespace.generated.ts';
import { CONFIG_TABS_NS } from '../src/widgets/Config/ConfigTabs/i18n/ConfigTabs.namespace.generated.ts';
import { E2E_TAG, expect, test, translate } from './fixtures/index.ts';
import type { OverviewPage } from './pages/OverviewPage.ts';

const MODULE = '/mocks/overviewStates.ts';
const VIEWPORTS = [
  { width: 1440, height: 900, phone: false },
  { width: 375, height: 812, phone: true },
] as const;
const THEMES = ['light', 'dark'] as const;

interface RecordedTransition {
  types: string[];
}

declare const window: {
  __METABOX_TRANSITIONS__?: RecordedTransition[];
};

async function installNormalOverview(page: Page, theme: 'light' | 'dark') {
  await page.addInitScript((value) => {
    localStorage.setItem('theme', value);
  }, theme);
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

async function expectStablePopover(
  page: Page,
  overviewPage: OverviewPage,
  width: number,
  expectedReducedMotion: boolean
) {
  await page.evaluate('document.fonts.ready.then(() => undefined)');
  await overviewPage.internetHelpTrigger.scrollIntoViewIfNeeded();
  const sharesBefore = await boundingBox(overviewPage.trafficShares);
  const outboundsBefore = await boundingBox(overviewPage.outbounds);

  await overviewPage.internetHelpTrigger.focus();
  await overviewPage.internetHelpTrigger.press('Enter');
  await expect(overviewPage.internetHelpPopover).toBeVisible();

  const popoverBox = await boundingBox(overviewPage.internetHelpPopover);
  expect(popoverBox.x).toBeGreaterThanOrEqual(0);
  expect(popoverBox.x + popoverBox.width).toBeLessThanOrEqual(width);

  if (expectedReducedMotion) {
    await expect(overviewPage.internetHelpPopover).toHaveCSS('animation-duration', '0s');
  }

  expect(await boundingBox(overviewPage.trafficShares)).toEqual(sharesBefore);
  expect(await boundingBox(overviewPage.outbounds)).toEqual(outboundsBefore);

  await page.keyboard.press('Escape');
  await expect(overviewPage.internetHelpPopover).toBeHidden();
  await expect(overviewPage.internetHelpTrigger).toBeFocused();
}

for (const { width, height, phone } of VIEWPORTS) {
  for (const theme of THEMES) {
    test.describe(`Panel motion at ${String(width)} px in ${theme}`, () => {
      test.use({ viewport: { width, height }, colorScheme: theme });

      test(
        'animates route transitions in both directions including browser history and keeps popover geometry stable',
        { tag: E2E_TAG.Mock },
        async ({ page, overviewPage, simpleRoutesPage }) => {
          await page.emulateMedia({ reducedMotion: 'no-preference' });
          await recordViewTransitions(page);
          await installNormalOverview(page, theme);
          await overviewPage.goto();
          await expect(page.locator('html')).toHaveCSS('color-scheme', theme);
          await expect(overviewPage.verdict('verdict.ok')).toBeVisible();

          const nav = page.getByRole('navigation', { name: translate(APP_SIDEBAR_NS, 'nav.label') });
          const navBefore = await boundingBox(nav);

          await test.step('transitions forward, backward via browser history and inside Routes tabs', async () => {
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
            await expect(
              page.getByRole('textbox', { name: translate(CONFIG_RAW_EDITOR_NS, 'editor.label') })
            ).toBeVisible();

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
          });

          await test.step('keeps anchored help popover geometry stable and animates notices and disclosures', async () => {
            await expectStablePopover(page, overviewPage, width, false);

            const directLabel = translate(SHARED_NS, 'clashMode.allDirect');
            const restoreRules = page.getByRole('button', {
              name: translate(SHARED_NS, 'clashMode.banner.restoreRules'),
              exact: true,
            });
            await overviewPage.routingMode.click();
            await page.getByRole('option', { name: directLabel, exact: true }).click();
            await expect(restoreRules).toBeVisible();

            await expect(page.locator('[data-slot="panel-notice"]')).toHaveCSS('animation-name', 'fade-in');

            await restoreRules.click();
            await expect(restoreRules).toBeHidden();
            await expect(overviewPage.routingMode).toBeFocused();

            if (phone) {
              const toggle = overviewPage.readings.getByRole('button', {
                name: translate(OVERVIEW_NS, 'readings.title'),
              });
              await toggle.focus();
              await toggle.press('Enter');
              await expect(toggle).toHaveAttribute('aria-expanded', 'true');
              await expect(overviewPage.readings).toContainText(translate(OVERVIEW_NS, 'process.panel'));
              await toggle.press('Enter');
              await expect(toggle).toHaveAttribute('aria-expanded', 'false');
              await expect(toggle).toBeFocused();
            } else {
              const historySummary = overviewPage.readings.getByText(translate(OVERVIEW_NS, 'readings.history'), {
                exact: true,
              });
              await historySummary.focus();
              await historySummary.press('Enter');
              await expect(overviewPage.readings).toContainText(translate(OVERVIEW_NS, 'process.schema'));
              await historySummary.press('Enter');
              await expect(historySummary).toBeFocused();
            }

            await expect
              .poll(async () => page.evaluate<number>('document.documentElement.scrollWidth'))
              .toBeLessThanOrEqual(width);
          });
        }
      );

      test(
        'removes non-essential animation under prefers-reduced-motion while preserving state, focus and popover geometry',
        { tag: E2E_TAG.Mock },
        async ({ page, overviewPage }) => {
          await page.emulateMedia({ reducedMotion: 'reduce' });
          await installNormalOverview(page, theme);
          await overviewPage.goto();
          await expect(page.locator('html')).toHaveCSS('color-scheme', theme);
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

          await test.step('suppresses notice and popover animations while keeping focus and geometry intact', async () => {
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

            await expectStablePopover(page, overviewPage, width, true);
          });
        }
      );

      test(
        'navigates in both directions and keeps controls usable without the View Transition API',
        { tag: E2E_TAG.Mock },
        async ({ page, overviewPage, simpleRoutesPage }) => {
          await page.emulateMedia({ reducedMotion: 'no-preference' });
          await disableViewTransitionApi(page);
          await installNormalOverview(page, theme);
          await overviewPage.goto();
          await expect(page.locator('html')).toHaveCSS('color-scheme', theme);
          await expect(overviewPage.verdict('verdict.ok')).toBeVisible();
          expect(await page.evaluate<string>('typeof document.startViewTransition')).toBe('undefined');

          const nav = page.getByRole('navigation', { name: translate(APP_SIDEBAR_NS, 'nav.label') });

          await test.step('falls back cleanly on forward, backward, history and tab navigation', async () => {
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
            await expect(
              page.getByRole('textbox', { name: translate(CONFIG_RAW_EDITOR_NS, 'editor.label') })
            ).toBeVisible();

            await page.goBack();
            await expect(page).toHaveURL('/config/simple');
            await nav.getByRole('link', { name: translate(SHARED_NS, 'section.overview'), exact: true }).click();
            await expect(page).toHaveURL('/overview');
            await expect(overviewPage.verdict('verdict.ok')).toBeVisible();
          });

          await test.step('keeps popover geometry and focus return working without View Transition API', async () => {
            await expectStablePopover(page, overviewPage, width, false);
          });
        }
      );
    });
  }
}
