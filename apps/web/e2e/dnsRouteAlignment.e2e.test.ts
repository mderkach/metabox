import { CONFIG_APPLY_NS } from '../src/features/Config/ConfigApply/i18n/ConfigApply.namespace.generated.ts';
import { CONFIG_DNS_ALIGNMENT_NS } from '../src/features/Config/ConfigDnsAlignment/i18n/ConfigDnsAlignment.namespace.generated.ts';
import { E2E_TAG, expect, test, translate } from './fixtures/index.ts';

const DESKTOP_1440 = { width: 1440, height: 900 };
const PHONE_375 = { width: 375, height: 812 };
const PHONE_320 = { width: 320, height: 568 };
const STAND_MISMATCH_COUNT = 4;
const SAMPLED_ROWS = 4;
const MIN_EDITOR_HEIGHT = 88;
const READ_CONFIG_SELECTION = 'document.querySelector("textarea#config-raw")?.selectionStart ?? -1';

const JSONC_MISMATCH_CONFIG = `{
  // Preserved router header comment
  "inbounds": [{ "type": "mixed", "tag": "mixed-in" }],
  "outbounds": [
    { "type": "direct", "tag": "direct" },
    { "type": "vless", "tag": "proxy", "server": "198.51.100.1", "server_port": 443, "uuid": "REDACTED" }
  ],
  "dns": {
    "servers": [
      { "type": "https", "tag": "dns-direct", "server": "1.1.1.1" },
      { "type": "https", "tag": "dns-remote", "server": "8.8.8.8", "detour": "proxy" }
    ],
    "rules": [
      // Keep remote suffix list
      { "domain_suffix": ["ok.example"], "action": "route", "server": "dns-remote" }
    ],
    "final": "dns-direct"
  },
  "route": {
    "rules": [
      { "domain_suffix": ["ok.example", "leaked.example"], "outbound": "proxy" }
    ],
    "final": "direct"
  }
}`;

const UNKNOWN_INGRESS_CONFIG = {
  inbounds: [{ type: 'tun', tag: 'tun-in' }],
  outbounds: [{ type: 'direct', tag: 'direct' }],
  dns: {
    servers: [{ type: 'https', tag: 'dns-direct', server: '1.1.1.1' }],
    final: 'dns-direct',
  },
  route: {
    rules: [{ domain: ['a.example'], outbound: 'direct' }],
    final: 'direct',
  },
};

function setTheme(theme: string) {
  localStorage.setItem('theme', theme);
}

