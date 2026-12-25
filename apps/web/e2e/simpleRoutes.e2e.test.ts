import { DIAGNOSTICS_NS } from '../src/pages/Diagnostics/i18n/Diagnostics.namespace.generated.ts';
import { EDITOR_NS } from '../src/pages/Editor/i18n/Editor.namespace.generated.ts';
import { SIMPLE_ROUTES_NS } from '../src/pages/SimpleRoutes/i18n/SimpleRoutes.namespace.generated.ts';
import { SHARED_NS } from '../src/shared/i18n/Shared.namespace.generated.ts';
import { CONFIG_TABS_NS } from '../src/widgets/Config/ConfigTabs/i18n/ConfigTabs.namespace.generated.ts';
import { E2E_TAG, expect, test, translate } from './fixtures/index.ts';
import { SIMPLE_SECTION_HEADINGS } from './pages/SimpleRoutesPage.ts';

const SERVER = 'simple-routes-server';
const UUID = '01234567-89ab-4cde-8123-456789abcdef';
const LINK = `vless://${UUID}@server.example.invalid:443#${SERVER}`;
const DIRECT = 'direct';
const DIRECT_RULE = 'home.example.com';
const OTHER_RULE = 'docs.example.com';
const STAND_COUNTS = { inbounds: 3, dnsResolvers: 11, dnsRules: 12 };
const DESKTOP = { width: 1280, height: 600 };
const MOCK_VERSION_COUNT = 2;
const MOCK_ROUTE_RULE_COUNT = 35;
const HALF = 0.5;

function saveTheme(theme: string) {
  localStorage.setItem('theme', theme);
}

