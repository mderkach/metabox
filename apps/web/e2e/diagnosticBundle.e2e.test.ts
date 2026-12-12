import { readFile } from 'node:fs/promises';

import type { Page } from '@playwright/test';

import { DIAGNOSTICS_NS } from '../src/pages/Diagnostics/i18n/Diagnostics.namespace.generated.ts';
import { E2E_TAG, expect, test, translate } from './fixtures/index.ts';

async function overrideDiagMock(page: Page, snippet: string) {
  await page.unroute((url) => url.pathname === '/mocks/browser.ts');
  await page.route(
    (url) => url.pathname === '/mocks/browser.ts',
    async (route) => {
      const response = await route.fetch();
      await route.fulfill({ response, body: `${await response.text()}\n${snippet}` });
    }
  );
}

const DESKTOP = { width: 1280, height: 900 };
const PHONE = { width: 375, height: 812 };
const NARROW = { width: 320, height: 700 };
const TOUCH_TARGET = 44;
const STRESS_LINE_BYTES = 2048;
const SOURCE_MODULO = 2;

test(
  'Diagnostic bundle previews exact redacted JSON, supports bounded trace, and downloads identical bytes',
  { tag: E2E_TAG.Mock },
  async ({ page }) => {
    await page.setViewportSize(DESKTOP);
    await page.goto('/diagnostics');

    await test.step('idle state shows disclosure and keeps download disabled before preview', async () => {
      await expect(page.getByRole('heading', { name: translate(DIAGNOSTICS_NS, 'bundle.title') })).toBeVisible();
      await expect(page.getByText(translate(DIAGNOSTICS_NS, 'bundle.privacy.maskedHeading'))).toBeVisible();
      await expect(page.getByText(translate(DIAGNOSTICS_NS, 'bundle.privacy.retainedHeading'))).toBeVisible();
      await expect(
        page.getByRole('button', { name: translate(DIAGNOSTICS_NS, 'bundle.actions.download') })
      ).toBeDisabled();
    });

    await test.step('bounded trace records and stops, then can be included in exact preview and downloaded', async () => {
      await page.getByRole('button', { name: translate(DIAGNOSTICS_NS, 'bundle.trace.start') }).click();
      await expect(page.getByRole('button', { name: translate(DIAGNOSTICS_NS, 'bundle.trace.stop') })).toBeVisible();

      await page.getByRole('button', { name: translate(DIAGNOSTICS_NS, 'bundle.trace.stop') }).click();
      await expect(page.getByRole('button', { name: translate(DIAGNOSTICS_NS, 'bundle.trace.clear') })).toBeVisible();
      await expect(
        page.getByRole('checkbox', { name: translate(DIAGNOSTICS_NS, 'bundle.actions.includeTrace') })
      ).toBeChecked();

      await page.getByRole('button', { name: translate(DIAGNOSTICS_NS, 'bundle.actions.prepare') }).click();
      await expect(
        page.getByRole('tab', { name: new RegExp(translate(DIAGNOSTICS_NS, 'bundle.tabs.trace'), 'u') })
      ).toBeVisible();

      await page.getByRole('tab', { name: translate(DIAGNOSTICS_NS, 'bundle.tabs.exact') }).click();
      const previewText = await page.getByTestId('diagnostic-bundle-exact-json').innerText();
      expect(previewText).toContain('"kind": "metabox.diagnostic-bundle"');
      expect(previewText).toContain('"restorable": false');
      expect(previewText).toContain('"trace"');

      const downloadButton = page.getByRole('button', { name: translate(DIAGNOSTICS_NS, 'bundle.actions.download') });
      await expect(downloadButton).toBeEnabled();

      const [download] = await Promise.all([page.waitForEvent('download'), downloadButton.click()]);
      expect(download.suggestedFilename()).toMatch(/^metabox-diagnostics-\d{4}-\d{2}-\d{2}T\d{2}-\d{2}-\d{2}\.json$/u);
      const path = await download.path();
      expect(path).toBeTruthy();
      const downloaded = await readFile(path, 'utf8');
      expect(downloaded).toBe(previewText);

      await page.getByRole('button', { name: translate(DIAGNOSTICS_NS, 'bundle.trace.clear') }).click();
      await expect(page.getByRole('button', { name: translate(DIAGNOSTICS_NS, 'bundle.trace.clear') })).toBeHidden();
    });

    await test.step('narrow viewports keep touch targets and avoid page horizontal overflow', async () => {
      for (const viewport of [PHONE, NARROW]) {
        await page.setViewportSize(viewport);
        const overflow = await page.evaluate<boolean>(
          'document.documentElement.scrollWidth > document.documentElement.clientWidth'
        );
        expect(overflow).toBe(false);

        const prepareBox = await page
          .getByRole('button', { name: translate(DIAGNOSTICS_NS, 'bundle.actions.refresh') })
          .boundingBox();
        expect(prepareBox?.height ?? 0).toBeGreaterThanOrEqual(TOUCH_TARGET);
      }
    });
  }
);