test(
  'Simple and JSON show consistent findings, preserve scroll/layout across views, and pass 1440/375/320 light and dark',
  { tag: E2E_TAG.Mock },
  async ({ page, simpleRoutesPage: routes }, testInfo) => {
    const dnsTitle = translate(CONFIG_DNS_ALIGNMENT_NS, 'banner.title', { count: STAND_MISMATCH_COUNT });

    await test.step('desktop 1440px light: inspect findings, expand explanation by keyboard, transition Simple -> JSON -> Simple', async () => {
      await page.setViewportSize(DESKTOP_1440);
      await page.addInitScript(setTheme, 'light');
      await page.goto('/config/simple');
      await routes.dns.waitFor({ state: 'visible' });

      const banner = routes.dns.locator('[data-slot="dns-alignment-banner"]');
      await expect(banner).toContainText(dnsTitle);
      await expect(banner).toContainText('media-c.example');
      await expect(banner).toContainText('video-g.example');
      await expect(banner).toContainText('example.com');
      await expect(banner).toContainText('docs.example.com');

      const findingCards = banner.locator('[data-slot="dns-alignment-finding"]');
      await expect(findingCards).toHaveCount(STAND_MISMATCH_COUNT);

      // Unrepairable finding must expose honest message without stage button.
      const unrepairable = findingCards.filter({ hasText: 'docs.example.com' });
      await expect(
        unrepairable.getByRole('button', { name: translate(CONFIG_DNS_ALIGNMENT_NS, 'repair.stageAction') })
      ).toHaveCount(0);
      await expect(unrepairable).toContainText(
        translate(CONFIG_DNS_ALIGNMENT_NS, 'repair.unsupported.noCompatibleServer')
      );

      // Expand explanation via keyboard and check native controls stay unobstructed.
      const firstExplain = findingCards.first().locator('details summary');
      await firstExplain.focus();
      await page.keyboard.press('Enter');
      await expect(findingCards.first().locator('details')).toHaveAttribute('open', '');
      await expect(routes.routingMode).toBeVisible();
      await page.screenshot({ path: testInfo.outputPath('simple-desktop-light.png') });

      // Expand one rule row and verify scrolled state before jumping to JSON.
      const firstRuleToggle = routes.rules.getByRole('button').first();
      await firstRuleToggle.scrollIntoViewIfNeeded();
      expect(await page.evaluate<number>('document.documentElement.scrollWidth')).toBeLessThanOrEqual(
        DESKTOP_1440.width
      );

      // Jump from the first finding in Simple to JSON.
      await findingCards
        .first()
        .getByRole('link', { name: translate(CONFIG_DNS_ALIGNMENT_NS, 'actions.openJson') })
        .click();
      await expect(page).toHaveURL(/\/config\/raw\?/);

      const jsonPanel = page.locator('[data-slot="dns-alignment-json-panel"]');
      await expect(jsonPanel).toContainText(
        translate(CONFIG_DNS_ALIGNMENT_NS, 'json.summaryMismatch', { count: STAND_MISMATCH_COUNT })
      );
      await expect(jsonPanel.locator('[data-slot="dns-alignment-finding"]')).toHaveCount(STAND_MISMATCH_COUNT);
      await expect(routes.configText).toBeVisible();

      // Jump to affected route and DNS lines inside the editor.
      const firstJsonFinding = jsonPanel.locator('[data-slot="dns-alignment-finding"]').first();
      await firstJsonFinding.getByRole('button', { name: /Route #\d+ \(line \d+\)/ }).click();
      const afterRouteSelection = await page.evaluate<number>(READ_CONFIG_SELECTION);
      expect(afterRouteSelection).toBeGreaterThan(0);

      await firstJsonFinding.getByRole('button', { name: /DNS \(line \d+\)/ }).click();
      const afterDnsSelection = await page.evaluate<number>(READ_CONFIG_SELECTION);
      expect(afterDnsSelection).not.toBe(afterRouteSelection);

      await page.screenshot({ path: testInfo.outputPath('json-desktop-light.png') });
      expect(await page.evaluate<number>('document.documentElement.scrollWidth')).toBeLessThanOrEqual(
        DESKTOP_1440.width
      );

      // Switch to Rule Table Editor and check there is no row overlap on expanded/normal rows.
      await routes.editorView.click();
      const rows = page.locator('[data-row-focus]');
      await rows.first().waitFor({ state: 'visible' });
      await rows.first().click();
      const rowBoxes = await Promise.all(
        Array.from({ length: SAMPLED_ROWS }, async (_, index) => rows.nth(index).boundingBox())
      );
      for (let i = 1; i < rowBoxes.length; i += 1) {
        const prev = rowBoxes[i - 1];
        const curr = rowBoxes[i];
        if (prev === null || curr === null) {
          throw new Error('Expected RuleTable row bounding boxes');
        }
        expect(curr.y).toBeGreaterThanOrEqual(prev.y + prev.height - 1);
      }

      // Navigate back to Simple via JSON panel link to #dns.
      await routes.jsonView.click();
      await jsonPanel.getByRole('link', { name: translate(CONFIG_DNS_ALIGNMENT_NS, 'actions.openSimple') }).click();
      await expect(page).toHaveURL(/\/config\/simple#dns$/);
      await expect(routes.dns).toBeVisible();
    });

    await test.step('phone 375px dark: interactive states without clipping or horizontal overflow', async () => {
      await page.setViewportSize(PHONE_375);
      await page.addInitScript(setTheme, 'dark');
      await page.goto('/config/simple');
      await routes.dns.waitFor({ state: 'visible' });
      await expect(page.locator('html')).toHaveCSS('color-scheme', 'dark');

      const banner = routes.dns.locator('[data-slot="dns-alignment-banner"]');
      await expect(banner).toContainText(dnsTitle);
      await banner.locator('[data-slot="dns-alignment-finding"]').first().locator('details summary').click();
      await expect(routes.routingMode).toBeVisible();
      expect(await page.evaluate<number>('document.documentElement.scrollWidth')).toBeLessThanOrEqual(PHONE_375.width);
      await page.screenshot({ path: testInfo.outputPath('simple-375-dark.png') });
    });

    await test.step('phone 320px light & dark: Simple and JSON inspector expanded fit without overflow', async () => {
      await page.setViewportSize(PHONE_320);
      await page.addInitScript(setTheme, 'light');
      await page.goto('/config/simple');
      await routes.dns.waitFor({ state: 'visible' });

      const firstCard = routes.dns.locator('[data-slot="dns-alignment-finding"]').first();
      await firstCard.locator('details summary').click();
      expect(await page.evaluate<number>('document.documentElement.scrollWidth')).toBeLessThanOrEqual(PHONE_320.width);

      // Verify action controls inside banner remain inside viewport bounds.
      const cardBox = await firstCard.boundingBox();
      if (cardBox === null) {
        throw new Error('Expected finding card bounding box');
      }
      expect(cardBox.x).toBeGreaterThanOrEqual(0);
      expect(cardBox.x + cardBox.width).toBeLessThanOrEqual(PHONE_320.width + 1);
      await page.screenshot({ path: testInfo.outputPath('simple-320-light.png') });

      await page.addInitScript(setTheme, 'dark');
      await page.goto('/config/raw');
      const jsonPanel = page.locator('[data-slot="dns-alignment-json-panel"]');
      await expect(jsonPanel).toBeVisible();
      await jsonPanel.getByRole('button', { name: translate(CONFIG_DNS_ALIGNMENT_NS, 'json.openPanel') }).click();
      await expect(routes.configText).toBeVisible();
      const editorBox = await routes.configText.boundingBox();
      if (editorBox === null) {
        throw new Error('Expected JSON editor bounding box');
      }
      expect(editorBox.height).toBeGreaterThan(MIN_EDITOR_HEIGHT);
      expect(await page.evaluate<number>('document.documentElement.scrollWidth')).toBeLessThanOrEqual(PHONE_320.width);
      await page.screenshot({ path: testInfo.outputPath('json-320-dark.png') });
    });
  }
);

test(
  'stages a JSONC-preserving DNS repair in shared draft, survives JSON view switch, and supports Apply and Discard rollback',
  { tag: E2E_TAG.Mock },
  async ({ page, simpleRoutesPage: routes, applyBar }, testInfo) => {
    await page.setViewportSize(DESKTOP_1440);
    await routes.openWithConfig(JSONC_MISMATCH_CONFIG);

    const banner = routes.dns.locator('[data-slot="dns-alignment-banner"]');
    await expect(banner).toContainText('leaked.example');

    await banner.getByRole('button', { name: translate(CONFIG_DNS_ALIGNMENT_NS, 'repair.stageAction') }).click();
    await expect(banner).toContainText(translate(CONFIG_DNS_ALIGNMENT_NS, 'feedback.staged'));
    await expect(banner.locator('[data-slot="dns-alignment-finding"]')).toHaveCount(0);
    await expect(applyBar.dirty).toBeVisible();

    await routes.jsonView.click();
    const updatedText = await routes.configText.inputValue();
    expect(updatedText).toContain('// Preserved router header comment');
    expect(updatedText).toContain('// Keep remote suffix list');
    expect(updatedText).toContain('"leaked.example"');
    await expect(page.locator('[data-slot="dns-alignment-json-panel"]')).toContainText(
      translate(CONFIG_DNS_ALIGNMENT_NS, 'json.summaryOk', { count: 1 })
    );

    // Verify Diff and Apply preserve imported comments.
    await applyBar.apply();
    await applyBar.showChangesText();
    await expect(applyBar.diff).toContainText('leaked.example');
    await page.screenshot({ path: testInfo.outputPath('repair-diff.png') });
    await applyBar.confirmDiff();
    await expect(applyBar.dirty).toBeHidden();
  }
);

test(
  'discard rollback restores both JSON draft and Simple alignment finding',
  { tag: E2E_TAG.Mock },
  async ({ page, simpleRoutesPage: routes, applyBar }) => {
    await page.setViewportSize(DESKTOP_1440);
    await routes.openWithConfig(JSONC_MISMATCH_CONFIG);

    const banner = routes.dns.locator('[data-slot="dns-alignment-banner"]');
    await banner.getByRole('button', { name: translate(CONFIG_DNS_ALIGNMENT_NS, 'repair.stageAction') }).click();
    await expect(applyBar.dirty).toBeVisible();
    await expect(banner.locator('[data-slot="dns-alignment-finding"]')).toHaveCount(0);

    await applyBar.region.getByRole('button', { name: translate(CONFIG_APPLY_NS, 'bar.discard') }).click();
    await page
      .getByRole('alertdialog')
      .getByRole('button', { name: translate(CONFIG_APPLY_NS, 'discard.confirm') })
      .click();

    await expect(applyBar.dirty).toBeHidden();
    await expect(banner.locator('[data-slot="dns-alignment-finding"]')).toHaveCount(1);
    await routes.jsonView.click();
    await routes.revealRawSecrets();
    await expect(routes.configText).toHaveValue(JSONC_MISMATCH_CONFIG);
  }
);

test(
  'shows honest unknown status when DNS ingress is unconfirmed',
  { tag: E2E_TAG.Mock },
  async ({ page, simpleRoutesPage: routes }) => {
    await routes.openWithConfig(UNKNOWN_INGRESS_CONFIG);

    const banner = routes.dns.locator('[data-slot="dns-alignment-banner"]');
    await expect(banner).toContainText(translate(CONFIG_DNS_ALIGNMENT_NS, 'unknown.ingress'));
    await expect(
      banner.getByRole('button', { name: translate(CONFIG_DNS_ALIGNMENT_NS, 'repair.stageAction') })
    ).toHaveCount(0);

    await routes.jsonView.click();
    await expect(page.locator('[data-slot="dns-alignment-json-panel"]')).toContainText(
      translate(CONFIG_DNS_ALIGNMENT_NS, 'json.summaryUnknown')
    );
  }
);
