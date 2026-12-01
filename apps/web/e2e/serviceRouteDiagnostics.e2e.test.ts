import { DIAGNOSTICS_NS } from '../src/pages/Diagnostics/i18n/Diagnostics.namespace.generated.ts';
import { E2E_TAG, expect, test, translate } from './fixtures/index.ts';

const DESKTOP = { width: 1280, height: 800 };
const PHONE = { width: 375, height: 812 };
const EXPECTED_PROBE_CALLS = 2;
const TOUCH_TARGET = 44;

test(
  'Diagnostics contextual service checks show scope, protocol, method, unknown reasons and explicit direct comparison',
  { tag: E2E_TAG.Mock },
  async ({ page }) => {
    const diagCalls: string[] = [];
    const probeDirectFlags: boolean[] = [];

    page.on('request', (request) => {
      const url = new URL(request.url());
      if (url.pathname === '/api/diag') {
        diagCalls.push(request.url());
      } else if (url.pathname === '/api/diag/service/probe' && request.method() === 'POST') {
        const parsed: unknown = JSON.parse(request.postData() ?? '{}');
        const direct = typeof parsed === 'object' && parsed !== null && 'direct' in parsed && parsed.direct === true;
        probeDirectFlags.push(direct);
      }
    });

    await page.setViewportSize(DESKTOP);
    await page.goto('/diagnostics?service=google-ip');

    await test.step('opening contextual Diagnostics starts zero probes and displays configured path before observations', async () => {
      await expect(page.getByText(translate(DIAGNOSTICS_NS, 'service.configured.heading'))).toBeVisible();
      await expect(page.getByText(translate(DIAGNOSTICS_NS, 'service.observations.heading'))).toBeVisible();
      await expect(page.getByText(translate(DIAGNOSTICS_NS, 'service.probes.idle'))).toBeVisible();
      await expect(page.getByText(/Living Room TV/u)).toBeVisible();
      expect(diagCalls).toHaveLength(0);
      expect(probeDirectFlags).toHaveLength(0);
    });

    await test.step('Check route runs scoped probes without direct comparison and reports unknown reasons explicitly', async () => {
      await page
        .getByRole('button', { name: translate(DIAGNOSTICS_NS, 'service.probes.run.action'), exact: true })
        .click();
      await expect(page.getByText(translate(DIAGNOSTICS_NS, 'service.probes.heading'))).toBeVisible();
      await expect(page.getByText(translate(DIAGNOSTICS_NS, 'service.probes.protocol.tcp_https'))).toBeVisible();
      await expect(page.getByText(translate(DIAGNOSTICS_NS, 'service.probes.protocol.udp_stun'))).toBeVisible();
      await expect(
        page.getByText(translate(DIAGNOSTICS_NS, 'service.probes.protocol.dns'), { exact: true })
      ).toBeVisible();
      await expect(
        page.getByText(translate(DIAGNOSTICS_NS, 'service.probes.reason.method_unavailable')).first()
      ).toBeVisible();
      await expect(page.getByText('203.0.113.53')).toBeVisible();
      await expect(page.getByText(translate(DIAGNOSTICS_NS, 'service.probes.directHeading'))).toBeHidden();
      expect(probeDirectFlags).toEqual([false]);
    });

    await test.step('Compare directly adds explicit separate direct WAN comparison results', async () => {
      await page
        .getByRole('button', { name: translate(DIAGNOSTICS_NS, 'service.probes.run.directAction'), exact: true })
        .click();
      await expect(page.getByText(translate(DIAGNOSTICS_NS, 'service.probes.directHeading'))).toBeVisible();
      await expect(page.getByText('198.51.100.2', { exact: true })).toBeVisible();
      await expect(page.getByText('198.51.100.2:41200')).toBeVisible();
      await expect(page.getByText(translate(DIAGNOSTICS_NS, 'service.probes.method.wan_observation'))).toBeVisible();
      await expect(page.getByText(translate(DIAGNOSTICS_NS, 'service.probes.attributionNote'))).toBeVisible();
      expect(probeDirectFlags).toHaveLength(EXPECTED_PROBE_CALLS);
      expect(probeDirectFlags).toEqual([false, true]);
      expect(diagCalls).toHaveLength(0);
    });

    await test.step('stale target shows recovery link to Simple Routes with no active probes', async () => {
      await page.goto('/diagnostics?service=google-ip&etag=%22outdated%22');
      await expect(
        page.getByText(translate(DIAGNOSTICS_NS, 'service.unresolved.stale'), { exact: true })
      ).toBeVisible();
      await expect(page.getByRole('link', { name: translate(DIAGNOSTICS_NS, 'service.backToRoutes') })).toHaveAttribute(
        'href',
        '/config/simple'
      );
      await expect(
        page.getByRole('button', { name: translate(DIAGNOSTICS_NS, 'service.probes.run.action'), exact: true })
      ).toBeHidden();
    });

    await test.step('at 375px phone renders contextual probe report cleanly without horizontal overflow', async () => {
      await page.setViewportSize(PHONE);
      await page.goto('/diagnostics?service=google-ip');
      const checkBtn = page.getByRole('button', {
        name: translate(DIAGNOSTICS_NS, 'service.probes.run.action'),
        exact: true,
      });
      const box = await checkBtn.boundingBox();
      expect(box).not.toBeNull();
      expect(box!.height).toBeGreaterThanOrEqual(TOUCH_TARGET);
      await checkBtn.click();
      await expect(page.getByText('203.0.113.53')).toBeVisible();
      expect(await page.evaluate<number>('document.documentElement.scrollWidth')).toBeLessThanOrEqual(PHONE.width);
    });
  }
);
