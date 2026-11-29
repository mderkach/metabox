import type { Page } from '@playwright/test';

import { ROUTE_NS } from '../src/entities/Route/i18n/Route.namespace.generated.ts';
import { OVERVIEW_NS } from '../src/pages/Overview/i18n/Overview.namespace.generated.ts';
import { SHARED_NS } from '../src/shared/i18n/Shared.namespace.generated.ts';
import { APP_SIDEBAR_NS } from '../src/widgets/AppSidebar/i18n/AppSidebar.namespace.generated.ts';
import { PROXY_GROUPS_NS } from '../src/widgets/ProxyGroups/i18n/ProxyGroups.namespace.generated.ts';
import { E2E_TAG, expect, test, translate } from './fixtures/index.ts';

const MODULE = '/mocks/overviewStates.ts';
const VIEWPORTS = [
  { width: 1440, height: 900, phone: false },
  { width: 375, height: 812, phone: true },
] as const;
const THEMES = ['light', 'dark'] as const;

const RELAY_GROUP = 'relay-group';
const RELAY_GROUP_LABEL = 'Primary relay';
const RELAY_AUTO_LABEL = 'Auto pool';
const RELAY_NORTH = 'relay-north';
const RELAY_NORTH_LABEL = 'North node';
const COMPUTED_NORM = 120;
const CUSTOM_NORM = 300;
const SLOW_DELAY = 240;
const HEALTHY_DELAY = 110;
const BLOCKED_COUNT = 12;
const LAST_WORKING_VERSION = 12;
const STOP_ERROR = 'outbound[relay-north]: invalid tls config';

async function installOverviewScenario(page: Page, state: 'normal' | 'attention' | 'stopped', theme: 'light' | 'dark') {
  await page.addInitScript((value) => {
    localStorage.setItem('theme', value);
  }, theme);
  await page.route(
    (url) => url.pathname === '/mocks/browser.ts',
    async (route) => {
      const response = await route.fetch();
      await route.fulfill({
        response,
        body: `${await response.text()}\nimport { overviewStateHandlers } from "${MODULE}";\nworker.use(...overviewStateHandlers(${JSON.stringify(state)}));`,
      });
    }
  );
}

async function expectNoHorizontalOverflow(page: Page, width: number) {
  await page.evaluate('document.fonts.ready.then(() => undefined)');
  await expect
    .poll(async () => page.evaluate<number>('document.documentElement.scrollWidth'))
    .toBeLessThanOrEqual(width);
}

