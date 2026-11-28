import { parse } from 'jsonc-parser';

import { StatusSchema } from '../src/shared/api/daemon.generated.ts';
import { E2E_TAG, expect, test } from './fixtures/index.ts';

test(
  'Overview and Connections show data with a config without a services section',
  { tag: E2E_TAG.Live },
  async ({ page, overviewPage, connectionsPage, benchConnection }) => {
    await test.step('the bench config has no services section', async () => {
      const response = await page.request.get('/api/config');
      // The config is JSON with comments: the panel keeps a rule's name as a comment line.
      const config: unknown = parse(await response.text());

      expect(response.ok()).toBe(true);
      expect(config).not.toHaveProperty('services');
    });

    await test.step('the overview reads the runtime', async () => {
      const status = page.waitForResponse((response) => new URL(response.url()).pathname === '/api/status');
      await overviewPage.goto();
      const { recovery } = StatusSchema.parse(await (await status).json());

      await expect(overviewPage.verdict(recovery === undefined ? 'verdict.ok' : 'verdict.running')).toBeVisible();
      await expect(overviewPage.rates).toContainText(/\d[\d.,]*\s*[kMGT]?B\/\u2060?s/);
      if (recovery !== undefined) {
        await expect(
          overviewPage.attention.getByRole('heading', { level: 3 }).filter({ hasText: recovery.tag })
        ).toBeVisible();
        await expect(overviewPage.attention).toContainText(recovery.reason);
      }
    });

    await test.step('the connection list shows a connection through sing-box', async () => {
      await connectionsPage.goto();

      await expect(connectionsPage.explainButton(benchConnection)).toBeVisible();
    });
  }
);
