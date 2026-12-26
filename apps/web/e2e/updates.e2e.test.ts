import type { Page } from '@playwright/test';

import { E2E_TAG, expect, test } from './fixtures/index.ts';

const VIEWPORTS = [
  { width: 1440, height: 900, fontSize: '100%', narrow: false },
  { width: 375, height: 812, fontSize: '100%', narrow: true },
  { width: 320, height: 640, fontSize: '200%', narrow: true },
] as const;

async function installMockHandlers(page: Page, snippet: string) {
  await page.route(
    (url) => url.pathname === '/mocks/browser.ts',
    async (route) => {
      const response = await route.fetch();
      await route.fulfill({
        response,
        body: `${await response.text()}\n${snippet}`,
      });
    }
  );
}

test.describe('Updates', { tag: E2E_TAG.Mock }, () => {
  test('checks for updates, survives break-ui on open modals, More sheet, CoreUpdateLayer, and reloads on Status.Instance change', async ({
    page,
  }) => {
    await test.step('Open Settings → System → Updates with daily check off by default', async () => {
      await page.goto('/settings');
      await expect(page.getByRole('heading', { name: /Updates|Обновления/i })).toBeVisible();

      const dailySwitch = page.getByRole('switch', { name: /Check for updates daily|Проверять обновления ежедневно/i });
      await expect(dailySwitch).toBeVisible();
      await expect(dailySwitch).not.toBeChecked();

      const routeSelect = page.getByRole('combobox', {
        name: /Daemon internet requests|Запросы демона в интернет/i,
      });
      await expect(routeSelect).toBeVisible();
    });

    await test.step('Run Check now and verify release-notes modal from sidebar badge', async () => {
      await page.getByRole('button', { name: /Check now|Проверить сейчас/i }).click();
      await expect(page.getByText('0.2.0-rc.1').first()).toBeVisible();

      const sidebarBadge = page.getByRole('button', { name: /Update to 0\.2\.0-rc\.1|Обновить до 0\.2\.0-rc\.1/i });
      await expect(sidebarBadge).toBeVisible();
      await sidebarBadge.click();

      const dialog = page.getByRole('dialog');
      await expect(dialog).toBeVisible();
      await expect(
        dialog.getByRole('heading', { name: /Update to 0\.2\.0-rc\.1|Обновить до 0\.2\.0-rc\.1/i })
      ).toBeVisible();
      await expect(dialog.getByText(/Release check and shared outbound request routing/i)).toBeVisible();
      await expect(dialog.getByRole('link', { name: /Open Settings|Открыть Настройки/i })).toBeHidden();
      await dialog.getByRole('button', { name: /Cancel|Отмена/i }).click();
      await expect(dialog).toBeHidden();
    });

    await test.step('Break-UI: verify Settings, open Release dialog, open Upload dialog, and More sheet', async () => {
      for (const theme of ['dark', 'light'] as const) {
        await page.evaluate(`document.documentElement.classList.toggle('dark', ${JSON.stringify(theme === 'dark')})`);

        for (const viewport of VIEWPORTS) {
          await page.setViewportSize({ width: viewport.width, height: viewport.height });
          await page.evaluate(`document.documentElement.style.fontSize = ${JSON.stringify(viewport.fontSize)}`);

          const label = `${theme} @ ${String(viewport.width)}x${String(viewport.height)} (${viewport.fontSize})`;
          const overflow = await page.evaluate(
            'document.documentElement.scrollWidth > document.documentElement.clientWidth + 1'
          );
          expect(overflow, label).toBe(false);
          await expect(page.getByRole('button', { name: /Check now|Проверить сейчас/i })).toBeVisible();

          // Open Release dialog and verify it fits inside viewport bounds.
          await page.getByRole('button', { name: /^Update$|^Обновить$/i }).click();
          const releaseDialog = page.getByRole('dialog');
          await expect(releaseDialog).toBeVisible();
          const releaseBox = await releaseDialog.boundingBox();
          expect(releaseBox, `release dialog box ${label}`).not.toBeNull();
          if (releaseBox !== null) {
            expect(releaseBox.height, `release dialog height ${label}`).toBeLessThanOrEqual(viewport.height);
            expect(releaseBox.width, `release dialog width ${label}`).toBeLessThanOrEqual(viewport.width);
          }
          await releaseDialog.getByRole('button', { name: /Cancel|Отмена/i }).click();
          await expect(releaseDialog).toBeHidden();

          // Open Upload dialog and verify localized picker + viewport bounds.
          await page.getByRole('button', { name: /Upload \.apk|Загрузить \.apk/i }).click();
          const uploadDialog = page.getByRole('dialog');
          await expect(uploadDialog).toBeVisible();
          await expect(uploadDialog.getByRole('button', { name: /Choose \.apk|Выбрать \.apk/i })).toBeVisible();
          const uploadBox = await uploadDialog.boundingBox();
          expect(uploadBox, `upload dialog box ${label}`).not.toBeNull();
          if (uploadBox !== null) {
            expect(uploadBox.height, `upload dialog height ${label}`).toBeLessThanOrEqual(viewport.height);
            expect(uploadBox.width, `upload dialog width ${label}`).toBeLessThanOrEqual(viewport.width);
          }
          await uploadDialog.getByRole('button', { name: /Cancel|Отмена/i }).click();
          await expect(uploadDialog).toBeHidden();

          // Narrow viewports: verify More button fits in 320px and opens sheet cleanly.
          if (viewport.narrow) {
            const moreButton = page.getByRole('button', { name: /More|Ещё/i });
            await expect(moreButton).toBeVisible();
            const moreBox = await moreButton.boundingBox();
            expect(moreBox, `more button box ${label}`).not.toBeNull();
            if (moreBox !== null) {
              expect(moreBox.x + moreBox.width, `more button right edge ${label}`).toBeLessThanOrEqual(
                viewport.width + 1
              );
            }
            await moreButton.click();
            const sheet = page.getByRole('dialog', { name: /Status and settings|Состояние и настройки/i });
            await expect(sheet).toBeVisible();
            const sheetBox = await sheet.boundingBox();
            expect(sheetBox, `more sheet box ${label}`).not.toBeNull();
            if (sheetBox !== null) {
              expect(sheetBox.height, `more sheet height ${label}`).toBeLessThanOrEqual(viewport.height);
            }
            await sheet.getByRole('button', { name: /Close|Закрыть/i }).click();
            await expect(sheet).toBeHidden();
          }
        }
      }

      await page.evaluate(
        "document.documentElement.style.fontSize = ''; document.documentElement.classList.add('dark')"
      );
      await page.setViewportSize({ width: 1440, height: 900 });
    });

    await test.step('Start chained core update, verify CoreUpdateLayer break-ui, confirm, and verify real reload on Status.Instance change', async () => {
      await page.getByRole('button', { name: /^Update$|^Обновить$/i }).click();
      const releaseDialog = page.getByRole('dialog');
      await expect(releaseDialog).toBeVisible();
      await releaseDialog.getByRole('button', { name: /^Update$|^Обновить$/i }).click();

      const confirmButton = page.getByRole('button', { name: /Confirm|Подтвердить/i });
      await expect(confirmButton).toBeVisible();

      for (const viewport of VIEWPORTS) {
        await page.setViewportSize({ width: viewport.width, height: viewport.height });
        await page.evaluate(`document.documentElement.style.fontSize = ${JSON.stringify(viewport.fontSize)}`);

        const label = `core bar @ ${String(viewport.width)}x${String(viewport.height)} (${viewport.fontSize})`;
        const overflow = await page.evaluate(
          'document.documentElement.scrollWidth > document.documentElement.clientWidth + 1'
        );
        expect(overflow, label).toBe(false);
        await expect(confirmButton).toBeVisible();
      }

      await page.evaluate("document.documentElement.style.fontSize = ''");
      await page.setViewportSize({ width: 1440, height: 900 });

      await page.evaluate('window.__metaboxBeforeReload = true');
      const reloadPromise = page.waitForEvent('load');
      await confirmButton.click();
      await reloadPromise;

      const markerAfterReload = await page.evaluate('Boolean(window.__metaboxBeforeReload)');
      expect(markerAfterReload).toBe(false);
      await expect(page).toHaveURL(/\/settings$/);
      await expect(page.getByRole('heading', { name: /Updates|Обновления/i })).toBeVisible();
    });
  });

  test('displays 507 insufficient_space details in upload dialog', async ({ page }) => {
    await installMockHandlers(
      page,
      `worker.use(
        http.post('/api/updates/panel', () =>
          HttpResponse.json(
            {
              code: 'insufficient_space',
              message: 'not enough space',
              details: { resource: 'tmp', needed_bytes: 52_428_800, available_bytes: 16_777_216 },
            },
            { status: 507 }
          )
        )
      );`
    );

    await page.goto('/settings');
    await page.getByRole('button', { name: /Upload \.apk|Загрузить \.apk/i }).click();
    const dialog = page.getByRole('dialog');
    await dialog.locator('input[type="file"]').setInputFiles({
      name: 'metaboxd-0.2.0-rc.1.apk',
      mimeType: 'application/octet-stream',
      buffer: Buffer.from('apk-content'),
    });
    await expect(dialog.getByText('metaboxd-0.2.0-rc.1.apk')).toBeVisible();
    await dialog.getByRole('button', { name: /Install \.apk|Установить \.apk/i }).click();
    await expect(dialog.getByText(/50\.0/)).toBeVisible();
    await expect(dialog.getByText(/16\.0/)).toBeVisible();
    await expect(dialog.getByText(/52[,\s\u00a0]428[,\s\u00a0]800/)).toBeVisible();
    await expect(dialog.getByText(/16[,\s\u00a0]777[,\s\u00a0]216/)).toBeVisible();
  });

  test('renders Updates cleanly in Russian locale', async ({ page }) => {
    await page.addInitScript(() => {
      localStorage.setItem('metabox.language', 'ru');
    });
    await page.goto('/settings');
    await expect(page.getByRole('heading', { name: 'Обновления' })).toBeVisible();
    await expect(page.getByRole('button', { name: 'Проверить сейчас' })).toBeVisible();
    await page.setViewportSize({ width: 375, height: 812 });
    const overflow = await page.evaluate(
      'document.documentElement.scrollWidth > document.documentElement.clientWidth + 1'
    );
    expect(overflow, 'ru @ 375x812').toBe(false);
  });

  test('renders persistent self_update notice and dismisses it', async ({ page }) => {
    await installMockHandlers(
      page,
      `let dismissed = false;
      worker.use(
        http.get('/api/updates', () =>
          HttpResponse.json({
            enabled: false,
            route: { mode: 'direct' },
            channel: 'testing',
            feed_configured: true,
            package_manager_available: true,
            installed_metabox: '0.1.0',
            installed_core: '1.14.3-extended-2.7.3',
            ...(dismissed
              ? {}
              : {
                  self_update: {
                    phase: 'rolled_back',
                    target_version: '0.2.0-rc.1',
                    previous_version: '0.1.0',
                    started_at: 1_760_000_000,
                    finished_at: 1_760_000_035,
                    reason: 'healthz timeout after 30s',
                  },
                }),
          })
        ),
        http.delete('/api/updates/panel', () => {
          dismissed = true;
          return new HttpResponse(null, { status: 204 });
        })
      );`
    );

    await page.goto('/settings');
    await expect(page.getByText(/healthz timeout after 30s/)).toBeVisible();
    await page.getByRole('button', { name: /Dismiss|Скрыть/i }).click();
    await expect(page.getByText(/healthz timeout after 30s/)).toBeHidden();
  });
});
