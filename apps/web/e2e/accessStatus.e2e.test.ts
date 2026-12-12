import type { Page } from '@playwright/test';

import { ACCESS_STATUS_NS } from '../src/features/Access/AccessStatus/i18n/AccessStatus.namespace.generated.ts';
import { E2E_TAG, expect, test, translate } from './fixtures/index.ts';

const PAGE_WIDTH = 'document.documentElement.scrollWidth';
const SHA256_95 = '4F:8A:12:9C:33:E1:7B:04:55:D2:6A:9E:10:FC:8B:44:21:7C:A3:5E:90:11:BD:6F:34:E8:09:CA:77:51:2B:8D';

const STRESS_PAYLOAD = {
  observed: {
    listeners: {
      bound: ['0.0.0.0:8088', '[fd00:1234:5678:9abc::1]:8088', '192.168.1.1:8088'],
      failed: ['192.168.2.1:8088', '[fd00:dead:beef::2]:8088'],
      wildcard: true,
    },
    restrictions: {
      host_policy: 'ip_and_localhost',
      origin_policy: 'same_host',
      allowed_origin: 'https://panel-staging-very-long-hostname.internal.localdomain.example:5173',
      allowed_origin_host: 'panel-staging-very-long-hostname.internal.localdomain.example',
    },
    tls: {
      enabled: true,
      source: 'daemon_ca',
      redirect_http: true,
      hosts: ['127.0.0.1', '192.168.1.1', '::1', 'fd00:1234:5678:9abc::1', 'localhost'],
      expires_at: '2028-09-14T12:00:00Z',
      ca_url: '/metabox-ca.crt',
      ca_sha256: SHA256_95,
      ca_expires_at: '2036-06-15T12:00:00Z',
    },
  },
  configured: {
    status: 'invalid',
    listen_mode: 'interfaces',
    listen_interfaces: ['lan', 'guest', 'iot_vlan_20'],
    listen_port: 8443,
    https_enabled: false,
    tls_source: 'none',
    invalid_fields: ['https_key'],
  },
  drift: ['listen_port', 'https'],
};

const CUSTOM_TLS_PAYLOAD = {
  observed: {
    listeners: {
      bound: ['192.168.1.1:8443'],
      failed: [],
      wildcard: false,
    },
    restrictions: {
      host_policy: 'ip_and_localhost',
      origin_policy: 'same_host',
    },
    tls: {
      enabled: true,
      source: 'custom',
      redirect_http: true,
      hosts: ['192.168.1.1', 'router.local'],
      expires_at: '2027-04-01T00:00:00Z',
    },
  },
  configured: {
    status: 'available',
    listen_mode: 'address',
    listen_address: '192.168.1.1',
    listen_port: 8443,
    https_enabled: true,
    tls_source: 'custom',
  },
  drift: [],
};

async function overrideAccessMock(page: Page, snippet: string) {
  await page.unroute((url) => url.pathname === '/mocks/browser.ts');
  await page.route(
    (url) => url.pathname === '/mocks/browser.ts',
    async (route) => {
      const response = await route.fetch();
      await route.fulfill({ response, body: `${await response.text()}\n${snippet}` });
    }
  );
}

test(
  'shows effective panel listeners, restrictions, daemon CA fingerprint, and saved UCI in Settings → Access',
  { tag: E2E_TAG.Mock },
  async ({ page, settingsPage }) => {
    await settingsPage.goto();

    const card = page.getByRole('region', { name: translate(ACCESS_STATUS_NS, 'title') });
    await expect(card).toBeVisible();
    await expect(card.getByText('192.168.1.1:8088')).toBeVisible();
    await expect(card.getByText(SHA256_95)).toBeVisible();
    await expect(card.getByRole('link', { name: /\/metabox-ca\.crt/ })).toHaveAttribute('href', '/metabox-ca.crt');
    await expect(card.getByText(/listen_interface/)).toBeVisible();
  }
);

