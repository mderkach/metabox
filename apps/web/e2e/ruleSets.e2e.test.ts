import { RULE_SET_REMOTE_FORM_NS } from '../src/features/RuleSet/RuleSetRemoteForm/i18n/RuleSetRemoteForm.namespace.generated.ts';
import { E2E_TAG, expect, test, translate } from './fixtures/index.ts';

const VIEWPORT = { width: 1440, height: 900 };

test(
  'remote rule-set edit shows specific URL errors, auto-expands extra settings, and writes http_client',
  { tag: E2E_TAG.Mock },
  async ({ page, simpleRoutesPage, applyBar }) => {
    await page.setViewportSize(VIEWPORT);
    await simpleRoutesPage.mockConfig({
      outbounds: [
        { type: 'direct', tag: 'direct' },
        { type: 'selector', tag: 'proxy', outbounds: ['direct'] },
      ],
      route: {
        rule_set: [
          {
            type: 'remote',
            tag: 'custom-list',
            url: 'https://lists.example.net/list.srs',
            update_interval: '12h',
          },
        ],
      },
    });

    await page.goto('/config/rule-set');
    await page.getByRole('button', { name: 'Edit' }).click();

    await expect(
      page.getByRole('button', { name: translate(RULE_SET_REMOTE_FORM_NS, 'extra.toggle'), exact: true })
    ).toHaveAttribute('aria-expanded', 'true');

    const url = page.getByRole('textbox', { name: 'Download URL', exact: true });
    await url.fill('ftp://invalid.example.net/list.srs');
    await expect(
      page.getByRole('alert').filter({ hasText: translate(RULE_SET_REMOTE_FORM_NS, 'error.urlScheme') })
    ).toBeVisible();

    await url.fill('https://lists.example.net/list.srs');
    const httpClient = page.getByRole('combobox', { name: 'HTTP client', exact: true });
    await httpClient.fill('proxy');
    await page.keyboard.press('Tab');

    await expect(applyBar.dirty).toBeVisible();
    await simpleRoutesPage.jsonView.click();
    await expect
      .poll(async () => JSON.parse(await simpleRoutesPage.configText.inputValue()) as unknown)
      .toMatchObject({
        route: {
          rule_set: [
            {
              type: 'remote',
              tag: 'custom-list',
              url: 'https://lists.example.net/list.srs',
              update_interval: '12h',
              http_client: { detour: 'proxy' },
            },
          ],
        },
      });
  }
);
