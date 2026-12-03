import type { Page, TestInfo } from '@playwright/test';

import { DEVICE_ROUTE_NS } from '../src/features/Device/DeviceRoute/i18n/DeviceRoute.namespace.generated.ts';
import { RULE_CUSTOM_ADD_NS } from '../src/features/Rule/RuleCustomAdd/i18n/RuleCustomAdd.namespace.generated.ts';
import { DEVICES_NS } from '../src/pages/Devices/i18n/Devices.namespace.generated.ts';
import { SIMPLE_ROUTES_NS } from '../src/pages/SimpleRoutes/i18n/SimpleRoutes.namespace.generated.ts';
import type { InterceptionImpactWire } from '../src/shared/api/daemon.generated.ts';
import { SHARED_NS } from '../src/shared/i18n/Shared.namespace.generated.ts';
import type { Language } from '../src/shared/lib/i18nConfig.ts';
import { E2E_TAG, expect, test, translate } from './fixtures/index.ts';
import {
  DATAPLANE_PREVIEW_PATH,
  INTERCEPTION_THEMES,
  INTERCEPTION_VIEWPORTS,
  OTHER_ADDRESS,
  SUBNET_FIXTURE,
  TV_ADDRESS,
  TV_SUBNET,
  mockInterceptionPreview,
  reviewedCandidate,
  watchInterceptionRequests,
} from './lib/interceptionPreview.ts';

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

const TV = 'tv-living';
const LAPTOP = 'laptop';
const EXACT_IMPACT = {
  status: 'removed',
  reason: 'no_longer_listed_by_address',
  address: TV_ADDRESS,
} satisfies InterceptionImpactWire;
const UNKNOWN_IMPACT = { status: 'unknown', reason: 'unavailable_address' } satisfies InterceptionImpactWire;
const PRECONDITION_FAILED = 412;
const SERVER_ERROR = 500;

function devicesInterception(page: Page, language: Language = 'en') {
  const text = (key: string, values?: Partial<Record<string, string | number>>) =>
    translate(DEVICE_ROUTE_NS, key, values, language);
  const dialog = page.getByRole('alertdialog');

  return {
    dialog,
    text,
    toggle: (device: string) => page.getByRole('switch', { name: text('switch.label', { device }), exact: true }),
    apply: dialog.getByRole('button', { name: text('dialog.apply'), exact: true }),
    cancel: dialog.getByRole('button', { name: text('dialog.cancel'), exact: true }),
    notice: dialog.getByRole('status'),
    keep: page.getByRole('button', { name: text('bar.submit'), exact: true }),
    applyList: page.getByRole('button', { name: text('subnets.apply'), exact: true }),
  };
}

async function captureReview(page: Page, testInfo: TestInfo, state: string) {
  const path = testInfo.outputPath(`${state}.png`);
  await page.screenshot({ path });
  await testInfo.attach(state, { path, contentType: 'image/png' });
}

