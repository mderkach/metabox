import { EDITOR_NS } from '../src/pages/Editor/i18n/Editor.namespace.generated.ts';
import { SHARED_NS } from '../src/shared/i18n/Shared.namespace.generated.ts';
import { E2E_TAG, expect, test, translate } from './fixtures/index.ts';

const DESKTOP = { width: 1440, height: 900 } as const;
const PHONE = { width: 375, height: 812 } as const;
const SMALL_PHONE = { width: 320, height: 568 } as const;

const DEVICE_FACET_CONFIG = {
  outbounds: [
    { type: 'direct', tag: 'direct' },
    { type: 'selector', tag: 'proxy', outbounds: ['direct'] },
  ],
  route: {
    final: 'direct',
    rules: [
      { source_ip_cidr: ['192.168.1.60/32'], outbound: 'proxy' },
      { source_ip_cidr: ['192.168.1.0/24'], outbound: 'direct' },
      { source_mac_address: ['aa:bb:cc:00:0f:ff'], outbound: 'direct' },
      { domain_suffix: ['example.org'], outbound: 'proxy' },
    ],
  },
};

const HAS_HORIZONTAL_OVERFLOW = 'document.documentElement.scrollWidth > document.documentElement.clientWidth';

test.describe('Routes Editor LAN-device facet on desktop (1440px, dark theme)', () => {
  test.use({ viewport: DESKTOP, colorScheme: 'dark' });

  test(
    'filters by LAN device with keyboard, preserves URL state, combines facets, and searches by device name',
    { tag: E2E_TAG.Mock },
    async ({ page, configPage, simpleRoutesPage }) => {
      await page.addInitScript(() => {
        localStorage.setItem('theme', 'dark');
      });
      await simpleRoutesPage.mockConfig(DEVICE_FACET_CONFIG);
      await configPage.goto();

      await expect(configPage.ruleStatus).toHaveText(translate(SHARED_NS, 'count.rule', { count: 4 }));
      await expect(configPage.deviceFacetTrigger).toBeVisible();

      await test.step('opens with keyboard, searches inside popover, and toggles multi-select devices', async () => {
        await configPage.deviceFacetTrigger.focus();
        await page.keyboard.press('Enter');

        await expect(configPage.deviceFacetSearch).toBeFocused();
        await expect(configPage.deviceFacetList).toHaveAttribute('aria-multiselectable', 'true');

        await configPage.deviceFacetSearch.fill('1.60');
        await expect(configPage.deviceFacetList.getByRole('option')).toHaveCount(1);
        await expect(configPage.deviceFacetList.getByRole('option', { name: /Ноутбук/ })).toBeVisible();

        await configPage.deviceFacetSearch.fill('');
        await page.keyboard.press('ArrowDown');

        const focusedOption = configPage.deviceFacetList.locator('[role="option"]:focus');
        await expect(focusedOption).toBeFocused();

        // Pick Ноутбук (exact + shared subnet = 2 of 4) and Принтер (MAC rule = 3 of 4).
        await configPage.deviceFacetList.getByRole('option', { name: /Ноутбук/ }).focus();
        await page.keyboard.press('Space');

        await expect(page).toHaveURL(/device=aa%3Abb%3Acc%3A00%3A00%3A70/);
        await expect(configPage.ruleStatus).toHaveText(translate(SHARED_NS, 'list.shown', { shown: 2, total: 4 }));
        await expect(configPage.deviceFacetTrigger).toHaveAccessibleName(
          translate(SHARED_NS, 'facet.one', {
            facet: translate(EDITOR_NS, 'devices.label'),
            value: 'Ноутбук',
          })
        );

        await configPage.deviceFacetList.getByRole('option', { name: /Принтер/ }).focus();
        await page.keyboard.press('Enter');

        await expect(page).toHaveURL(/device=.*aa%3Abb%3Acc%3A00%3A00%3A70.*aa%3Abb%3Acc%3A00%3A0f%3Aff/);
        await expect(configPage.ruleStatus).toHaveText(translate(SHARED_NS, 'list.shown', { shown: 3, total: 4 }));
        await expect(configPage.deviceFacetTrigger).toHaveAccessibleName(
          translate(SHARED_NS, 'facet.several', {
            facet: translate(EDITOR_NS, 'devices.label'),
            count: 2,
          })
        );

        await page.keyboard.press('Escape');
        await expect(configPage.deviceFacetList).toBeHidden();
        await expect(configPage.deviceFacetTrigger).toBeFocused();
      });

      await test.step('combines with Rule actions facet and survives page reload', async () => {
        await configPage.targetFacetTrigger.click();
        await configPage.targetFacetList.getByRole('option', { name: /proxy/ }).click();
        await page.keyboard.press('Escape');

        await expect(configPage.ruleStatus).toHaveText(translate(SHARED_NS, 'list.shown', { shown: 1, total: 4 }));
        await expect(page).toHaveURL(/target=proxy/);

        await page.reload();

        await expect(configPage.ruleStatus).toHaveText(translate(SHARED_NS, 'list.shown', { shown: 1, total: 4 }));
        await expect(configPage.deviceFacetTrigger).toHaveAccessibleName(
          translate(SHARED_NS, 'facet.several', {
            facet: translate(EDITOR_NS, 'devices.label'),
            count: 2,
          })
        );
        await expect(configPage.targetFacetTrigger).toHaveAccessibleName(
          translate(SHARED_NS, 'facet.one', {
            facet: translate(EDITOR_NS, 'targets.label'),
            value: 'proxy',
          })
        );

        expect(await page.evaluate<boolean>(HAS_HORIZONTAL_OVERFLOW)).toBe(false);
      });

      await test.step('resets device facet while keeping target facet and finds rules by device name search', async () => {
        await configPage.deviceFacetTrigger.click();
        await configPage.facetReset.click();
        await expect(configPage.deviceFacetSearch).toBeFocused();
        await page.keyboard.press('Escape');

        await expect(configPage.ruleStatus).toHaveText(translate(SHARED_NS, 'list.shown', { shown: 2, total: 4 }));
        await expect(page).toHaveURL(/\/config\?target=proxy$/);

        await configPage.targetFacetTrigger.click();
        await configPage.facetReset.click();
        await page.keyboard.press('Escape');

        await expect(configPage.ruleStatus).toHaveText(translate(SHARED_NS, 'count.rule', { count: 4 }));
        await expect(page).toHaveURL(/\/config$/);

        await configPage.ruleSearch.fill('Ноутбук');
        await expect(configPage.ruleStatus).toHaveText(translate(SHARED_NS, 'list.shown', { shown: 2, total: 4 }));
      });

      await test.step('supports ?device=<ip> deep links by resolving to the LAN device label', async () => {
        await page.goto('/config?device=192.168.1.60');

        await expect(configPage.deviceFacetTrigger).toHaveAccessibleName(
          translate(SHARED_NS, 'facet.one', {
            facet: translate(EDITOR_NS, 'devices.label'),
            value: 'Ноутбук',
          })
        );
        await expect(configPage.ruleStatus).toHaveText(translate(SHARED_NS, 'list.shown', { shown: 2, total: 4 }));
      });
    }
  );
});

