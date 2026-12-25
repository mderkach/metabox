import { CONFIG_APPLY_NS } from '../src/features/Config/ConfigApply/i18n/ConfigApply.namespace.generated.ts';
import { CONFIG_DNS_ALIGNMENT_NS } from '../src/features/Config/ConfigDnsAlignment/i18n/ConfigDnsAlignment.namespace.generated.ts';
import { E2E_TAG, expect, test, translate } from './fixtures/index.ts';

const DESKTOP_1440 = { width: 1440, height: 900 };
const STAND_MISMATCH_COUNT = 4;
const SAMPLED_ROWS = 4;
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

test(
  'Simple and JSON show consistent findings and navigate across Simple, JSON, and Editor views',
  { tag: E2E_TAG.Mock },
  async ({ page, simpleRoutesPage: routes }) => {
    const dnsTitle = translate(CONFIG_DNS_ALIGNMENT_NS, 'banner.title', { count: STAND_MISMATCH_COUNT });

    await page.setViewportSize(DESKTOP_1440);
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

    const unrepairable = findingCards.filter({ hasText: 'docs.example.com' });
    await expect(
      unrepairable.getByRole('button', { name: translate(CONFIG_DNS_ALIGNMENT_NS, 'repair.stageAction') })
    ).toHaveCount(0);
    await expect(unrepairable).toContainText(
      translate(CONFIG_DNS_ALIGNMENT_NS, 'repair.unsupported.noCompatibleServer')
    );

    const firstExplain = findingCards.first().locator('details summary');
    await firstExplain.focus();
    await page.keyboard.press('Enter');
    await expect(findingCards.first().locator('details')).toHaveAttribute('open', '');
    await expect(routes.routingMode).toBeVisible();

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

    const firstJsonFinding = jsonPanel.locator('[data-slot="dns-alignment-finding"]').first();
    await firstJsonFinding.getByRole('button', { name: /Route #\d+ \(line \d+\)/ }).click();
    const afterRouteSelection = await page.evaluate<number>(READ_CONFIG_SELECTION);
    expect(afterRouteSelection).toBeGreaterThan(0);

    await firstJsonFinding.getByRole('button', { name: /DNS \(line \d+\)/ }).click();
    const afterDnsSelection = await page.evaluate<number>(READ_CONFIG_SELECTION);
    expect(afterDnsSelection).not.toBe(afterRouteSelection);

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

    await routes.jsonView.click();
    await jsonPanel.getByRole('link', { name: translate(CONFIG_DNS_ALIGNMENT_NS, 'actions.openSimple') }).click();
    await expect(page).toHaveURL(/\/config\/simple#dns$/);
    await expect(routes.dns).toBeVisible();
  }
);

test(
  'stages a JSONC-preserving DNS repair in shared draft, survives JSON view switch, and supports Discard and Apply',
  { tag: E2E_TAG.Mock },
  async ({ page, simpleRoutesPage: routes, applyBar }) => {
    await page.setViewportSize(DESKTOP_1440);
    await routes.openWithConfig(JSONC_MISMATCH_CONFIG);

    const banner = routes.dns.locator('[data-slot="dns-alignment-banner"]');
    await expect(banner).toContainText('leaked.example');

    await banner.getByRole('button', { name: translate(CONFIG_DNS_ALIGNMENT_NS, 'repair.stageAction') }).click();
    await expect(banner).toContainText(translate(CONFIG_DNS_ALIGNMENT_NS, 'feedback.staged'));
    await expect(banner.locator('[data-slot="dns-alignment-finding"]')).toHaveCount(0);
    await expect(applyBar.dirty).toBeVisible();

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

    await routes.simpleView.click();
    await banner.getByRole('button', { name: translate(CONFIG_DNS_ALIGNMENT_NS, 'repair.stageAction') }).click();
    await routes.jsonView.click();
    await routes.revealRawSecrets();
    const updatedText = await routes.configText.inputValue();
    expect(updatedText).toContain('// Preserved router header comment');
    expect(updatedText).toContain('// Keep remote suffix list');
    expect(updatedText).toContain('"leaked.example"');
    await expect(page.locator('[data-slot="dns-alignment-json-panel"]')).toContainText(
      translate(CONFIG_DNS_ALIGNMENT_NS, 'json.summaryOk', { count: 1 })
    );

    await applyBar.apply();
    await applyBar.showChangesText();
    await expect(applyBar.diff).toContainText('leaked.example');
    await applyBar.confirmDiff();
    await expect(applyBar.dirty).toBeHidden();
  }
);
