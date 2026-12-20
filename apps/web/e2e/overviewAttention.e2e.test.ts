import type { Page } from '@playwright/test';

import { DIAGNOSTICS_NS } from '../src/pages/Diagnostics/i18n/Diagnostics.namespace.generated.ts';
import { OVERVIEW_NS } from '../src/pages/Overview/i18n/Overview.namespace.generated.ts';
import { SHARED_NS } from '../src/shared/i18n/Shared.namespace.generated.ts';
import { E2E_TAG, expect, test, translate } from './fixtures/index.ts';

const MODULE = '/mocks/overviewAttention.ts';
const ALL_PROBLEMS = 6;

async function installMock(page: Page, handlers: string) {
  await page.route(
    (url) => url.pathname === '/mocks/browser.ts',
    async (route) => {
      const response = await route.fetch();
      await route.fulfill({
        response,
        body: `${await response.text()}\nimport * as scenario from "${MODULE}";\nworker.use(${handlers});`,
      });
    }
  );
}

test(
  'shows the explicit interception check last and opens diagnostics without rerunning it',
  { tag: E2E_TAG.Mock },
  async ({ page }) => {
    const probes: string[] = [];
    page.on('request', (req) => {
      if (new URL(req.url()).pathname === '/api/diag') probes.push(req.url());
    });
    await installMock(page, '...scenario.groupAttentionHandlers()');
    await page.goto('/diagnostics');
    await page.getByRole('button', { name: translate(DIAGNOSTICS_NS, 'run.action') }).click();
    await expect(page.getByRole('table', { name: translate(DIAGNOSTICS_NS, 'title') })).toBeVisible();
    await page.getByRole('link', { name: translate(SHARED_NS, 'section.overview'), exact: true }).click();

    const report = page.getByRole('link', { name: translate(OVERVIEW_NS, 'routingFailure.open') });
    const region = page.getByRole('region', { name: new RegExp(translate(OVERVIEW_NS, 'attention.title')) });
    await expect(region.getByRole('listitem')).toHaveCount(ALL_PROBLEMS);
    await expect(region.getByRole('heading', { level: 3 })).toHaveText([
      /edge-a/,
      /shoal/,
      /lowland/,
      /inlet/,
      /provider-one/,
      translate(OVERVIEW_NS, 'routingFailure.title'),
    ]);
    await expect(region).toContainText(translate(OVERVIEW_NS, 'routingFailure.local_route_missing'));
    await report.press('Enter');
    await expect(page).toHaveURL(/\/diagnostics$/);
    expect(probes).toHaveLength(1);
  }
);
