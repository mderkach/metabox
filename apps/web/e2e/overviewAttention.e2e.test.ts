import type { Page } from '@playwright/test';

import { DIAGNOSTICS_NS } from '../src/pages/Diagnostics/i18n/Diagnostics.namespace.generated.ts';
import { OVERVIEW_NS } from '../src/pages/Overview/i18n/Overview.namespace.generated.ts';
import { SHARED_NS } from '../src/shared/i18n/Shared.namespace.generated.ts';
import { E2E_TAG, expect, test, translate } from './fixtures/index.ts';

const MODULE = '/mocks/overviewAttention.ts';
const RECOVERY = '/api/status/recovery';
const PROVIDER = 'provider-one';
const REASON = 'restore cached outbound provider: no servers found';
const DESKTOP = 1440;
const PHONE = 375;
const PHONE_HEIGHT = 667;
const NO_CONTENT = 204;
const SERVICE_UNAVAILABLE = 503;
const SECOND = 1000;
const STATUS_POLL_MS = 5000;
const ALL_PROBLEMS = 6;
const VIEWPORTS = [DESKTOP, PHONE];
const THEMES = ['light', 'dark'] as const;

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

function recoveryRow(page: Page) {
  return page.getByRole('listitem').filter({ has: page.getByRole('heading', { name: new RegExp(PROVIDER) }) });
}

function sharedDaemon() {
  let present = true;

  return async (page: Page) => {
    await page.exposeFunction('hasRecovery', () => present);
    await page.exposeFunction('dismissRecovery', () => {
      present = false;
    });
    await installMock(page, '...scenario.sharedRecoveryHandlers(window.hasRecovery, window.dismissRecovery)');
  };
}

for (const width of VIEWPORTS) {
  for (const theme of THEMES) {
    const language = theme === 'dark' ? 'ru' : 'en';

    test.describe(`Overview at ${String(width)} px in ${theme} (${language})`, () => {
      test.use({ viewport: { width, height: 900 }, colorScheme: theme, locale: language });

      test('resolves the selected group and checks only requested servers', { tag: E2E_TAG.Mock }, async ({ page }) => {
        const checked: string[] = [];
        page.on('request', (req) => {
          const path = new URL(req.url()).pathname;
          if (path.endsWith('/delay')) checked.push(path);
        });
        await page.addInitScript((value) => {
          localStorage.setItem('theme', value);
        }, theme);
        await installMock(page, '...scenario.groupAttentionHandlers()');
        await page.goto('/overview');
        await expect(page.locator('html')).toHaveAttribute('lang', language);
        await expect(page.locator('html')).toHaveCSS('color-scheme', theme);
        const region = page.getByRole('region').filter({ has: page.getByRole('heading', { name: /edge-a/ }) });
        const byServer = (tag: string) =>
          region.getByRole('listitem').filter({
            has: page.getByRole('heading', { name: new RegExp(tag) }),
          });
        const failed = byServer('edge-a');
        const partial = byServer('shoal');
        const slow = byServer('lowland');
        const newServer = byServer('inlet');

        await expect(region.getByRole('heading', { level: 2 })).toContainText('5');
        await expect(failed.getByRole('heading')).toContainText(/edge-a.*edge-b.*edge-c.*edge-d.*2/);
        await expect(failed).not.toContainText(/edge-[ef]/);
        await expect(failed).toContainText(/8.*site-1\.example.*site-2\.example.*6/);
        await expect(partial).toContainText(/1\D+2/);
        await expect(partial).toContainText('news.example');
        await expect(slow).toContainText('100');
        await expect(recoveryRow(page)).toContainText(REASON);
        if (width === PHONE) {
          for (const row of [failed, partial, slow, newServer, recoveryRow(page)]) {
            const heading = await row.getByRole('heading').boundingBox();
            const action = await row.getByRole('button').boundingBox();
            if (heading === null || action === null) throw new Error('Visible row is missing its heading or action');
            expect(action.x).toBe(heading.x);
            expect(action.width).toBe(heading.width);
            expect(action.y).toBeGreaterThanOrEqual(heading.y + heading.height);
          }
        }
        await test.step('inspects the failed peer without switching away from the working server', async () => {
          const details = partial.getByRole('button');
          await details.press('Enter');
          const dialog = page.getByRole('dialog');
          await expect(dialog).toContainText('shoal');
          await page.keyboard.press('Escape');
          await expect(details).toBeFocused();
        });
        expect(checked).toEqual([]);

        await test.step('switches the manual selector to a configured exit', async () => {
          const select = failed.getByRole('button', { name: /direct/ });
          const response = page.waitForResponse(
            (res) => res.url().endsWith('/api/clash/proxies/harbor') && res.request().method() === 'PUT'
          );
          await select.press('Enter');
          const changed = await response;
          expect(changed.request().postDataJSON()).toEqual({ name: 'direct' });
          expect(changed.status()).toBe(NO_CONTENT);
          await expect(select).toBeHidden();
        });

        await test.step('checks the other group members, then the unmeasured server', async () => {
          await slow.getByRole('button').press('Enter');
          await expect
            .poll(() => [...checked].sort())
            .toEqual(['/api/clash/proxies/ridge/delay', '/api/clash/proxies/upland/delay']);
          const probe = newServer.getByRole('button');
          await expect(probe).toBeEnabled();
          await probe.press('Enter');
          await expect(newServer).toBeHidden();
          expect(checked).toContain('/api/clash/proxies/inlet/delay');
        });
      });
    });
  }
}