test(
  'stress dataset with wildcard, IPv6, bind failures, 95-char SHA-256, drift, and invalid UCI wraps without horizontal overflow',
  { tag: E2E_TAG.Mock },
  async ({ page, settingsPage }) => {
    await overrideAccessMock(
      page,
      `worker.use(http.get('/api/access', () => HttpResponse.json(${JSON.stringify(STRESS_PAYLOAD)})));`
    );

    const viewports = [
      { width: 1440, height: 1000, zoom: '100%', theme: 'dark', lang: 'en' },
      { width: 375, height: 812, zoom: '100%', theme: 'light', lang: 'ru' },
      { width: 320, height: 640, zoom: '100%', theme: 'dark', lang: 'en' },
      { width: 375, height: 812, zoom: '200%', theme: 'light', lang: 'ru' },
    ] as const;

    for (const vp of viewports) {
      await test.step(`${String(vp.width)}×${String(vp.height)} ${vp.zoom} ${vp.theme} ${vp.lang}`, async () => {
        await page.setViewportSize({ width: vp.width, height: vp.height });
        await page.addInitScript(
          `window.localStorage.setItem('theme', ${JSON.stringify(vp.theme)}); window.localStorage.setItem('metabox.language', ${JSON.stringify(vp.lang)});`
        );
        await settingsPage.goto();

        if (vp.zoom !== '100%') {
          await page.evaluate(`document.documentElement.style.fontSize = '${vp.zoom}'`);
        }

        const expectedTitle = vp.lang === 'ru' ? 'Адреса и HTTPS' : 'Listeners and HTTPS';
        const card = page.getByRole('region', { name: expectedTitle });
        await expect(card.getByText(SHA256_95)).toBeVisible();
        await expect(card.getByText('[fd00:1234:5678:9abc::1]:8088')).toBeVisible();
        await expect(card.getByText(/https_key/)).toBeVisible();

        expect(await page.evaluate<number>(PAGE_WIDTH)).toBeLessThanOrEqual(vp.width);
      });
    }
  }
);

test('custom TLS certificate omits /metabox-ca.crt download', { tag: E2E_TAG.Mock }, async ({ page, settingsPage }) => {
  await overrideAccessMock(
    page,
    `worker.use(http.get('/api/access', () => HttpResponse.json(${JSON.stringify(CUSTOM_TLS_PAYLOAD)})));`
  );

  await settingsPage.goto();
  const card = page.getByRole('region', { name: translate(ACCESS_STATUS_NS, 'title') });
  await expect(card.getByText('192.168.1.1, router.local')).toBeVisible();
  await expect(card.getByRole('link', { name: /\/metabox-ca\.crt/ })).toHaveCount(0);
});

test(
  'read_failed keeps observed listeners visible and retries',
  { tag: E2E_TAG.Mock },
  async ({ page, settingsPage }) => {
    const failedPayload = { ...CUSTOM_TLS_PAYLOAD, configured: { status: 'read_failed' }, drift: [] };
    await overrideAccessMock(
      page,
      `let accessCalls = 0; worker.use(http.get('/api/access', () => { accessCalls += 1; return HttpResponse.json(accessCalls === 1 ? ${JSON.stringify(failedPayload)} : ${JSON.stringify(CUSTOM_TLS_PAYLOAD)}); }));`
    );

    await settingsPage.goto();
    const card = page.getByRole('region', { name: translate(ACCESS_STATUS_NS, 'title') });
    await expect(card.getByText('192.168.1.1:8443')).toBeVisible();
    await card.getByRole('button', { name: translate(ACCESS_STATUS_NS, 'configured.retry') }).click();
    await expect(card.getByText(/listen_addr/)).toBeVisible();
  }
);

test(
  '404 not_found hides the card without breaking Settings → Access',
  { tag: E2E_TAG.Mock },
  async ({ page, settingsPage }) => {
    await overrideAccessMock(
      page,
      `worker.use(http.get('/api/access', () => HttpResponse.json({ code: 'not_found', message: 'not found' }, { status: 404 })));`
    );

    await settingsPage.goto();
    await expect(page.getByRole('region', { name: translate(ACCESS_STATUS_NS, 'title') })).toHaveCount(0);
  }
);
