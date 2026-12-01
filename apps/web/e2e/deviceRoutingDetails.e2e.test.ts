import { RULE_CUSTOM_ADD_NS } from '../src/features/Rule/RuleCustomAdd/i18n/RuleCustomAdd.namespace.generated.ts';
import { DEVICES_NS } from '../src/pages/Devices/i18n/Devices.namespace.generated.ts';
import { SIMPLE_ROUTES_NS } from '../src/pages/SimpleRoutes/i18n/SimpleRoutes.namespace.generated.ts';
import { SHARED_NS } from '../src/shared/i18n/Shared.namespace.generated.ts';
import { E2E_TAG, expect, test, translate } from './fixtures/index.ts';

const DESKTOP = { width: 1280, height: 800 };
const PHONE = { width: 375, height: 812 };
const THEMES = ['dark', 'light'] as const;

const DEVICE_CONFIG = {
  outbounds: [
    { tag: 'proxy', type: 'selector', outbounds: ['sub-eu/eu-reality'], default: 'sub-eu/eu-reality' },
    { tag: 'us-fallback', type: 'selector', outbounds: ['sub-us/us-reality'], default: 'sub-us/us-reality' },
    { tag: 'sub-eu/eu-reality', type: 'vless' },
    { tag: 'sub-us/us-reality', type: 'vless' },
    { tag: 'direct', type: 'direct' },
  ],
  route: {
    final: 'direct',
    rules: [
      { source_ip_cidr: ['192.168.1.120/32'], domain: ['exact.example'], action: 'route', outbound: 'proxy' },
      { source_ip_cidr: ['192.168.1.0/24'], action: 'route', outbound: 'direct' },
      { source_hostname: ['laptop.lan'], action: 'route', outbound: 'direct' },
      { domain_suffix: ['example.com'], action: 'route', outbound: 'proxy' },
    ],
  },
};

