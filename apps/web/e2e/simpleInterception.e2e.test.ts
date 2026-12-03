import type { Request, Response } from '@playwright/test';

import { DEVICE_ROUTE_NS } from '../src/features/Device/DeviceRoute/i18n/DeviceRoute.namespace.generated.ts';
import { E2E_TAG, expect, test, translate } from './fixtures/index.ts';
import {
  DATAPLANE_PATH,
  INTERCEPTION_THEMES,
  INTERCEPTION_VIEWPORTS,
  OTHER_ADDRESS,
  TV_ADDRESS,
  mockInterceptionPreview,
  reviewedCandidate,
  watchInterceptionRequests,
} from './lib/interceptionPreview.ts';

const CONFIG = {
  inbounds: [{ type: 'mixed', tag: 'apps', listen: '127.0.0.1', listen_port: 1080 }],
  dns: { servers: [{ type: 'tcp', tag: 'local', server: '192.0.2.53' }] },
  outbounds: [{ type: 'direct', tag: 'direct' }],
  route: { final: 'direct' },
};
const INDENT = 2;
const DRAFT = JSON.stringify(
  { ...CONFIG, inbounds: CONFIG.inbounds.map((inbound) => ({ ...inbound, listen_port: 2080 })) },
  null,
  INDENT
);
const ADDRESS = '127.0.0.1:1080';
const PHONE = { width: 375, height: 812 };
const CONFIRM_WINDOW_MS = 60_000;
const TOTAL_WRITES = 2;

function isDataplaneRead(response: Response) {
  return response.request().method() === 'GET' && new URL(response.url()).pathname === DATAPLANE_PATH;
}

test(
  'Simple keeps the shared JSON draft through interception review, confirmation and rollback',
  { tag: E2E_TAG.Mock },
  async ({ page, simpleRoutesPage: routes, interception, applyBar }) => {
    await page.setViewportSize(PHONE);
    await page.addInitScript({ content: "localStorage.setItem('theme', 'dark')" });
    await page.clock.install();
    const writes: Request[] = [];
    page.on('request', (request) => {
      if (request.method() === 'PUT' && new URL(request.url()).pathname === DATAPLANE_PATH) writes.push(request);
    });
    await routes.openWithConfig(CONFIG);
    await expect(page.locator('html')).toHaveCSS('color-scheme', 'dark');
    await routes.jsonView.click();
    await routes.configText.fill(DRAFT);
    await expect(applyBar.dirty).toBeVisible();
    await routes.simpleView.click();
    await interception.settings.press('Enter');

    await test.step('inspect the saved proxy and review a device selection by keyboard', async () => {
      await interception.proxy.press('Enter');
      await expect(routes.interception.getByText(ADDRESS, { exact: true })).toBeVisible();
      await interception.proxy.press('Space');
      await expect(routes.interception.getByText(ADDRESS, { exact: true })).toBeHidden();
      await expect(interception.proxy).toBeFocused();
      await expect(interception.review).toBeDisabled();
      await interception.picker.press('Enter');
      const laptop = interception.device('laptop');
      await laptop.press('Space');
      await expect(laptop).toBeChecked();
      await interception.review.press('Enter');
      await expect(interception.preview).toContainText('aa:bb:cc:00:01:21');
      await expect(interception.preview).toContainText('192.168.1.180');
      await page.keyboard.press('Escape');
      await expect(interception.review).toBeFocused();
      await expect(laptop).toBeChecked();
      await interception.reset.click();
      await expect(laptop).not.toBeChecked();
      await expect(interception.review).toBeDisabled();
      expect(writes).toHaveLength(0);
    });

    const confirmed = await test.step('choose all explicitly, start its transaction and confirm it', async () => {
      await interception.all.check();
      await interception.review.press('Enter');
      await expect(interception.preview).toContainText(translate(DEVICE_ROUTE_NS, 'scope.allValue'));
      await expect(interception.preview).toContainText('AA:BB:CC:00:01:04');
      expect(writes).toHaveLength(0);
      await expect(interception.start).toBeEnabled();
      await interception.start.press('Enter');
      await expect(interception.keep).toBeVisible();
      expect(writes).toHaveLength(1);
      expect(writes[0]?.headers()['if-match']).toBe('"dataplane-1"');
      const submitted: unknown = writes[0]?.postDataJSON();
      expect(submitted).toMatchObject({
        model: { acl_mode: 'all', source_ip: ['192.168.1.180'], source_mac: ['AA:BB:CC:00:01:04'], dns_hijack: true },
      });
      await expect(interception.review).toBeDisabled();
      await expect(interception.progress).toBeFocused();
      await page.keyboard.press('Tab');
      await expect(interception.keep).toBeFocused();
      await expect(interception.all).toBeChecked();
      const read = page.waitForResponse(isDataplaneRead);
      await interception.keep.press('Enter');
      await expect(interception.keep).toBeHidden();
      await expect(interception.all).toBeChecked();
      await expect(interception.current).toBeFocused();
      const response = await read;
      const scope: unknown = await response.json();
      return { scope, etag: response.headers()['etag'] };
    });

    await test.step('apply only the selected scope and let its confirmation expire', async () => {
      await interception.listed.press('Space');
      await interception.picker.press('Enter');
      const laptop = interception.device('laptop');
      await laptop.press('Space');
      await expect(laptop).toBeChecked();
      await interception.review.press('Enter');
      await expect(interception.preview).toContainText('aa:bb:cc:00:01:21');
      expect(writes).toHaveLength(1);
      const pendingRead = page.waitForResponse(isDataplaneRead);
      await expect(interception.start).toBeEnabled();
      await interception.start.press('Enter');
      await expect(interception.keep).toBeVisible();
      expect(writes).toHaveLength(TOTAL_WRITES);
      expect(writes[1]?.headers()['if-match']).toBe('"dataplane-2"');
      const submitted: unknown = writes[1]?.postDataJSON();
      expect(submitted).toMatchObject({
        model: {
          acl_mode: 'listed',
          source_ip: ['192.168.1.180'],
          source_mac: ['AA:BB:CC:00:01:04', 'aa:bb:cc:00:01:21'],
          dns_hijack: true,
        },
      });
      expect((await pendingRead).headers()['etag']).toBe('"dataplane-3"');
      await expect(interception.listed).toBeChecked();

      const read = page.waitForResponse(isDataplaneRead);
      await page.clock.fastForward(CONFIRM_WINDOW_MS);
      await expect(interception.rolledBack).toBeVisible();
      await expect(interception.keep).toBeHidden();
      await expect(interception.all).toBeChecked();
      const restored = await read;
      expect(restored.headers()['etag']).toBe(confirmed.etag);
      expect(await restored.json()).toEqual(confirmed.scope);
      await routes.jsonView.click();
      await expect(routes.configText).toHaveValue(DRAFT);
      await expect(applyBar.dirty).toBeVisible();
    });
  }
);