for (const { width, height, phone } of VIEWPORTS) {
  for (const theme of THEMES) {
    test.describe(`Overview states at ${String(width)} px in ${theme}`, () => {
      test.use({ viewport: { width, height }, colorScheme: theme });

      test(
        'renders the normal state with shares, outbound rows and deep links',
        { tag: E2E_TAG.Mock },
        async ({ page, overviewPage }) => {
          await installOverviewScenario(page, 'normal', theme);
          await overviewPage.goto();
          await expect(page.locator('html')).toHaveCSS('color-scheme', theme);

          await test.step('shows healthy verdict, shares and outbound rows without attention block', async () => {
            await expect(overviewPage.verdict('verdict.ok')).toBeVisible();
            await expect(overviewPage.restartCore).toBeVisible();
            await expect(overviewPage.attention).toBeHidden();
            await expect(overviewPage.stoppedRegion).toBeHidden();

            await expect(overviewPage.trafficShares).toContainText('30%');
            await expect(overviewPage.trafficShares).toContainText('70%');
            await expect(
              page.getByRole('region', { name: translate(OVERVIEW_NS, 'traffic.title') }).getByText('wan0')
            ).toBeVisible();
            await expect(page.getByText(translate(OVERVIEW_NS, 'traffic.blocked.label'))).toBeVisible();
            await expect(page.getByText(String(BLOCKED_COUNT), { exact: true })).toBeVisible();

            const relayRow = overviewPage.outboundRow(/Primary relay/);
            await expect(relayRow).toContainText(RELAY_GROUP);
            await expect(relayRow).toContainText(RELAY_AUTO_LABEL);
            await expect(relayRow).toContainText(RELAY_NORTH_LABEL);
            await expect(relayRow).toContainText(translate(SHARED_NS, 'delay.value', { value: HEALTHY_DELAY }));
            await expect(relayRow).toContainText(translate(OVERVIEW_NS, 'outbounds.usually', { value: COMPUTED_NORM }));
            await expect(relayRow).toContainText('Work portal');

            await expect(overviewPage.outboundRow(/Everything else/)).toBeVisible();
            await expectNoHorizontalOverflow(page, width);
          });

          await test.step('follows Overview links to Simple rules, rule sets, Proxies and Devices', async () => {
            const totalRules = translate(OVERVIEW_NS, 'outbounds.ruleCount', { count: 4 });
            await overviewPage
              .outboundRow(/Primary relay/)
              .getByRole('link', {
                name: translate(OVERVIEW_NS, 'links.rules', { total: totalRules, outbound: RELAY_GROUP_LABEL }),
              })
              .click();
            await expect(page).toHaveURL(new RegExp(`/config/simple\\?outbound=${RELAY_GROUP}#rules$`));
            await page.goBack();
            await expect(overviewPage.verdict('verdict.ok')).toBeVisible();

            await overviewPage
              .outboundRow(/Primary relay/)
              .getByRole('link', { name: translate(OVERVIEW_NS, 'links.ruleSet', { name: 'media-set' }) })
              .click();
            await expect(page).toHaveURL(/\/config\/rule-set\?set=media-set$/);
            await page.goBack();
            await expect(overviewPage.verdict('verdict.ok')).toBeVisible();

            await overviewPage
              .outboundRow(/Primary relay/)
              .getByRole('link', { name: translate(OVERVIEW_NS, 'links.proxy', { name: RELAY_NORTH_LABEL }) })
              .click();
            await expect(page).toHaveURL(new RegExp(`/proxies\\?highlight=${RELAY_NORTH}$`));
            await page.goBack();
            await expect(overviewPage.verdict('verdict.ok')).toBeVisible();

            await page
              .getByRole('link', { name: translate(OVERVIEW_NS, 'links.device', { name: 'Workstation' }) })
              .click();
            await expect(page).toHaveURL(/\/devices\?device=192\.168\.1\.41$/);
          });
        }
      );

      test(
        'updates the Overview latency warning when a custom norm is saved and reset on Proxies',
        { tag: E2E_TAG.Mock },
        async ({ page, overviewPage, proxiesPage, applyBar }) => {
          await installOverviewScenario(page, 'attention', theme);
          await overviewPage.goto();
          await expect(page.locator('html')).toHaveCSS('color-scheme', theme);

          const relayRow = overviewPage.outboundRow(/Primary relay/);
          const computedMark = translate(ROUTE_NS, 'origin.computed');
          const nav = page.getByRole('navigation', { name: translate(APP_SIDEBAR_NS, 'nav.label') });

          await test.step('shows the computed norm warning on Overview', async () => {
            await expect(overviewPage.verdict('verdict.running')).toBeVisible();
            await expect(overviewPage.attention).toBeVisible();
            await expect(overviewPage.attention).toContainText(RELAY_NORTH_LABEL);
            await expect(overviewPage.attention).toContainText(
              translate(OVERVIEW_NS, 'attention.slowWithNorm', { delay: SLOW_DELAY, usual: COMPUTED_NORM })
            );
            await expect(relayRow).toContainText(translate(SHARED_NS, 'delay.value', { value: SLOW_DELAY }));
            await expect(relayRow).toContainText(translate(OVERVIEW_NS, 'outbounds.usually', { value: COMPUTED_NORM }));
            await expect(relayRow).toContainText(computedMark);
            await expect(relayRow).toContainText(translate(OVERVIEW_NS, 'outbounds.aboveNorm'));
            await expectNoHorizontalOverflow(page, width);
          });

          await test.step('saves a custom norm on Proxies and clears the Overview warning on the same readings', async () => {
            await relayRow
              .getByRole('link', { name: translate(OVERVIEW_NS, 'links.proxy', { name: RELAY_NORTH_LABEL }) })
              .click();
            await expect(page).toHaveURL(new RegExp(`/proxies\\?highlight=${RELAY_NORTH}$`));

            const normField = proxiesPage.normField(RELAY_NORTH);
            await expect(normField).toHaveValue(String(COMPUTED_NORM));
            await proxiesPage.editNorm(RELAY_NORTH).click();
            await normField.fill(String(CUSTOM_NORM));
            const saved = page.waitForResponse(
              (res) => res.request().method() === 'PUT' && res.url().endsWith(`/api/outbounds/${RELAY_NORTH}`)
            );
            await proxiesPage.saveNorm(RELAY_NORTH).click();
            await saved;
            await expect(normField).toHaveValue(String(CUSTOM_NORM));
            await expect(
              proxiesPage.normRow(RELAY_NORTH).getByText(translate(PROXY_GROUPS_NS, 'metadata.customNorm'))
            ).toBeVisible();
            await expect(applyBar.region).toBeHidden();

            await nav.getByRole('link', { name: translate(SHARED_NS, 'section.overview'), exact: true }).click();
            await expect(overviewPage.verdict('verdict.ok')).toBeVisible();
            await expect(overviewPage.attention).toBeHidden();
            await expect(relayRow).toContainText(translate(SHARED_NS, 'delay.value', { value: SLOW_DELAY }));
            await expect(relayRow).toContainText(translate(OVERVIEW_NS, 'outbounds.usually', { value: CUSTOM_NORM }));
            await expect(relayRow).not.toContainText(translate(OVERVIEW_NS, 'outbounds.aboveNorm'));
            await expectNoHorizontalOverflow(page, width);
          });

          await test.step('restores automatic mode on Proxies and returns the computed norm on Overview', async () => {
            await relayRow
              .getByRole('link', { name: translate(OVERVIEW_NS, 'links.proxy', { name: RELAY_NORTH_LABEL }) })
              .click();
            await expect(proxiesPage.normField(RELAY_NORTH)).toHaveValue(String(CUSTOM_NORM));

            const reset = page.waitForResponse(
              (res) => res.request().method() === 'PUT' && res.url().endsWith(`/api/outbounds/${RELAY_NORTH}`)
            );
            await proxiesPage.resetNorm(RELAY_NORTH).click();
            await reset;
            await expect(proxiesPage.normField(RELAY_NORTH)).toHaveValue(String(COMPUTED_NORM));

            await nav.getByRole('link', { name: translate(SHARED_NS, 'section.overview'), exact: true }).click();
            await expect(overviewPage.verdict('verdict.running')).toBeVisible();
            await expect(overviewPage.attention).toBeVisible();
            await expect(relayRow).toContainText(translate(SHARED_NS, 'delay.value', { value: SLOW_DELAY }));
            await expect(relayRow).toContainText(translate(OVERVIEW_NS, 'outbounds.usually', { value: COMPUTED_NORM }));
            await expect(relayRow).toContainText(computedMark);
            await expect(relayRow).toContainText(translate(OVERVIEW_NS, 'outbounds.aboveNorm'));
            await expectNoHorizontalOverflow(page, width);
          });
        }
      );

      test(
        'renders the core stopped state with restore action, folded error, history and daemon readings',
        { tag: E2E_TAG.Mock },
        async ({ page, overviewPage }) => {
          await installOverviewScenario(page, 'stopped', theme);
          await overviewPage.goto();
          await expect(page.locator('html')).toHaveCSS('color-scheme', theme);

          await test.step('shows stopped verdict, recovery options and folded error text', async () => {
            await expect(overviewPage.verdict('verdict.stopped')).toBeVisible();
            await expect(overviewPage.restartCore).toBeHidden();
            await expect(overviewPage.attention).toBeHidden();
            await expect(overviewPage.stoppedRegion).toBeVisible();
            await expect(overviewPage.stoppedRegion).toContainText(
              translate(OVERVIEW_NS, 'stopped.version', { version: LAST_WORKING_VERSION })
            );
            await expect(
              overviewPage.stoppedRegion.getByRole('button', {
                name: translate(OVERVIEW_NS, 'stopped.restore', { version: LAST_WORKING_VERSION }),
              })
            ).toBeVisible();
            await expect(
              overviewPage.stoppedRegion.getByRole('link', { name: translate(OVERVIEW_NS, 'stopped.logs') })
            ).toHaveAttribute('href', '/logs');
            await expect(
              overviewPage.serviceStatus.getByRole('button', { name: translate(OVERVIEW_NS, 'stopped.startCurrent') })
            ).toBeVisible();

            const errorSummary = overviewPage.stoppedRegion.getByText(translate(OVERVIEW_NS, 'stopped.error'), {
              exact: true,
            });
            const errorText = overviewPage.stoppedRegion.getByText(new RegExp(STOP_ERROR.replaceAll('[', '\\[')));
            await expect(errorText).toBeHidden();
            await errorSummary.click();
            await expect(errorText).toBeVisible();
          });

          await test.step('keeps period traffic history and live daemon readings while core blocks report no data', async () => {
            await expect(overviewPage.outbounds).toBeHidden();
            await expect(overviewPage.trafficShares).toContainText('30%');
            await expect(overviewPage.trafficShares).toContainText('70%');
            await expect(page.getByText(translate(OVERVIEW_NS, 'traffic.history'))).toBeVisible();

            if (phone) {
              const toggle = overviewPage.readings.getByRole('button', {
                name: translate(OVERVIEW_NS, 'readings.title'),
              });
              await toggle.click();
              await expect(toggle).toHaveAttribute('aria-expanded', 'true');
            }
            await expect(overviewPage.readings).toContainText(translate(OVERVIEW_NS, 'process.panel'));
            await expect(overviewPage.readings).toContainText('38');
            await expectNoHorizontalOverflow(page, width);
          });
        }
      );
    });
  }
}