for (const theme of THEMES) {
  const viewport = theme === 'dark' ? DESKTOP : PHONE;
  const label = theme === 'dark' ? 'desktop (1280x800) dark theme' : 'phone (375x812) light theme + reduced-motion';

  test.describe(`Devices routing details on ${label}`, () => {
    test.use({ viewport, colorScheme: theme });

    test(
      `inspects device routing details, returns focus on Escape, filters Connections, and completes Cancel + Draft Simple Routes flow`,
      { tag: E2E_TAG.Mock },
      async ({ page, simpleRoutesPage }) => {
        const applyCalls: string[] = [];

        page.on('request', (request) => {
          const url = new URL(request.url());
          if (url.pathname === '/api/apply' || url.pathname === '/api/restart') {
            applyCalls.push(url.pathname);
          }
        });

        await page.addInitScript((mode: string) => {
          localStorage.setItem('theme', mode);
        }, theme);

        if (theme === 'light') {
          await page.emulateMedia({ reducedMotion: 'reduce' });
        }

        await simpleRoutesPage.mockConfig(DEVICE_CONFIG);

        await test.step('expand device details and verify rules, open connections, no-address row, and keyboard focus return', async () => {
          await page.goto('/devices');

          const toggle = page.getByRole('button', {
            name: translate(DEVICES_NS, 'row.detailsOf', { device: 'iphone-guest' }),
            exact: true,
          });
          await expect(toggle).toHaveAttribute('aria-expanded', 'false');
          await toggle.click();

          await expect(toggle).toHaveAttribute('aria-expanded', 'true');
          const region = page.getByRole('region', {
            name: translate(DEVICES_NS, 'details.regionLabel', { device: 'iphone-guest' }),
            exact: true,
          });
          await expect(region).toBeVisible();

          // Rules stay in priority order with shared subnet and unknown source indicators.
          await expect(region.getByText('#1', { exact: true })).toBeVisible();
          await expect(region.getByText('#2', { exact: true })).toBeVisible();
          await expect(
            region.getByText(translate(DEVICES_NS, 'details.rules.sharedBadge'), { exact: true })
          ).toBeVisible();
          await expect(
            region.getByText(translate(DEVICES_NS, 'details.rules.unknownHeading'), { exact: true })
          ).toBeVisible();

          // Live open connections show destination, rule, target, resolved server.
          await expect(region.getByText('video.example:443')).toBeVisible();
          await expect(region.getByText('us-fallback', { exact: true })).toBeVisible();
          await expect(region.getByText('sub-us/us-reality', { exact: true })).toBeVisible();

          // Connections link preserves source filter.
          const connectionsLink = region.getByRole('link', {
            name: translate(DEVICES_NS, 'details.connections.viewAllOf', { device: 'iphone-guest' }),
            exact: true,
          });
          await expect(connectionsLink).toHaveAttribute('href', '/connections?source=192.168.1.120');

          // Keyboard Escape from inside the expanded region closes it and restores focus to toggle.
          const closeButton = region.getByRole('button', {
            name: translate(DEVICES_NS, 'details.closeOf', { device: 'iphone-guest' }),
            exact: true,
          });
          await closeButton.focus();
          await page.keyboard.press('Escape');
          await expect(region).toBeHidden();
          await expect(toggle).toBeFocused();

          // No horizontal overflow on mobile or desktop.
          const overflow = await page
            .locator('html')
            .evaluate((el: { scrollWidth: number; clientWidth: number }) => el.scrollWidth > el.clientWidth);
          expect(overflow).toBe(false);

          // Device without IP shows unattributable source rule note, missing address state, and no Add rule action.
          const printerToggle = page.getByRole('button', {
            name: translate(DEVICES_NS, 'row.detailsOf', { device: 'Принтер' }),
            exact: true,
          });
          await printerToggle.click();
          const printerRegion = page.getByRole('region', {
            name: translate(DEVICES_NS, 'details.regionLabel', { device: 'Принтер' }),
            exact: true,
          });
          await expect(
            printerRegion.getByText(translate(DEVICES_NS, 'details.rules.unknownHeading'), { exact: true })
          ).toBeVisible();
          await expect(
            printerRegion.getByText(translate(DEVICES_NS, 'details.connections.noAddressTitle'), { exact: true })
          ).toBeVisible();
          await expect(
            printerRegion.getByRole('link', { name: translate(DEVICES_NS, 'details.addRule'), exact: true })
          ).toHaveCount(0);
        });

        await test.step('open Connections filtered to the device', async () => {
          const toggle = page.getByRole('button', {
            name: translate(DEVICES_NS, 'row.detailsOf', { device: 'iphone-guest' }),
            exact: true,
          });
          await toggle.click();
          const region = page.getByRole('region', {
            name: translate(DEVICES_NS, 'details.regionLabel', { device: 'iphone-guest' }),
            exact: true,
          });
          await region
            .getByRole('link', {
              name: translate(DEVICES_NS, 'details.connections.viewAllOf', { device: 'iphone-guest' }),
              exact: true,
            })
            .click();

          await expect(page).toHaveURL(/\/connections\?source=192\.168\.1\.120/);
          await page.goBack();
          await expect(page).toHaveURL(/\/devices/);
        });

        await test.step('Add rule opens Simple Routes preselected; Cancel restores device context without draft edits', async () => {
          const toggle = page.getByRole('button', {
            name: translate(DEVICES_NS, 'row.detailsOf', { device: 'iphone-guest' }),
            exact: true,
          });
          if ((await toggle.getAttribute('aria-expanded')) !== 'true') {
            await toggle.click();
          }

          const region = page.getByRole('region', {
            name: translate(DEVICES_NS, 'details.regionLabel', { device: 'iphone-guest' }),
            exact: true,
          });
          await region.getByRole('link', { name: translate(DEVICES_NS, 'details.addRule'), exact: true }).click();

          await expect(page).toHaveURL(/\/config\/simple\?device=aa%3Abb%3Acc%3A00%3A01%3A04&from=devices/);

          const dialog = page.getByRole('dialog', {
            name: translate(RULE_CUSTOM_ADD_NS, 'custom.deviceTitle'),
            exact: true,
          });
          await expect(dialog).toBeVisible();
          await expect(dialog).toContainText('iphone-guest · 192.168.1.120');
          await expect(
            dialog.getByText(translate(RULE_CUSTOM_ADD_NS, 'custom.dynamic', { ip: '192.168.1.120' }), { exact: true })
          ).toBeVisible();

          await dialog.getByRole('button', { name: translate(SHARED_NS, 'action.cancel'), exact: true }).click();

          await expect(page).toHaveURL(/\/devices\?device=aa%3Abb%3Acc%3A00%3A01%3A04&details=true/);
          await expect(region).toBeVisible();
          await expect(
            region.getByText(translate(DEVICES_NS, 'details.rules.draftBadge'), { exact: true })
          ).toHaveCount(0);
          expect(applyCalls).toHaveLength(0);
        });

        await test.step('submitting stages only into draft without Apply and preserves return path to device', async () => {
          const region = page.getByRole('region', {
            name: translate(DEVICES_NS, 'details.regionLabel', { device: 'iphone-guest' }),
            exact: true,
          });
          await region.getByRole('link', { name: translate(DEVICES_NS, 'details.addRule'), exact: true }).click();

          const dialog = page.getByRole('dialog', {
            name: translate(RULE_CUSTOM_ADD_NS, 'custom.deviceTitle'),
            exact: true,
          });
          await expect(dialog).toBeVisible();

          await dialog
            .getByRole('textbox', { name: translate(RULE_CUSTOM_ADD_NS, 'custom.addressOptional'), exact: true })
            .fill('media.example.com');

          const outboundSelect = dialog.getByRole('combobox', {
            name: translate(RULE_CUSTOM_ADD_NS, 'custom.outbound'),
            exact: true,
          });
          await outboundSelect.click();
          await page.getByRole('option', { name: 'proxy', exact: true }).click();

          await dialog.getByRole('button', { name: translate(SHARED_NS, 'action.addToDraft'), exact: true }).click();

          await expect(dialog).toBeHidden();
          expect(applyCalls).toHaveLength(0);

          const backLink = page.getByRole('link', {
            name: translate(SIMPLE_ROUTES_NS, 'list.backToDevice'),
            exact: true,
          });
          await expect(backLink).toBeVisible();
          await backLink.click();

          await expect(page).toHaveURL(/\/devices\?device=aa%3Abb%3Acc%3A00%3A01%3A04&details=true/);
          await expect(region).toBeVisible();
          await expect(
            region.getByText(translate(DEVICES_NS, 'details.rules.draftBadge'), { exact: true })
          ).toBeVisible();
          expect(applyCalls).toHaveLength(0);
        });
      }
    );
  });
}