test(
  'keeps the sole recovery notice on DELETE failure and returns focus after retry',
  { tag: E2E_TAG.Mock },
  async ({ page }) => {
    await page.setViewportSize({ width: PHONE, height: PHONE_HEIGHT });
    await installMock(
      page,
      'http.delete("/api/status/recovery", () => HttpResponse.json({ code: "temporary", message: "Try again" }, { status: 503 }), { once: true }), ...scenario.recoveryOnlyHandlers()'
    );
    await page.goto('/overview');

    const row = recoveryRow(page);
    const attention = page.getByRole('region', { name: new RegExp(translate(OVERVIEW_NS, 'attention.title')) });
    await expect(row).toContainText(REASON);
    await expect(attention.getByRole('listitem')).toHaveCount(1);
    const dismiss = row.getByRole('button');
    const heading = page.getByRole('heading', { level: 1 });
    await dismiss.focus();
    await dismiss.evaluate((button: { scrollIntoView: (options: { block: 'start' }) => void }) => {
      button.scrollIntoView({ block: 'start' });
    });
    await expect(heading).toBeInViewport();
    const rejected = page.waitForResponse((res) => res.url().endsWith(RECOVERY));
    await dismiss.press('Enter');
    expect((await rejected).status()).toBe(SERVICE_UNAVAILABLE);
    await expect(dismiss).toBeFocused();
    await expect(row.getByRole('alert')).toBeVisible();

    const cleared = page.waitForResponse((res) => res.url().endsWith(RECOVERY));
    await dismiss.press('Enter');
    expect((await cleared).status()).toBe(NO_CONTENT);
    await expect(attention).toBeHidden();
    await expect(heading).toBeFocused();
    await expect(heading).toBeInViewport();
  }
);

test('reopens Overview with the dismissed recovery still cleared', { tag: E2E_TAG.Mock }, async ({ page }) => {
  await sharedDaemon()(page);
  await page.goto('/overview');
  const row = recoveryRow(page);
  await expect(row).toContainText(REASON);
  await row.getByRole('button').click();
  await expect(row).toBeHidden();

  const status = page.waitForResponse((res) => res.url().endsWith('/api/status'));
  await page.reload();
  expect(await (await status).json()).not.toHaveProperty('recovery');
  await expect(page.getByRole('table')).toBeVisible();
  await expect(row).toBeHidden();
});

test(
  'clears the notice in an independent client on its next status poll',
  { tag: E2E_TAG.Mock },
  async ({ page, browser }) => {
    const install = sharedDaemon();
    const observer = await browser.newPage({ baseURL: test.info().project.use.baseURL });
    try {
      await install(page);
      await install(observer);
      await observer.clock.install();
      await observer.goto('/overview');
      await expect(recoveryRow(observer)).toContainText(REASON);
      await observer.clock.pauseAt(new Date(Date.now() + SECOND));
      await page.goto('/overview');

      await recoveryRow(page).getByRole('button').click();
      await expect(recoveryRow(page)).toBeHidden();
      await expect(recoveryRow(observer)).toBeVisible();
      const status = observer.waitForResponse((res) => res.url().endsWith('/api/status'));
      await observer.clock.fastForward(STATUS_POLL_MS);
      expect(await (await status).json()).not.toHaveProperty('recovery');
      await observer.clock.resume();
      await expect(recoveryRow(observer)).toBeHidden({ timeout: STATUS_POLL_MS - SECOND });
    } finally {
      await observer.close();
    }
  }
);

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
