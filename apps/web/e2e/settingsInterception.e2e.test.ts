import type { Response } from '@playwright/test';

import { DATAPLANE_SETTINGS_NS } from '../src/features/Dataplane/DataplaneSettings/i18n/DataplaneSettings.namespace.generated.ts';
import { DataplaneSchema } from '../src/shared/api/daemon.generated.ts';
import { E2E_TAG, expect, test, translate } from './fixtures/index.ts';
import { DATAPLANE_PATH, reviewedCandidate, watchInterceptionRequests } from './lib/interceptionPreview.ts';
import { mockSettingsInterception } from './lib/settingsInterception.ts';

const CONFIRM_WINDOW_MS = 60_000;
const VIEWPORTS = [
  { viewport: { width: 1440, height: 1000 }, theme: 'dark' },
  { viewport: { width: 375, height: 812 }, theme: 'light' },
] as const;
const SAVED_INTERFACES = ['br-lan', 'br-retired'];
const PRESERVED = {
  source_ip_exclude: ['192.168.1.42'],
  source_mac_exclude: ['AA:BB:CC:00:01:99'],
  wan_direct_cidr: ['198.51.100.0/24'],
  ipv6: true,
  lan_interface: SAVED_INTERFACES,
};

function isDataplaneRead(response: Response) {
  return response.request().method() === 'GET' && new URL(response.url()).pathname === DATAPLANE_PATH;
}

