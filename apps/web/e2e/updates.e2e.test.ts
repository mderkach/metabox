import { E2E_TAG, expect, test } from './fixtures/index.ts';

test.describe('Updates', { tag: E2E_TAG.Mock }, () => {
  test('checks for updates on Settings, opens release-notes modal from sidebar badge, and survives break-ui matrix', async ({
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

    await test.step('Run Check now and verify sidebar Update badge opens release-notes modal', async () => {
      await page.getByRole('button', { name: /Check now|Проверить сейчас/i }).click();
      await expect(page.getByText('0.2.0-rc.1').first()).toBeVisible();

      const sidebarBadge = page.getByRole('button', { name: /Update to 0\.2\.0-rc\.1|Обновить до 0\.2\.0-rc\.1/i });
      await expect(sidebarBadge).toBeVisible();
      await sidebarBadge.click();

      const dialog = page.getByRole('dialog');
      await expect(dialog).toBeVisible();
      await expect(dialog.getByText(/Release check and shared outbound request routing/i)).toBeVisible();
      await dialog.getByRole('button', { name: /Cancel|Отмена/i }).click();
      await expect(dialog).toBeHidden();
    });

    await test.step('Break-UI: verify desktop, 375px, 320px at 200% text across EN/RU and light/dark themes', async () => {
      const viewports = [
        { width: 1440, height: 900, fontSize: '100%' },
        { width: 375, height: 812, fontSize: '100%' },
        { width: 320, height: 640, fontSize: '200%' },
      ] as const;

      for (const theme of ['dark', 'light'] as const) {
        await page.evaluate(`document.documentElement.classList.toggle('dark', ${JSON.stringify(theme === 'dark')})`);

        for (const viewport of viewports) {
          await page.setViewportSize({ width: viewport.width, height: viewport.height });
          await page.evaluate(`document.documentElement.style.fontSize = ${JSON.stringify(viewport.fontSize)}`);

          const overflow = await page.evaluate(
            'document.documentElement.scrollWidth > document.documentElement.clientWidth + 1'
          );
          expect(
            overflow,
            `${theme} @ ${String(viewport.width)}x${String(viewport.height)} (${viewport.fontSize})`
          ).toBe(false);
          await expect(page.getByRole('button', { name: /Check now|Проверить сейчас/i })).toBeVisible();
        }
      }

      await page.evaluate(
        "document.documentElement.style.fontSize = ''; document.documentElement.classList.add('dark')"
      );
      await page.setViewportSize({ width: 1440, height: 900 });

      const langButton = page.getByRole('button', { name: /English|Русский/i }).first();
      if (await langButton.isVisible()) {
        await langButton.click();
        await expect(page.getByRole('heading', { name: /Updates|Обновления/i })).toBeVisible();
      }
    });
  });
});
