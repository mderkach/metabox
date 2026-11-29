import { OVERVIEW_NS } from '../src/pages/Overview/i18n/Overview.namespace.generated.ts';
import { SHARED_NS } from '../src/shared/i18n/Shared.namespace.generated.ts';
import { E2E_TAG, expect, test, translate } from './fixtures/index.ts';

const DESKTOP = { width: 1440, height: 900 };
const PHONE = { width: 375, height: 812 };
const VIEWPORTS = [DESKTOP, PHONE] as const;
const THEMES = ['light', 'dark'] as const;
const MIN_TRANSITIONS = 2;

declare const localStorage: { setItem: (key: string, value: string) => void };

function saveTheme(theme: string) {
  localStorage.setItem('theme', theme);
}

for (const viewport of VIEWPORTS) {
  for (const theme of THEMES) {
    test.describe(`AC-114 transitions at ${String(viewport.width)} px in ${theme}`, () => {
      test.use({ viewport, colorScheme: theme });

      test(
        'animates navigation in both directions and browser history, and keeps popover geometry and focus stable',
        { tag: E2E_TAG.Mock },
        async ({ page, overviewPage }) => {
          await page.addInitScript(saveTheme, theme);
          await page.addInitScript(`(() => {
            const orig = Document.prototype.startViewTransition;
            window.__vtCalls = 0;
            if (typeof orig === 'function') {
              Document.prototype.startViewTransition = function (...args) {
                window.__vtCalls += 1;
                return orig.apply(this, args);
              };
            }
          })()`);

          await overviewPage.goto();
          await expect(page.locator('html')).toHaveCSS('color-scheme', theme);
          await expect(overviewPage.title).toBeVisible();

          const nav = page.getByRole('navigation');
          const proxiesLink = nav.getByRole('link', {
            name: translate(SHARED_NS, 'section.proxies'),
            exact: true,
          });
          const overviewLink = nav.getByRole('link', {
            name: translate(SHARED_NS, 'section.overview'),
            exact: true,
          });

          await test.step('forward and backward navigation use view transitions with persistent nav', async () => {
            await proxiesLink.click();
            await expect(page).toHaveURL('/proxies');
            await expect(
              page.getByRole('heading', { name: translate(SHARED_NS, 'section.proxies'), level: 1 })
            ).toBeVisible();
            await expect(nav).toBeVisible();

            await overviewLink.click();
            await expect(page).toHaveURL('/overview');
            await expect(overviewPage.title).toBeVisible();

            await page.goBack();
            await expect(page).toHaveURL('/proxies');
            await page.goForward();
            await expect(page).toHaveURL('/overview');

            const vtSupported = await page.evaluate<boolean>(
              "typeof Document.prototype.startViewTransition === 'function'"
            );
            if (vtSupported) {
              const calls = await page.evaluate<number>('window.__vtCalls');
              expect(calls).toBeGreaterThanOrEqual(MIN_TRANSITIONS);
            }
          });

          await test.step('contextual help popover stays within viewport and returns focus on Escape', async () => {
            const helpButton = page.getByRole('button', {
              name: translate(OVERVIEW_NS, 'traffic.internetHelpLabel'),
              exact: true,
            });
            await helpButton.scrollIntoViewIfNeeded();
            const sharesBefore = await overviewPage.trafficShares.boundingBox();
            await helpButton.press('Enter');

            const dialog = page.getByRole('dialog');
            await expect(dialog).toBeVisible();
            const box = await dialog.boundingBox();
            expect(box).not.toBeNull();
            if (box !== null) {
              expect(box.x).toBeGreaterThanOrEqual(0);
              expect(box.x + box.width).toBeLessThanOrEqual(viewport.width);
            }
            const sharesDuring = await overviewPage.trafficShares.boundingBox();
            expect(sharesDuring).toEqual(sharesBefore);

            await page.keyboard.press('Escape');
            await expect(dialog).toBeHidden();
            await expect(helpButton).toBeFocused();
          });
        }
      );

      test(
        'completes navigation and contextual disclosures under reduced motion',
        { tag: E2E_TAG.Mock },
        async ({ page, overviewPage }) => {
          await page.emulateMedia({ reducedMotion: 'reduce' });
          await page.addInitScript(saveTheme, theme);
          await overviewPage.goto();

          const reduced = await page.evaluate<boolean>("window.matchMedia('(prefers-reduced-motion: reduce)').matches");
          expect(reduced).toBe(true);

          const nav = page.getByRole('navigation');
          await nav.getByRole('link', { name: translate(SHARED_NS, 'section.proxies'), exact: true }).click();
          await expect(page).toHaveURL('/proxies');
          await page.goBack();
          await expect(page).toHaveURL('/overview');
          await expect(overviewPage.title).toBeVisible();

          const helpButton = page.getByRole('button', {
            name: translate(OVERVIEW_NS, 'traffic.internetHelpLabel'),
            exact: true,
          });
          await helpButton.scrollIntoViewIfNeeded();
          await helpButton.press('Enter');
          await expect(page.getByRole('dialog')).toBeVisible();
          await page.keyboard.press('Escape');
          await expect(helpButton).toBeFocused();
        }
      );

      test(
        'navigates cleanly when View Transition API is unavailable',
        { tag: E2E_TAG.Mock },
        async ({ page, overviewPage }) => {
          await page.addInitScript(saveTheme, theme);
          await page.addInitScript(`Object.defineProperty(Document.prototype, 'startViewTransition', {
            value: undefined,
            configurable: true,
          });`);
          await overviewPage.goto();

          const hasVT = await page.evaluate<boolean>("typeof document.startViewTransition === 'function'");
          expect(hasVT).toBe(false);

          const nav = page.getByRole('navigation');
          await nav.getByRole('link', { name: translate(SHARED_NS, 'section.proxies'), exact: true }).click();
          await expect(page).toHaveURL('/proxies');
          await page.goBack();
          await expect(page).toHaveURL('/overview');
          await expect(overviewPage.title).toBeVisible();
        }
      );
    });
  }
}