test(
  'Simple, Editor and JSON share the server draft and its Apply flow',
  { tag: E2E_TAG.Mock },
  async ({ page, simpleRoutesPage: routes, applyBar }) => {
    const applyRequests: string[] = [];
    page.on('request', (request) => {
      if (request.method() === 'POST' && new URL(request.url()).pathname === '/api/apply') {
        applyRequests.push(request.postData() ?? '');
      }
    });
    await page.setViewportSize(DESKTOP);
    await page.addInitScript(saveTheme, 'light');
    await page.emulateMedia({ reducedMotion: 'no-preference' });
    await routes.goto(DIRECT);

    await test.step('the four sections show the populated draft and the linked outbound filter', async () => {
      await expect(routes.sectionHeadings).toHaveText(SIMPLE_SECTION_HEADINGS);
      await expect(routes.interception).toContainText(translate(SIMPLE_ROUTES_NS, 'interception.listed'));
      await expect(routes.interception).toContainText(
        translate(SIMPLE_ROUTES_NS, 'interception.inbounds', { count: STAND_COUNTS.inbounds })
      );
      await expect(routes.dns).toContainText(
        translate(SIMPLE_ROUTES_NS, 'dns.servers', { count: STAND_COUNTS.dnsResolvers })
      );
      await expect(routes.dns).toContainText(
        translate(SIMPLE_ROUTES_NS, 'dns.rules', { count: STAND_COUNTS.dnsRules })
      );
      await expect(routes.outbounds).toContainText(DIRECT);
      await expect(routes.rules).toContainText(DIRECT_RULE);
      await expect(routes.rules).not.toContainText(OTHER_RULE);
      await expect(routes.starter).toBeHidden();
      await expect(page.locator('html')).toHaveCSS('color-scheme', 'light');
      expect(await page.evaluate<number>('document.documentElement.scrollWidth')).toBeLessThanOrEqual(DESKTOP.width);
    });

    await test.step('the Simple header groups the title, views and actions without the config path', async () => {
      await expect(routes.configPath).toBeHidden();
      await expect(routes.views).toBeVisible();
      await expect(routes.openHistory).toBeVisible();
      await expect(routes.routingMode).toBeVisible();
      await expect(routes.addFromHeader).toBeHidden();
      const bounds = await Promise.all(
        [routes.title, routes.views, routes.openHistory].map(async (locator) => locator.boundingBox())
      );
      const centers = bounds.flatMap((box) => (box === null ? [] : [box.y + box.height * HALF]));
      expect(centers).toHaveLength(bounds.length);
      expect(Math.max(...centers) - Math.min(...centers)).toBeLessThanOrEqual(1);

      await routes.addFromOutbounds.press('Enter');
      await expect(routes.dialog).toBeVisible();
      await expect(routes.serverLink).toBeFocused();
      await page.keyboard.press('Escape');
      await expect(routes.dialog).toBeHidden();
      await expect(routes.addFromOutbounds).toBeFocused();
      await expect(applyBar.dirty).toBeHidden();
    });

    await test.step('an outbound tile toggles the same rule filter as the incoming link', async () => {
      const tile = routes.outboundTile(DIRECT);
      await expect(tile).toHaveAttribute('aria-pressed', 'true');
      await tile.press('Enter');
      await expect(page).toHaveURL('/config/simple');
      await expect(tile).toHaveAttribute('aria-pressed', 'false');
      await expect(routes.rules).toContainText(OTHER_RULE);

      await tile.press('Enter');
      await expect(page).toHaveURL('/config/simple?outbound=direct');
      await expect(tile).toBeFocused();
      await expect(routes.rules).toContainText(DIRECT_RULE);
      await expect(routes.rules).not.toContainText(OTHER_RULE);
      await expect(applyBar.dirty).toBeHidden();
    });

    await test.step('Escape preserves the rule filter, scroll position and trigger focus', async () => {
      await routes.addFromOutbounds.evaluate('(button) => button.scrollIntoView({ block: "center" })');
      const before = await routes.addFromOutbounds.boundingBox();
      await routes.addFromOutbounds.press('Enter');
      await expect(routes.dialog).toBeVisible();
      await routes.serverLink.fill(LINK);
      await page.keyboard.press('Escape');

      await expect(routes.dialog).toBeHidden();
      await expect(routes.addFromOutbounds).toBeFocused();
      const after = await routes.addFromOutbounds.boundingBox();
      expect(after).not.toBeNull();
      expect(after?.y).toBe(before?.y);
      await expect(page).toHaveURL('/config/simple?outbound=direct');
      await expect(routes.rules).toContainText(DIRECT_RULE);
      await expect(routes.rules).not.toContainText(OTHER_RULE);
      await expect(routes.outbounds).not.toContainText(SERVER);
      await expect(applyBar.dirty).toBeHidden();
    });

    await test.step('adding a server stays on Simple and stages it', async () => {
      await routes.addFromOutbounds.click();
      await routes.stageServer(LINK);

      await expect(routes.dialog).toBeHidden();
      await expect(routes.addFromOutbounds).toBeFocused();
      await expect(routes.outbounds).toContainText(SERVER);
      await expect(applyBar.dirty).toBeVisible();
    });

    await test.step('keyboard navigation visits Editor and JSON with the edit still pending', async () => {
      await routes.simpleView.press('ArrowRight');
      await expect(routes.editorView).toBeFocused();
      await page.keyboard.press('Enter');
      await expect(page).toHaveURL('/config?target=direct&targetKind=outbound');
      await expect(routes.configPath).toBeVisible();
      await expect(routes.addFromHeader).toBeHidden();

      await routes.editorOutbounds.click();
      await expect(page).toHaveURL('/config/outbounds');
      await expect(page.getByRole('button', { name: SERVER, exact: true })).toBeVisible();

      await routes.editorView.press('ArrowRight');
      await expect(routes.jsonView).toBeFocused();
      await page.keyboard.press('Enter');
      await expect(page).toHaveURL('/config/raw');
      await expect(routes.configPath).toBeVisible();
      await expect(routes.configText).toHaveValue(new RegExp(`"tag":\\s*"${SERVER}"`));

      await routes.jsonView.press('Home');
      await expect(routes.simpleView).toBeFocused();
      await page.keyboard.press('Enter');
      await expect(page).toHaveURL(/\/config\/simple(?:\?.*)?$/);
      await expect(routes.outbounds).toContainText(SERVER);
      await expect(applyBar.dirty).toBeVisible();
      expect(applyRequests).toHaveLength(0);
    });

    await test.step('history opens separately, and Apply sends the staged change shown in the difference', async () => {
      await routes.openHistory.click();
      await expect(routes.history).toBeVisible();
      await expect(routes.history.getByRole('listitem')).toHaveCount(MOCK_VERSION_COUNT);
      await page.keyboard.press('Escape');
      await expect(routes.history).toBeHidden();

      await applyBar.apply();
      await expect(applyBar.nodeChanges).toContainText(SERVER);
      expect(applyRequests).toHaveLength(0);
      await applyBar.confirmDiff();

      await expect(applyBar.confirmPrompt).toBeVisible();
      expect(applyRequests).toHaveLength(1);
      expect(applyRequests[0]).toContain(SERVER);
    });
  }
);