for (const { viewport, theme } of VIEWPORTS) {
  test.describe(`Settings interception at ${String(viewport.width)} px in ${theme}`, () => {
    test.use({ viewport, colorScheme: theme });

    test.beforeEach(async ({ page }) => {
      await page.addInitScript((value) => {
        localStorage.setItem('theme', value);
      }, theme);
    });

    test(
      'reviews the exact VLAN and DNS candidate, confirms it, and preserves fields owned elsewhere',
      { tag: E2E_TAG.Mock },
      async ({ page, settingsInterception: settings }, testInfo) => {
        const requests = watchInterceptionRequests(page);
        await mockSettingsInterception(page, { model: PRESERVED });
        const savedRead = page.waitForResponse(isDataplaneRead);
        await settings.goto();
        const saved = DataplaneSchema.parse(await (await savedRead).json());
        await settings.edit.press('Enter');
        await expect(settings.enabled).toBeFocused();
        await expect(settings.network('lan', 'br-lan')).toBeChecked();
        await expect(settings.savedNetwork('br-retired')).toBeChecked();
        await expect(settings.network('offline', 'br-offline')).toBeDisabled();
        await expect(settings.network('unclassified', 'eth2.30')).toBeDisabled();
        await expect(settings.network('wan', 'eth1')).toHaveCount(0);
        await expect(settings.network('loopback', 'lo')).toHaveCount(0);
        const guest = settings.network('guest', 'br-guest.20');
        await guest.check();
        await settings.dns.uncheck();

        await test.step('review without writing and preserve the draft after dismissal', async () => {
          await settings.review.press('Enter');
          await expect(settings.reviewTitle).toBeInViewport();
          await expect(settings.reviewTitle).toBeFocused();
          await expect(settings.preview).toContainText('br-retired');
          await expect(settings.preview).toContainText(translate(DATAPLANE_SETTINGS_NS, 'networkWarning'));
          await expect(settings.preview).toContainText('br-guest.20');
          await expect(settings.start).toBeEnabled();
          expect(requests.writes).toHaveLength(0);
          const path = testInfo.outputPath('settings-interception-review.png');
          await page.screenshot({ path });
          await testInfo.attach('settings-interception-review', { path, contentType: 'image/png' });
          await page.keyboard.press('Escape');
          await expect(settings.review).toBeFocused();
          await expect(guest).toBeChecked();
          await expect(settings.dns).not.toBeChecked();
        });

        await test.step('apply exactly the reviewed model and confirm through the shared bar', async () => {
          await settings.review.click();
          await expect(settings.start).toBeEnabled();
          const reviewed = reviewedCandidate(requests.previews.at(-1));
          expect(reviewed).toEqual({
            base: '"dataplane-1"',
            body: {
              model: {
                ...saved.model,
                dns_hijack: false,
                lan_interface: [...SAVED_INTERFACES, 'br-guest.20'],
              },
            },
          });
          await settings.start.press('Enter');
          await expect(settings.keep).toBeVisible();
          expect(requests.writes).toHaveLength(1);
          expect(reviewedCandidate(requests.writes[0])).toEqual(reviewed);
          await expect(settings.progress).toBeFocused();
          const refreshed = page.waitForResponse(isDataplaneRead);
          await page.keyboard.press('Tab');
          await expect(settings.keep).toBeFocused();
          await settings.keep.press('Enter');
          await expect(settings.keep).toBeHidden();
          expect(await (await refreshed).json()).toMatchObject({
            model: { ...PRESERVED, dns_hijack: false, lan_interface: [...SAVED_INTERFACES, 'br-guest.20'] },
          });
          await settings.edit.click();
          await expect(guest).toBeChecked();
          await expect(settings.dns).not.toBeChecked();
          expect(
            await page
              .locator('html')
              .evaluate(
                (element: { scrollWidth: number; clientWidth: number }) => element.scrollWidth > element.clientWidth
              )
          ).toBe(false);
        });
      }
    );

    test(
      'restores saved settings when the daemon confirmation deadline expires',
      { tag: E2E_TAG.Mock },
      async ({ page, settingsInterception: settings }) => {
        await page.clock.install();
        await mockSettingsInterception(page, { model: PRESERVED });
        const savedRead = page.waitForResponse(isDataplaneRead);
        await settings.goto();
        const saved = DataplaneSchema.parse(await (await savedRead).json());
        await settings.edit.click();
        await settings.dns.uncheck();
        await settings.review.click();
        await expect(settings.start).toBeEnabled();
        await expect(settings.preview).not.toContainText(translate(DATAPLANE_SETTINGS_NS, 'networkWarning'));
        const pendingRead = page.waitForResponse(isDataplaneRead);
        await settings.start.click();
        await expect(settings.keep).toBeVisible();
        expect(await (await pendingRead).json()).toMatchObject({ model: { dns_hijack: false } });

        const refreshed = page.waitForResponse(isDataplaneRead);
        await page.clock.fastForward(CONFIRM_WINDOW_MS);
        await expect(settings.rolledBack).toBeVisible();
        await expect(settings.keep).toBeHidden();
        expect(await (await refreshed).json()).toEqual(saved);
        await settings.edit.click();
        await expect(settings.dns).toBeChecked();
        await expect(settings.network('guest', 'br-guest.20')).not.toBeChecked();
      }
    );

    test(
      'retains the local draft after a stale write is rejected without starting a transaction',
      { tag: E2E_TAG.Mock },
      async ({ page, settingsInterception: settings }) => {
        const requests = watchInterceptionRequests(page);
        await mockSettingsInterception(page, { applyFailure: true, model: PRESERVED });
        await settings.goto();
        await settings.edit.click();
        await settings.dns.uncheck();
        await settings.review.click();
        await expect(settings.start).toBeEnabled();
        await settings.start.click();

        await expect(settings.region).toContainText(translate(DATAPLANE_SETTINGS_NS, 'applyFailed'));
        await expect(settings.keep).toBeHidden();
        await expect(settings.dns).not.toBeChecked();
        expect(requests.writes).toHaveLength(1);
        expect(reviewedCandidate(requests.writes[0]).body).toMatchObject({
          model: { ...PRESERVED, dns_hijack: false },
        });
        await settings.cancel.click();
        await settings.edit.click();
        await expect(settings.dns).toBeChecked();
      }
    );
  });
}