for (const viewport of INTERCEPTION_VIEWPORTS) {
  for (const theme of INTERCEPTION_THEMES) {
    const language: Language = theme === 'dark' ? 'ru' : 'en';

    test.describe(`Devices interception at ${String(viewport.width)} px in ${theme}`, () => {
      test.use({ viewport, colorScheme: theme, locale: language });

      test('reviews each interception impact before any write', { tag: E2E_TAG.Mock }, async ({ page }, testInfo) => {
        const requests = watchInterceptionRequests(page);
        const devices = devicesInterception(page, language);
        const tv = devices.toggle(TV);
        let impact: InterceptionImpactWire = EXACT_IMPACT;
        await page.addInitScript((value) => {
          localStorage.setItem('theme', value);
        }, theme);
        await mockInterceptionPreview(page, () => impact);
        await page.goto('/devices');
        await expect(page.locator('html')).toHaveAttribute('lang', language);
        await expect(page.locator('html')).toHaveCSS('color-scheme', theme);

        await test.step('review removal of the current device address and cancel with the keyboard', async () => {
          await expect(tv).toBeEnabled();
          await tv.press('Space');
          await expect(devices.dialog).toHaveAccessibleName(devices.text('dialog.off', { device: TV }));
          await expect(devices.notice).toHaveAttribute('aria-live', 'polite');
          await expect(devices.notice).toContainText(devices.text('preview.removed'));
          await expect(devices.notice).toContainText(devices.text('preview.removedAddress', { address: TV_ADDRESS }));
          await expect(devices.apply).toBeInViewport();
          await expect(devices.cancel).toBeInViewport();
          await expect(devices.cancel).toBeFocused();
          await captureReview(page, testInfo, 'exact-address-removal');
          await page.keyboard.press('Tab');
          await expect(devices.apply).toBeFocused();
          await page.keyboard.press('Shift+Tab');
          await expect(devices.cancel).toBeFocused();
          await page.keyboard.press('Shift+Tab');
          await expect(devices.apply).toBeFocused();
          await page.keyboard.press('Escape');
          await expect(devices.dialog).toBeHidden();
          await expect(tv).toBeFocused();
          await expect(tv).toBeChecked();
          expect(requests.writes).toHaveLength(0);
        });

        await test.step('keep the normal confirmation when this device stays intercepted', async () => {
          impact = { status: 'retained' };
          const laptop = devices.toggle(LAPTOP);
          await laptop.click();
          await expect(devices.apply).toBeEnabled();
          await expect(devices.notice).toBeEmpty();
          await captureReview(page, testInfo, 'retained');
          await devices.cancel.click();
          await expect(devices.dialog).toBeHidden();
          await expect(laptop).toBeFocused();
          expect(requests.writes).toHaveLength(0);
        });

        await test.step('show uncertainty without guessing a client address', async () => {
          impact = UNKNOWN_IMPACT;
          await tv.click();
          await expect(devices.notice).toContainText(devices.text('preview.unknown'));
          await expect(devices.notice).toContainText(devices.text('preview.unavailableAddress'));
          await expect(devices.notice).not.toContainText(TV_ADDRESS);
          await expect(devices.apply).toBeEnabled();
          await captureReview(page, testInfo, 'unavailable-address');
          await devices.cancel.click();
          await expect(devices.dialog).toBeHidden();
          expect(requests.writes).toHaveLength(0);
        });

        await test.step('explain both exclusion from a kept subnet and removal of its last matching subnet', async () => {
          impact = { status: 'removed', reason: 'explicit_exclusion', address: TV_ADDRESS, subnet: TV_SUBNET };
          await page.goto(SUBNET_FIXTURE);
          await expect(tv).toBeEnabled();
          await tv.click();
          await expect(devices.notice).toContainText(
            devices.text('preview.excludedByAddressInSubnet', { address: TV_ADDRESS, subnet: TV_SUBNET })
          );
          expect(reviewedCandidate(requests.previews.at(-1))).toMatchObject({
            base: '"dataplane-1"',
            body: { model: { source_ip: [TV_SUBNET], source_ip_exclude: [`${TV_ADDRESS}/32`] } },
          });
          await captureReview(page, testInfo, 'explicit-exclusion-from-subnet');
          await devices.cancel.click();
          await expect(devices.dialog).toBeHidden();

          impact = { status: 'removed', reason: 'no_longer_listed_by_subnet', address: TV_ADDRESS, subnet: TV_SUBNET };
          await page
            .getByRole('button', {
              name: translate(SHARED_NS, 'tokenInput.remove', { value: TV_SUBNET }, language),
              exact: true,
            })
            .click();
          await devices.applyList.click();
          await expect(devices.notice).toContainText(
            devices.text('preview.removedSubnet', { address: TV_ADDRESS, subnet: TV_SUBNET })
          );
          expect(reviewedCandidate(requests.previews.at(-1))).toMatchObject({
            base: '"dataplane-1"',
            body: { model: { source_ip: [] } },
          });
          await captureReview(page, testInfo, 'last-matching-subnet-removed');
          await devices.cancel.click();
          await expect(devices.dialog).toBeHidden();
          expect(requests.writes).toHaveLength(0);
        });

        await test.step('write the exact model and version reviewed, then confirm the change', async () => {
          impact = EXACT_IMPACT;
          await page.goto('/devices');
          await expect(tv).toBeEnabled();
          await tv.click();
          await expect(devices.notice).toContainText(devices.text('preview.removed'));
          const reviewed = reviewedCandidate(requests.previews.at(-1));
          expect(reviewed).toMatchObject({ base: '"dataplane-1"', body: { model: { source_ip: [OTHER_ADDRESS] } } });
          await devices.apply.click();
          await expect(devices.keep).toBeInViewport();
          expect(requests.writes).toHaveLength(1);
          expect(reviewedCandidate(requests.writes[0])).toEqual(reviewed);
          await devices.keep.click();
          await expect(devices.keep).toBeHidden();
          await expect(tv).not.toBeChecked();
        });
      });
    });
  }
}