test(
  'Diagnostic bundle stress pass handles degraded sections, 512 KiB truncated trace, long tags, and 200% text resize',
  { tag: E2E_TAG.Mock },
  async ({ page }) => {
    const longTag = 'very-long-outbound-group-tag-for-stress-testing-wrapping-without-overflow-0123456789';
    const bigLine = 'x'.repeat(STRESS_LINE_BYTES);
    const traceEntries = Array.from({ length: 256 }, (_, idx) => ({
      time: '2026-04-01T10:00:01Z',
      source: idx % SOURCE_MODULO === 0 ? 'core' : 'daemon',
      level: 'debug',
      message: `entry-${idx} ${bigLine}`,
    }));

    const tracePayload = {
      state: 'captured',
      duration_seconds: 60,
      elapsed_seconds: 60,
      remaining_seconds: 0,
      entry_count: 2000,
      byte_size: 524_288,
      max_entries: 2000,
      max_bytes: 524_288,
      truncated: true,
      dropped_entries: 412,
      core_stream: 'core_log_disabled',
    };
    const bundlePayload = {
      kind: 'metabox.diagnostic-bundle',
      bundle_version: 1,
      restorable: false,
      generated_at: '2026-04-01T10:05:00Z',
      daemon_uptime_seconds: 42,
      privacy: { masked_or_omitted: [], retained_identifiers: [] },
      system: {
        status: 'ok',
        data: {
          daemon_version: '0.14.0-stress',
          core: { type: 'sing-box', version: '1.12.0' },
          runtime: { sources: [] },
          service: { status: 'stopped', uptime: 0, binary: '1.12.0', managed: true },
          loaded_revision: { proven: false, match: false, reason: 'revision_unverified' },
          proxy_groups: [{ tag: longTag, type: 'Selector', now: longTag, count: 1 }],
        },
      },
      settings: {
        status: 'ok',
        data: {
          auth_enabled: false,
          mcp_enabled: false,
          https_enabled: false,
          custom_https_cert: false,
          lang: 'en',
          log_level: 'info',
          confirm_window_seconds: 60,
          dataplane_error: 'dataplane_unavailable',
        },
      },
      diagnostics: { status: 'unavailable', reason: 'observer_unavailable' },
      network: { status: 'unavailable', reason: 'network_utilities_unavailable' },
      config: { status: 'unavailable', reason: 'config_missing' },
      logs: { status: 'unavailable', reason: 'log_unavailable' },
      trace: {
        status: 'ok',
        meta: tracePayload,
        entries: traceEntries,
      },
    };

    await overrideDiagMock(
      page,
      `worker.use(
        http.get('/api/diag/trace', () => HttpResponse.json(${JSON.stringify(tracePayload)})),
        http.get('/api/diag/bundle', () => HttpResponse.json(${JSON.stringify(bundlePayload)}))
      );`
    );

    await page.setViewportSize(PHONE);
    await page.goto('/diagnostics');

    await expect(page.getByText(translate(DIAGNOSTICS_NS, 'bundle.trace.coreDisabled'))).toBeVisible();
    await page.getByRole('button', { name: translate(DIAGNOSTICS_NS, 'bundle.actions.prepare') }).click();
    await expect(
      page.getByRole('tab', { name: new RegExp(translate(DIAGNOSTICS_NS, 'bundle.tabs.config'), 'u') })
    ).toContainText(translate(DIAGNOSTICS_NS, 'bundle.sectionStatus.unavailable'));

    await page.getByRole('tab', { name: translate(DIAGNOSTICS_NS, 'bundle.tabs.exact') }).click();
    await expect(page.getByTestId('diagnostic-bundle-exact-json')).toBeVisible();

    await page.evaluate('document.documentElement.style.fontSize = "200%"');
    const overflowAt200 = await page.evaluate<boolean>(
      'document.documentElement.scrollWidth > document.documentElement.clientWidth'
    );
    expect(overflowAt200).toBe(false);
  }
);
