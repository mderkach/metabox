import { SHARED_NS } from '../src/shared/i18n/Shared.namespace.generated.ts';
import { RULE_TABLE_NS } from '../src/widgets/Rule/RuleTable/i18n/RuleTable.namespace.generated.ts';
import { E2E_TAG, expect, test, translate } from './fixtures/index.ts';

const DESKTOP = { width: 1440, height: 900 } as const;
const PHONE = { width: 375, height: 812 } as const;
const VIEWPORTS = [
  { name: 'desktop', size: DESKTOP },
  { name: 'phone', size: PHONE },
] as const;
const THEMES = ['light', 'dark'] as const;
const MOCK_HITS_HOURS = 3;

for (const viewport of VIEWPORTS) {
  for (const theme of THEMES) {
    test(
      `rule list footer shows hit count duration and restart notice at ${String(viewport.size.width)} px in ${theme}`,
      { tag: E2E_TAG.Mock },
      async ({ page, configPage }) => {
        await page.setViewportSize(viewport.size);
        await page.addInitScript((value) => {
          localStorage.setItem('theme', value);
        }, theme);
        await configPage.goto();

        await expect(page.locator('html')).toHaveCSS('color-scheme', theme);

        await expect(configPage.rules).toBeVisible();

        const noticeText = translate(RULE_TABLE_NS, 'hits.counted', {
          age: translate(SHARED_NS, 'unit.hour', { value: MOCK_HITS_HOURS }),
        });
        const notice = page.getByText(noticeText, { exact: true });
        const status = page.getByRole('status').filter({ hasText: /\b\d+\s+rules?\b/ });

        await expect(status).toBeVisible();
        await expect(notice).toBeVisible();

        await page.evaluate('document.fonts.ready.then(() => undefined)');
        await expect
          .poll(async () => page.evaluate<number>('document.documentElement.scrollWidth'))
          .toBeLessThanOrEqual(viewport.size.width);

        const statusBox = await status.boundingBox();
        const noticeBox = await notice.boundingBox();

        if (statusBox === null || noticeBox === null) {
          throw new Error('Expected status and hits notice bounding boxes');
        }

        expect(noticeBox.x).toBeGreaterThanOrEqual(0);
        expect(noticeBox.x + noticeBox.width).toBeLessThanOrEqual(viewport.size.width);

        const sideBySide = noticeBox.x >= statusBox.x + statusBox.width;
        const wrappedBelow = noticeBox.y >= statusBox.y + statusBox.height;

        expect(sideBySide || wrappedBelow).toBe(true);
      }
    );
  }
}