test(
  'keeps Apply blocked after a failed or stale preview and ignores a superseded result',
  { tag: E2E_TAG.Mock },
  async ({ page }) => {
    const requests = watchInterceptionRequests(page);
    const devices = devicesInterception(page);
    const tv = devices.toggle(TV);
    let response: Parameters<typeof mockInterceptionPreview>[1] = () => ({ status: SERVER_ERROR, code: 'internal' });
    await mockInterceptionPreview(page, async () => response());
    await page.goto('/devices');

    await test.step('offer a retry without submitting the candidate', async () => {
      await expect(tv).toBeEnabled();
      await tv.click();
      await expect(devices.notice).toContainText(devices.text('preview.failed'));
      await expect(devices.apply).toBeDisabled();
      const failed = reviewedCandidate(requests.previews.at(-1));
      response = () => EXACT_IMPACT;
      await devices.dialog.getByRole('button', { name: devices.text('preview.retry'), exact: true }).click();
      await expect(devices.notice).toContainText(devices.text('preview.removed'));
      expect(reviewedCandidate(requests.previews.at(-1))).toEqual(failed);
      await devices.cancel.click();
      await expect(devices.dialog).toBeHidden();
    });

    await test.step('require a new review after a stale version', async () => {
      response = () => ({ status: PRECONDITION_FAILED, code: 'dataplane_modified' });
      await tv.click();
      await expect(devices.notice).toContainText(devices.text('scope.reviewChanged'));
      await expect(devices.apply).toBeDisabled();
      await expect(devices.dialog.getByRole('button', { name: devices.text('preview.retry') })).toBeHidden();
      await devices.cancel.click();
      await expect(devices.dialog).toBeHidden();
    });

    await test.step('cancel a pending preview, reopen and ignore the previous response', async () => {
      let releasePreview!: (impact: InterceptionImpactWire) => void;
      const pending = new Promise<InterceptionImpactWire>((resolve) => {
        releasePreview = resolve;
      });
      let entered = false;
      response = async () => {
        entered = true;
        return pending;
      };
      await tv.press('Space');
      await expect.poll(() => entered).toBe(true);
      await expect(devices.notice).toHaveText(devices.text('preview.checking'));
      await expect(devices.apply).toBeDisabled();
      await expect(devices.cancel).toBeFocused();
      await page.keyboard.press('Escape');
      await expect(tv).toBeFocused();

      response = () => UNKNOWN_IMPACT;
      await tv.press('Space');
      await expect(devices.notice).toContainText(devices.text('preview.unknown'));
      const completed = page.waitForResponse(
        (result) => result.request().method() === 'POST' && new URL(result.url()).pathname === DATAPLANE_PREVIEW_PATH
      );
      releasePreview(EXACT_IMPACT);
      expect(await (await completed).json()).toEqual({ interception_impact: EXACT_IMPACT });
      await expect(devices.notice).toContainText(devices.text('preview.unknown'));
      await expect(devices.notice).not.toContainText(devices.text('preview.removed'));
      await expect(devices.cancel).toBeFocused();
      await expect(devices.apply).toBeEnabled();
      expect(requests.writes).toHaveLength(0);
    });
  }
);
