import { OVERVIEW_NS } from '../src/pages/Overview/i18n/Overview.namespace.generated.ts';
import { SHARED_NS } from '../src/shared/i18n/Shared.namespace.generated.ts';
import { E2E_TAG, expect, test, translate } from './fixtures/index.ts';

test(
  'opens and reloads the problems scenario with distinct live connection states',
  { tag: E2E_TAG.Mock },
  async ({ page, overviewPage }) => {
    await page.goto('/__mock/overview');
    await page.getByRole('link', { name: /Needs attention/ }).click();
    await expect(page).toHaveURL(/\/overview\?overviewState=problems$/);

    const proxy = overviewPage.outbounds.getByRole('row').filter({ has: page.getByText('proxy', { exact: true }) });
    const media = overviewPage.outbounds.getByRole('row').filter({ has: page.getByText('media', { exact: true }) });
    const proxyConnections = proxy.getByRole('cell', { name: /Connections/i }).last();
    const mediaConnections = media.getByRole('cell', { name: /Connections/i }).last();

    await expect(proxyConnections.getByText('No connections', { exact: true })).toBeVisible();
    await expect(proxyConnections).toContainText('18.0 MB');
    await expect(mediaConnections.getByText('1', { exact: true })).toBeVisible();
    await expect(mediaConnections).toContainText('12.0 MB');
    await page.reload();
    await expect(proxyConnections.getByText('No connections', { exact: true })).toBeVisible();
    await expect(mediaConnections.getByText('1', { exact: true })).toBeVisible();
  }
);

test(
  'recomputes a seeded latency streak after saving and resetting the server norm',
  { tag: E2E_TAG.Mock },
  async ({ page, proxiesPage, overviewPage }) => {
    const tag = 'sub-eu/eu-reality';
    const group = proxiesPage.group('proxy');
    const norm = group.locator(proxiesPage.normField(tag));
    const proxyLink = page.getByRole('link', { name: translate(SHARED_NS, 'section.proxies'), exact: true });
    const overviewLink = page.getByRole('link', { name: translate(SHARED_NS, 'section.overview'), exact: true });
    const row = overviewPage.outbounds.getByRole('row').filter({ has: page.getByText('proxy', { exact: true }) });
    const warning = row.getByText(translate(OVERVIEW_NS, 'outbounds.aboveNorm'), { exact: true });

    await page.goto('/proxies?overviewState=healthy');
    await expect(norm).toHaveValue('155');
    await group.locator(proxiesPage.editNorm(tag)).click();
    await norm.fill('100');
    await group.locator(proxiesPage.saveNorm(tag)).click();
    await expect(group.locator(proxiesPage.resetNorm(tag))).toBeVisible();
    await overviewLink.click();
    await expect(row).toContainText(translate(OVERVIEW_NS, 'outbounds.usually', { value: 100 }));
    await expect(warning).toBeVisible();

    await proxyLink.click();
    await group.locator(proxiesPage.resetNorm(tag)).click();
    await expect(norm).toHaveValue('155');
    await overviewLink.click();
    await expect(row).toContainText(translate(OVERVIEW_NS, 'outbounds.usually', { value: 155 }));
    await expect(warning).toHaveCount(0);
  }
);
