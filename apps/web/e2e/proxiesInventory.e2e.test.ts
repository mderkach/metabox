import { PROXIES_NS } from '../src/pages/Proxies/i18n/Proxies.namespace.generated.ts';
import { PROXY_GROUPS_NS } from '../src/widgets/ProxyGroups/i18n/ProxyGroups.namespace.generated.ts';
import { E2E_TAG, expect, test, translate } from './fixtures/index.ts';

const VIEWPORTS = [
  { width: 320, height: 812 },
  { width: 375, height: 812 },
  { width: 1280, height: 800 },
] as const;

const THEMES = ['light', 'dark'] as const;

test(
  'shows selection behavior, hides conversion actions on auto groups, and links server sources to groups and rules',
  { tag: E2E_TAG.Mock },
  async ({ page, proxiesPage }) => {
    await proxiesPage.goto();

    const selectorGroup = proxiesPage.group('us-fallback');
    await expect(selectorGroup).toBeVisible();
    await expect(selectorGroup.getByText(translate(PROXY_GROUPS_NS, 'behavior.Selector'))).toBeVisible();
    await expect(selectorGroup.getByRole('button', { name: /^proxy/ })).toBeEnabled();

    const urlTestGroup = proxiesPage.group('proxy');
    await expect(urlTestGroup.getByText(translate(PROXY_GROUPS_NS, 'behavior.URLTest'))).toBeVisible();
    await expect(urlTestGroup.getByRole('button', { name: /^sub-eu\/eu-xhttp/ })).toHaveCount(0);
    await expect(page.getByRole('button', { name: /manual/i })).toHaveCount(0);
    await expect(proxiesPage.testGroup('proxy')).toBeEnabled();

    await proxiesPage.testGroup('proxy').click();
    await expect(proxiesPage.testGroup('proxy')).toBeEnabled();

    const highlightParentLink = urlTestGroup.getByRole('link', {
      name: translate(PROXY_GROUPS_NS, 'use.groupLink', {
        group: translate(PROXY_GROUPS_NS, 'use.group', { tag: 'us-fallback' }),
      }),
    });
    await highlightParentLink.focus();
    await expect(highlightParentLink).toBeFocused();
    await highlightParentLink.press('Enter');

    await expect(proxiesPage.group('us-fallback')).toHaveAttribute('aria-current', 'location');

    const rulesLink = urlTestGroup.getByRole('link', {
      name: translate(PROXY_GROUPS_NS, 'use.rulesLink', {
        rules: translate(PROXY_GROUPS_NS, 'use.rules', { count: 15 }),
        group: 'proxy',
      }),
    });
    await expect(rulesLink).toHaveAttribute('href', /outbound=proxy/);

    await proxiesPage.sourcesTab().click();
    await expect(proxiesPage.sourcesHeading()).toBeVisible();
    await expect(page.getByRole('heading', { name: translate(PROXIES_NS, 'sources.manualTitle') })).toBeVisible();
    await expect(
      page.getByRole('link', { name: translate(PROXIES_NS, 'sources.highlightServer', { server: 'server-a' }) })
    ).toBeVisible();
    await expect(
      page.getByText(translate(PROXIES_NS, 'sources.viaGroup', { group: 'media', via: 'auto' }))
    ).toBeVisible();
    await expect(
      page.getByRole('link', { name: translate(PROXIES_NS, 'sources.highlightServer', { server: 'server-b' }) })
    ).toBeVisible();
  }
);

for (const { width, height } of VIEWPORTS) {
  for (const theme of THEMES) {
    test(
      `keeps proxies group details and source inventory inside the viewport at ${String(width)} px in ${theme}`,
      { tag: E2E_TAG.Mock },
      async ({ page, proxiesPage }) => {
        await page.setViewportSize({ width, height });
        await page.addInitScript((value) => {
          localStorage.setItem('theme', value);
        }, theme);

        await proxiesPage.goto();
        await expect(page.locator('html')).toHaveCSS('color-scheme', theme);
        await page.evaluate('document.fonts.ready.then(() => undefined)');

        await expect
          .poll(async () => page.evaluate<number>('document.documentElement.scrollWidth'))
          .toBeLessThanOrEqual(width);

        for (const groupName of ['us-fallback', 'proxy', 'media', 'auto']) {
          const overflow = await proxiesPage
            .group(groupName)
            .evaluate((el: { scrollWidth: number; clientWidth: number }) => el.scrollWidth - el.clientWidth);
          expect(overflow).toBe(0);
        }

        await proxiesPage.sourcesTab().click();
        await expect(proxiesPage.sourcesHeading()).toBeVisible();
        await expect(
          page.getByRole('link', { name: translate(PROXIES_NS, 'sources.highlightServer', { server: 'server-a' }) })
        ).toBeVisible();
        await expect
          .poll(async () => page.evaluate<number>('document.documentElement.scrollWidth'))
          .toBeLessThanOrEqual(width);
      }
    );
  }
}