test(
  'allows DNS-only changes while inventory is unavailable without dropping missing saved interfaces',
  { tag: E2E_TAG.Mock },
  async ({ page, settingsInterception: settings }) => {
    const requests = watchInterceptionRequests(page);
    await mockSettingsInterception(page, { inventoryUnavailable: true, model: PRESERVED });
    await settings.goto();
    await settings.edit.click();
    await expect(settings.region).toContainText(translate(DATAPLANE_SETTINGS_NS, 'inventoryUnavailable'));
    await expect(settings.retry).toBeEnabled();
    await expect(settings.savedNetwork('br-retired')).toBeDisabled();
    await settings.dns.uncheck();
    await settings.review.click();
    await expect(settings.start).toBeEnabled();
    await settings.start.click();
    await expect(settings.keep).toBeVisible();
    expect(reviewedCandidate(requests.writes[0]).body).toMatchObject({
      model: { ...PRESERVED, dns_hijack: false },
    });
    await settings.keep.click();
    await expect(settings.keep).toBeHidden();
  }
);

test(
  'keeps readable settings read-only when firewall observation is unavailable',
  { tag: E2E_TAG.Mock },
  async ({ page, settingsInterception: settings }) => {
    const requests = watchInterceptionRequests(page);
    await mockSettingsInterception(page, { observationUnavailable: true });
    await settings.goto();
    await expect(settings.region).toContainText('br-lan');
    await expect(settings.edit).toBeDisabled();
    expect(requests.writes).toHaveLength(0);
  }
);

test(
  'reports a failed rollback without claiming the previous settings were restored',
  { tag: E2E_TAG.Mock },
  async ({ page, settingsInterception: settings }) => {
    await mockSettingsInterception(page, { transactionFailure: 'rollback' });
    await settings.goto();
    await settings.edit.click();
    await settings.dns.uncheck();
    await settings.review.click();
    await expect(settings.start).toBeEnabled();
    await settings.start.click();

    await expect(settings.failedRollback).toBeVisible();
    await expect(settings.rolledBack).toBeHidden();
    await expect(settings.keep).toBeHidden();
    await settings.edit.click();
    await expect(settings.dns).not.toBeChecked();
  }
);

test(
  'does not claim rollback from the browser countdown when contact with the daemon is lost',
  { tag: E2E_TAG.Mock },
  async ({ page, settingsInterception: settings }) => {
    await page.clock.install();
    await mockSettingsInterception(page, { transactionFailure: 'contact' });
    await settings.goto();
    await settings.edit.click();
    await settings.dns.uncheck();
    await settings.review.click();
    await expect(settings.start).toBeEnabled();
    await settings.start.click();
    await expect(settings.keep).toBeVisible();

    await page.clock.fastForward(CONFIRM_WINDOW_MS);
    await expect(settings.unreachable).toBeVisible();
    await expect(settings.rolledBack).toBeHidden();
    await expect(settings.progress).toBeVisible();
  }
);

test(
  'keeps Settings actions and the review inside a 320 px viewport with doubled text',
  { tag: E2E_TAG.Mock },
  async ({ page, settingsInterception: settings }) => {
    await page.setViewportSize({ width: 320, height: 812 });
    await mockSettingsInterception(page, { model: PRESERVED });
    await settings.goto();
    await page.locator('html').evaluate((element: { style: { fontSize: string } }) => {
      element.style.fontSize = '200%';
    });
    await expect(settings.edit).toBeVisible();
    await expect
      .poll(async () =>
        settings.region.evaluate(
          (element: { scrollWidth: number; clientWidth: number }) => element.scrollWidth <= element.clientWidth
        )
      )
      .toBe(true);
    await settings.edit.click();
    await settings.network('guest', 'br-guest.20').check();
    await settings.dns.uncheck();
    await expect
      .poll(async () =>
        settings.region.evaluate(
          (element: { scrollWidth: number; clientWidth: number }) => element.scrollWidth <= element.clientWidth
        )
      )
      .toBe(true);
    await settings.review.click();
    await expect(settings.start).toBeEnabled();
    await expect(settings.reviewTitle).toBeFocused();
    await expect(settings.reviewTitle).toBeInViewport();
    await expect
      .poll(async () =>
        settings.preview.evaluate(
          (element: { scrollWidth: number; clientWidth: number }) => element.scrollWidth <= element.clientWidth
        )
      )
      .toBe(true);
  }
);