for (const viewport of INTERCEPTION_VIEWPORTS) {
  for (const theme of INTERCEPTION_THEMES) {
    test.describe(`Simple interception at ${String(viewport.width)} px in ${theme}`, () => {
      test.use({ viewport, colorScheme: theme });

      test(
        'warns that the reviewed scope removes the current device',
        { tag: E2E_TAG.Mock },
        async ({ page, interception }, testInfo) => {
          const requests = watchInterceptionRequests(page);
          await page.addInitScript((value) => {
            localStorage.setItem('theme', value);
          }, theme);
          await mockInterceptionPreview(page, () => ({
            status: 'removed',
            reason: 'no_longer_listed_by_address',
            address: TV_ADDRESS,
          }));
          await page.goto('/config/simple');
          await expect(page.locator('html')).toHaveCSS('color-scheme', theme);
          await interception.settings.press('Enter');
          await interception.picker.press('Enter');
          const tv = interception.device('tv-living');
          await expect(tv).toBeChecked();
          await tv.press('Space');

          const cancel = interception.preview.getByRole('button', {
            name: translate(DEVICE_ROUTE_NS, 'dialog.cancel'),
            exact: true,
          });

          await test.step('show scope and warning before any write, then cancel the review', async () => {
            await interception.review.press('Enter');
            const notice = interception.preview.getByRole('status');
            await expect(interception.preview).toContainText(translate(DEVICE_ROUTE_NS, 'scope.current'));
            await expect(interception.preview).toContainText(translate(DEVICE_ROUTE_NS, 'scope.proposed'));
            await expect(notice).toContainText(
              translate(DEVICE_ROUTE_NS, 'preview.removedAddress', { address: TV_ADDRESS })
            );
            await expect(cancel).toBeFocused();
            await expect(cancel).toBeInViewport();
            await expect(interception.start).toBeInViewport();
            const path = testInfo.outputPath('simple-address-removal.png');
            await page.screenshot({ path });
            await testInfo.attach('simple-address-removal', { path, contentType: 'image/png' });
            await page.keyboard.press('Escape');
            await expect(interception.review).toBeFocused();
            expect(requests.writes).toHaveLength(0);
          });

          await test.step('start and confirm only the previously reviewed candidate', async () => {
            await interception.review.press('Enter');
            await expect(interception.start).toBeEnabled();
            const reviewed = reviewedCandidate(requests.previews.at(-1));
            expect(reviewed).toMatchObject({
              base: '"dataplane-1"',
              body: { model: { acl_mode: 'listed', source_ip: [OTHER_ADDRESS], source_mac: [] } },
            });
            await interception.start.press('Enter');
            await expect(interception.keep).toBeVisible();
            expect(requests.writes).toHaveLength(1);
            expect(reviewedCandidate(requests.writes[0])).toEqual(reviewed);
            await expect(interception.progress).toBeFocused();
            await page.keyboard.press('Tab');
            await expect(interception.keep).toBeFocused();
            await interception.keep.press('Enter');
            await expect(interception.keep).toBeHidden();
            await expect(tv).not.toBeChecked();
          });
        }
      );
    });
  }
}