test(
  'Check route in Simple opens Diagnostics from both views and phone without starting active probes',
  { tag: E2E_TAG.Mock },
  async ({ page, simpleRoutesPage: routes, applyBar }) => {
    const diagRequests: string[] = [];
    page.on('request', (request) => {
      if (new URL(request.url()).pathname === '/api/diag') {
        diagRequests.push(request.url());
      }
    });

    await page.setViewportSize(DESKTOP);
    await page.addInitScript(saveTheme, 'light');
    await routes.goto('alt-fallback');

    await test.step('By type opens Diagnostics for the applied service without active probes', async () => {
      const checkLink = routes.rules.getByRole('link', {
        name: translate(SIMPLE_ROUTES_NS, 'checkRoute.forService', { service: 'google-ip' }),
        exact: true,
      });
      await expect(checkLink).toBeVisible();
      await checkLink.click();

      await expect(page).toHaveURL(/\/diagnostics\?.*service=google-ip/u);
      await expect(page.getByText(translate(DIAGNOSTICS_NS, 'service.configured.heading'))).toBeVisible();
      await expect(page.getByText('alt-fallback', { exact: true }).first()).toBeVisible();
      await expect(page.getByText(/Living Room TV/u)).toBeVisible();
      await expect(page.getByText(translate(DIAGNOSTICS_NS, 'idle.title'))).toBeVisible();
      expect(diagRequests).toHaveLength(0);
      await expect(applyBar.dirty).toBeHidden();
    });

    await test.step('In matching order opens Diagnostics for applied rules without modifying the draft', async () => {
      await routes.configNav.click();
      await routes.rules.waitFor({ state: 'visible' });
      await routes.rules
        .getByRole('button', { name: translate(SIMPLE_ROUTES_NS, 'list.byOrder'), exact: true })
        .click();

      const geminiLink = routes.rules.getByRole('link', {
        name: translate(SIMPLE_ROUTES_NS, 'checkRoute.forService', { service: 'gemini' }),
        exact: true,
      });
      await geminiLink.click();
      await expect(page).toHaveURL(/\/diagnostics\?.*service=gemini/u);
      await expect(page.getByText(translate(DIAGNOSTICS_NS, 'service.observations.status.none'))).toBeVisible();
      expect(diagRequests).toHaveLength(0);
      await expect(applyBar.dirty).toBeHidden();
    });
  }
);

test(
  'Carry a single outbound between Routes views, Explain an Editor filter that Simple cannot represent, and clear all rule filters in one action',
  { tag: E2E_TAG.Mock },
  async ({ page, simpleRoutesPage: routes, simpleRuleControls: controls, applyBar }) => {
    await page.setViewportSize(DESKTOP);
    await routes.goto(DIRECT);

    await test.step('move the outbound selection to Editor and back, then clear without changing the draft', async () => {
      await expect(routes.outboundTile(DIRECT)).toHaveAttribute('aria-pressed', 'true');
      await routes.editorView.press('Enter');
      await expect(page).toHaveURL('/config?target=direct&targetKind=outbound');
      await expect(page.getByText(DIRECT_RULE, { exact: true })).toBeVisible();
      await expect(page.getByText(OTHER_RULE, { exact: true })).toBeHidden();

      await routes.simpleView.click();
      await expect(page).toHaveURL('/config/simple?outbound=direct');
      await expect(routes.rules).toContainText(DIRECT_RULE);
      await expect(routes.rules).not.toContainText(OTHER_RULE);

      await controls.clearFilter.click();
      await expect(page).toHaveURL('/config/simple');
      await expect(routes.rules).toContainText(OTHER_RULE);
      await expect(applyBar.dirty).toBeHidden();
    });

    await test.step('explain why Editor facets were dropped and return to clear them together', async () => {
      await page.goto('/config?target=%5B%22direct%22%2C%22hijack-dns%22%5D&rule_set=video-sites');
      await routes.simpleView.press('Enter');
      await expect(page).toHaveURL('/config/simple');
      await expect(page.getByText(translate(CONFIG_TABS_NS, 'filterDrop.title'), { exact: true })).toBeVisible();
      await expect(routes.rules).toContainText(OTHER_RULE);

      await routes.returnToEditorFilter.press('Enter');
      await expect
        .poll(() => Object.fromEntries(new URL(page.url()).searchParams))
        .toEqual({
          target: '["direct","hijack-dns"]',
          rule_set: 'video-sites',
        });
      await page.getByRole('button', { name: translate(EDITOR_NS, 'filter.resetAll'), exact: true }).press('Enter');
      await expect(page).toHaveURL('/config');
      await expect(
        page.getByText(translate(SHARED_NS, 'count.rule', { count: MOCK_ROUTE_RULE_COUNT }), { exact: true })
      ).toBeVisible();
      await expect(applyBar.dirty).toBeHidden();
    });
  }
);