for (const phone of [
  { name: '375px light theme', viewport: PHONE, theme: 'light' },
  { name: '320px dark theme', viewport: SMALL_PHONE, theme: 'dark' },
] as const) {
  test.describe(`Routes Editor LAN-device facet on phone (${phone.name})`, () => {
    test.use({ viewport: phone.viewport, colorScheme: phone.theme });

    test(
      'filters by LAN device with keyboard focus return and zero horizontal overflow',
      { tag: E2E_TAG.Mock },
      async ({ page, configPage, simpleRoutesPage }) => {
        await page.addInitScript((mode: string) => {
          localStorage.setItem('theme', mode);
        }, phone.theme);
        await simpleRoutesPage.mockConfig(DEVICE_FACET_CONFIG);
        await configPage.goto();

        await expect(configPage.deviceFacetTrigger).toBeVisible();
        expect(await page.evaluate<boolean>(HAS_HORIZONTAL_OVERFLOW)).toBe(false);

        await configPage.deviceFacetTrigger.click();
        await expect(configPage.deviceFacetList).toBeVisible();
        expect(await page.evaluate<boolean>(HAS_HORIZONTAL_OVERFLOW)).toBe(false);

        const popoverBox = await configPage.deviceFacetList.boundingBox();
        if (popoverBox === null) {
          throw new Error('Expected device facet listbox bounding box');
        }
        expect(popoverBox.x).toBeGreaterThanOrEqual(0);
        expect(popoverBox.x + popoverBox.width).toBeLessThanOrEqual(phone.viewport.width + 1);

        await configPage.deviceFacetList.getByRole('option', { name: /Ноутбук/ }).click();
        await expect(configPage.ruleStatus).toHaveText(translate(SHARED_NS, 'list.shown', { shown: 2, total: 4 }));

        await page.keyboard.press('Escape');
        await expect(configPage.deviceFacetList).toBeHidden();
        await expect(configPage.deviceFacetTrigger).toBeFocused();
        expect(await page.evaluate<boolean>(HAS_HORIZONTAL_OVERFLOW)).toBe(false);
      }
    );
  });
}
