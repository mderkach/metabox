import type { Page } from '@playwright/test';

import { CONFIG_DNS_EDIT_NS } from '../src/features/Config/ConfigDnsEdit/i18n/ConfigDnsEdit.namespace.generated.ts';
import { RULE_CATALOG_ADD_NS } from '../src/features/Rule/RuleCatalogAdd/i18n/RuleCatalogAdd.namespace.generated.ts';
import { SIMPLE_ROUTES_NS } from '../src/pages/SimpleRoutes/i18n/SimpleRoutes.namespace.generated.ts';
import { SHARED_NS } from '../src/shared/i18n/Shared.namespace.generated.ts';
import { E2E_TAG, expect, test, translate } from './fixtures/index.ts';

const CORE_VERSION = '1.14.3-extended-2.7.3';
const DESKTOP = { width: 1280, height: 800 };
const PHONE = { width: 375, height: 812 };
const JSON_INDENT = 2;
const EXIT = 'media-exit';
const BACKUP = 'backup';
const RESOLVER = 'media-resolver';
const CATEGORY = 'youtube';
const SET_TAG = 'geosite-youtube';
const FIRST_SERVER = 'first-server';
const SERVER_LINK = `vless://01234567-89ab-4cde-8123-456789abcdef@server.example.invalid:443#${FIRST_SERVER}`;
const INVALID_LEVEL = 'invalid-level';
const CHECK_OUTPUT = `FATAL invalid log level: ${INVALID_LEVEL}`;
const CONFIRM_WINDOW_MS = 60_000;
const TOAST_SETTLE_MS = 4500;
const NS_PER_MS = 1_000_000;
const PROVIDER = 'synthetic-provider';
const GROUP = 'subscription-group';
const CHILD = `${PROVIDER}/node-a`;
const SET_URL = 'https://raw.githubusercontent.com/SagerNet/sing-geosite/rule-set/geosite-youtube.srs';
const HIJACK = { inbound: ['queries'], action: 'hijack-dns' };
const CONFIG = {
  inbounds: [
    { type: 'socks', tag: 'client', listen: '127.0.0.1', listen_port: 11080 },
    { type: 'direct', tag: 'queries', listen: '127.0.0.1', listen_port: 1053, network: 'udp' },
  ],
  outbounds: [
    { type: 'direct', tag: EXIT },
    { type: 'socks', tag: BACKUP, server: '192.0.2.8', server_port: 1080 },
  ],
  dns: { servers: [{ type: 'tcp', tag: RESOLVER, detour: EXIT, server: '192.0.2.53' }], rules: [] },
  route: { rules: [HIJACK] },
};

async function openEmptyApplyStand(page: Page, starter = false) {
  await page.route(
    (url) => url.pathname === '/mocks/browser.ts',
    async (route) => {
      const response = await route.fetch();
      await route.fulfill({
        response,
        body: `${await response.text()}
          import { DAEMON_STATUS_FIXTURE } from '/src/entities/Daemon/__tests__/Daemon.fixture.ts';
          import { DATAPLANE_FIXTURE } from '/src/entities/Dataplane/__tests__/Dataplane.fixture.ts';
          import { createDataplaneMock } from '/src/entities/Dataplane/__tests__/Dataplane.handlers.ts';
          const plane = ${String(starter)} ? createDataplaneMock({
            ...DATAPLANE_FIXTURE,
            model: { ...DATAPLANE_FIXTURE.model, enabled: false, source_ip: [], source_mac: [] }
          }) : null;
          if (plane !== null) worker.use(...plane.handlers);
          let applied = '{}';
          let pending = applied;
          let transaction = null;
          let revision = 0;
          let sequence = 0;
          let deadline = 0;
          const hash = (value) => String(value).padStart(64, '0');
          const current = () => {
            if (transaction?.phase === 'awaiting_confirm') {
              const remaining = deadline - Date.now();
              if (remaining <= 0) {
                pending = applied;
                transaction = { ...transaction, phase: 'rolled_back', window: 0 };
              } else {
                transaction = { ...transaction, window: remaining * ${String(NS_PER_MS)} };
              }
            }
            return transaction;
          };
          const status = () => {
            const active = current();
            return active === null ? {} : { transaction: active, transaction_href: '/api/apply/' + active.id };
          };
          const child = { name: '${CHILD}', type: 'Socks5', udp: true, history: [] };
          const provider = () => JSON.parse(applied).providers?.find(({ tag }) => tag === '${PROVIDER}');

          worker.use(
            http.get('/api/config', () => {
              const awaiting = current()?.phase === 'awaiting_confirm';
              const etag = '"' + hash(awaiting ? revision + 1 : revision) + '"';
              return HttpResponse.text(awaiting ? pending : applied, { headers: { etag } });
            }),
            http.get('/api/status', () => HttpResponse.json({
              ...DAEMON_STATUS_FIXTURE,
              core: { ...DAEMON_STATUS_FIXTURE.core, version: '${CORE_VERSION}' },
              singbox_version: '${CORE_VERSION}',
              ...status(),
              ...plane?.status()
            })),
            http.post('/api/apply', async ({ request }) => {
              const candidate = await request.text();
              if (JSON.parse(candidate).log?.level === '${INVALID_LEVEL}') {
                return HttpResponse.json({
                  code: 'check_failed', message: 'sing-box rejected the config',
                  details: { stdout: '', stderr: '${CHECK_OUTPUT}', exit_code: 1 }
                }, { status: 422 });
              }
              pending = candidate;
              deadline = Date.now() + ${String(CONFIRM_WINDOW_MS)};
              transaction = {
                id: 'setup-apply-' + ++sequence, phase: 'awaiting_confirm',
                window: ${String(CONFIRM_WINDOW_MS * NS_PER_MS)}, sha256: hash(revision + 1)
              };
              return HttpResponse.json(transaction, { status: 202 });
            }),
            http.get('/api/apply/:id', () => HttpResponse.json(current())),
            http.post('/api/apply/:id/confirm', () => {
              if (current()?.phase !== 'awaiting_confirm') {
                return HttpResponse.json({ code: 'nothing_to_confirm' }, { status: 409 });
              }
              applied = pending;
              revision++;
              transaction = { ...transaction, phase: 'confirmed', window: 0 };
              return HttpResponse.json(transaction);
            }),
            http.get('/api/clash/providers/proxies', () => HttpResponse.json({ providers: provider() ? {
              '${PROVIDER}': { name: '${PROVIDER}', type: 'Proxy', vehicleType: 'HTTP', updatedAt: '2026-01-01T00:00:00Z', proxies: [child] }
            } : {} })),
            http.get('/api/clash/proxies', () => {
              const grouped = JSON.parse(applied).outbounds?.some(({ tag }) => tag === '${GROUP}');
              return HttpResponse.json({ proxies: {
                ...(provider() ? { [child.name]: child } : {}),
                ...(grouped ? { '${GROUP}': { ...child, name: '${GROUP}', type: 'Selector', all: [child.name], now: child.name } } : {})
              } });
            })
          );
        `,
      });
    }
  );
  await page.goto(starter ? '/overview' : '/config/simple');
}

test(
  'from an empty config, the first server and service share validation, confirmation and rollback',
  { tag: E2E_TAG.Mock },
  async ({ page, simpleCatalog: catalog, simpleRoutesPage: routes, simpleDns: dns, applyBar }) => {
    await page.setViewportSize(DESKTOP);
    await page.addInitScript({ content: "localStorage.setItem('theme', 'light')" });
    await page.clock.install();
    await openEmptyApplyStand(page);
    await routes.starter.waitFor();
    const suggestion = routes.rules.getByRole('button', { name: 'YouTube', exact: true });
    const findAnother = routes.rules.getByRole('button', { name: translate(SIMPLE_ROUTES_NS, 'catalog.findAnother') });
    const tile = routes.outboundTile(FIRST_SERVER);

    for (const name of ['YouTube', 'Discord', 'GitHub']) {
      await expect(routes.rules.getByRole('button', { name, exact: true })).toBeVisible();
    }
    await findAnother.press('Enter');
    await expect(catalog.search).toBeFocused();
    await expect(catalog.search).toHaveValue('');
    await catalog.cancel.press('Enter');
    await expect(findAnother).toBeFocused();
    await expect(applyBar.dirty).toBeHidden();

    await routes.addFromStarter.press('Enter');
    await routes.serverLink.fill(SERVER_LINK);
    await routes.addServer.press('Enter');
    await expect(routes.addFromOutbounds).toBeFocused();
    await expect(tile).toContainText(translate(SIMPLE_ROUTES_NS, 'outbounds.staged'));
    await expect(suggestion).toBeVisible();
    await page.setViewportSize(PHONE);
    await routes.outbounds
      .getByRole('link', { name: translate(SIMPLE_ROUTES_NS, 'outbounds.serviceSuggestions') })
      .press('Enter');
    await expect(suggestion).toBeInViewport();
    await page.keyboard.press('Tab');
    await expect(suggestion).toBeFocused();
    await page.setViewportSize(DESKTOP);
    await routes.jsonView.click();
    await routes.revealRawSecrets();
    await expect(routes.configText).toHaveValue(new RegExp(FIRST_SERVER));
    const serverDraft = await routes.configText.inputValue();
    await routes.editorView.click();
    await routes.editorOutbounds.click();
    await expect(page.getByText(FIRST_SERVER, { exact: true })).toBeVisible();
    await routes.simpleView.click();
    await tile.press('Enter');
    await expect(page).toHaveURL(`/config/simple?outbound=${FIRST_SERVER}`);
    await suggestion.focus();
    await suggestion.scrollIntoViewIfNeeded();
    await expect(suggestion).toBeInViewport({ ratio: 1 });
    const position = await suggestion.boundingBox();
    await page.keyboard.press('Enter');
    await expect(catalog.search).toHaveValue('YouTube');
    await expect(catalog.service(CATEGORY, 'v2fly')).toBeVisible();
    await expect(catalog.outbound).toContainText(FIRST_SERVER);
    await expect(catalog.outbound).toHaveAccessibleDescription(translate(RULE_CATALOG_ADD_NS, 'stagedStatus'));
    await expect(catalog.dialog).toContainText(
      translate(RULE_CATALOG_ADD_NS, 'blocker.exit', { detail: FIRST_SERVER })
    );
    await expect(catalog.submit).toBeDisabled();
    await page.keyboard.press('Escape');
    await expect(suggestion).toBeFocused();
    expect((await suggestion.boundingBox())?.y).toBe(position?.y);
    await expect(page).toHaveURL(`/config/simple?outbound=${FIRST_SERVER}`);
    await routes.jsonView.click();
    await routes.revealRawSecrets();
    await expect(routes.configText).toHaveValue(serverDraft);

    await test.step('a failed core check keeps the same draft across the three views', async () => {
      const invalid = serverDraft.replace('{', `{\n  "log": {"level": "${INVALID_LEVEL}"},`);
      await routes.configText.fill(invalid);
      await routes.simpleView.click();
      await applyBar.apply();
      await expect(applyBar.nodeChanges).toContainText(FIRST_SERVER);
      await applyBar.confirmDiff();
      await expect(applyBar.checkFailure).toBeVisible();
      await expect(applyBar.region).toContainText(CHECK_OUTPUT);
      await expect(applyBar.confirmPrompt).toBeHidden();
      await routes.editorView.click();
      await routes.editorOutbounds.click();
      await expect(page.getByText(FIRST_SERVER, { exact: true })).toBeVisible();
      await routes.jsonView.click();
      await routes.revealRawSecrets();
      await expect(routes.configText).toHaveValue(invalid);
      await page.clock.fastForward(TOAST_SETTLE_MS);
    });

    await test.step('repair the draft and explicitly keep the first server', async () => {
      await routes.configText.fill(serverDraft);
      await routes.simpleView.click();
      await applyBar.apply();
      await applyBar.confirmDiff();
      await expect(applyBar.confirmPrompt).toBeVisible();
      await expect(tile).toContainText(translate(SIMPLE_ROUTES_NS, 'outbounds.staged'));
      await applyBar.keep();

      await expect(applyBar.confirmed).toBeVisible();
      await page.clock.fastForward(TOAST_SETTLE_MS);
      await expect(tile).toBeVisible();
      await expect(tile).not.toContainText(translate(SIMPLE_ROUTES_NS, 'outbounds.staged'));
      await expect(applyBar.dirty).toBeHidden();
      await suggestion.press('Enter');
      await expect(catalog.outbound).toHaveAccessibleDescription(translate(RULE_CATALOG_ADD_NS, 'appliedStatus'));
      await expect(catalog.dialog).toContainText(
        translate(RULE_CATALOG_ADD_NS, 'blocker.exit', { detail: FIRST_SERVER })
      );
      await expect(catalog.submit).toBeDisabled();
      await catalog.cancel.press('Enter');
    });

    await test.step('stage the first service after explicitly configuring eligible ingress, exit and DNS', async () => {
      const saved: unknown = JSON.parse(serverDraft);
      if (typeof saved !== 'object' || saved === null || !('outbounds' in saved) || !Array.isArray(saved.outbounds)) {
        throw new Error('The first server is missing from the saved outbounds');
      }
      const outbounds: unknown[] = saved.outbounds;
      const compatible = { ...saved, ...CONFIG, outbounds: [...outbounds, ...CONFIG.outbounds] };
      await routes.jsonView.click();
      await routes.revealRawSecrets();
      await routes.configText.fill(JSON.stringify(compatible, null, JSON_INDENT));
      await routes.simpleView.click();
      await suggestion.press('Enter');
      await catalog.service(CATEGORY, 'v2fly').press('Space');
      const stagedStatus = translate(RULE_CATALOG_ADD_NS, 'stagedStatus');
      await catalog.select(catalog.outbound, `${EXIT} · ${stagedStatus}`);
      await expect(catalog.outbound).toHaveAccessibleDescription(stagedStatus);
      await catalog.select(catalog.resolver, RESOLVER);
      await expect(catalog.dialog).toContainText(translate(RULE_CATALOG_ADD_NS, 'routeRow', { position: 2 }));
      await expect(catalog.dialog).toContainText(translate(RULE_CATALOG_ADD_NS, 'dnsRow', { position: 1 }));
      await catalog.submit.press('Enter');
      await expect(catalog.trigger).toBeFocused();

      await dns.settings.press('Enter');
      await dns.advanced.press('Enter');
      await dns.select(dns.family, translate(CONFIG_DNS_EDIT_NS, 'options.strategy.prefer_ipv6'));
      await routes.jsonView.click();
      await routes.revealRawSecrets();
      const staged: unknown = JSON.parse(await routes.configText.inputValue());
      expect(staged).toEqual({
        ...compatible,
        route: {
          rules: [HIJACK, { action: 'route', rule_set: [SET_TAG], outbound: EXIT }],
          rule_set: [{ type: 'remote', tag: SET_TAG, format: 'binary', url: SET_URL }],
        },
        dns: {
          ...compatible.dns,
          strategy: 'prefer_ipv6',
          rules: [{ action: 'route', rule_set: [SET_TAG], server: RESOLVER }],
        },
      });
    });

    await test.step('the pair appears together in the diff and a missed confirmation restores the saved config', async () => {
      const staged = await routes.configText.inputValue();
      await routes.simpleView.click();
      await applyBar.apply();
      await expect(applyBar.ruleChanges).toContainText(SET_TAG);
      await expect(applyBar.nodeChanges).toContainText(translate(SHARED_NS, 'nodeKind.dnsRules'));
      await expect(applyBar.nodeChanges).toContainText(SET_TAG);
      await applyBar.showChangesText();
      await expect(applyBar.diff).toContainText(new RegExp(`"outbound":\\s*"${EXIT}"`));
      await expect(applyBar.diff).toContainText(new RegExp(`"server":\\s*"${RESOLVER}"`));
      await expect(applyBar.diff).toContainText('prefer_ipv6');
      await applyBar.confirmDiff();
      await expect(applyBar.confirmPrompt).toBeVisible();
      await routes.jsonView.click();
      await routes.revealRawSecrets();
      await expect(applyBar.confirmPrompt).toBeVisible();
      await page.clock.fastForward(CONFIRM_WINDOW_MS);
      await expect(applyBar.rolledBack).toBeVisible();
      await expect(applyBar.keepButton).toBeHidden();
      await expect(routes.configText).toHaveValue(staged);
      await expect(applyBar.dirty).toBeVisible();
      await expect(tile).toBeHidden();
      await routes.simpleView.click();
      await expect(tile).toBeVisible();
      await expect(tile).not.toContainText(translate(SIMPLE_ROUTES_NS, 'outbounds.staged'));
      await expect(routes.outboundTile(EXIT)).toContainText(translate(SIMPLE_ROUTES_NS, 'outbounds.staged'));
      await applyBar.apply();
      await expect(applyBar.ruleChanges).toContainText(SET_TAG);
      await expect(applyBar.nodeChanges).toContainText(translate(SHARED_NS, 'nodeKind.dnsRules'));
      await expect(applyBar.nodeChanges).not.toContainText(FIRST_SERVER);
    });
  }
);

test(
  'Simple starts managed routing from an empty config at 1440 px in light',
  { tag: E2E_TAG.Mock },
  async ({ page, simpleRoutesPage: routes, interception, simpleCatalog: catalog, applyBar }) => {
    const viewport = { width: 1440, height: 900 };
    await page.setViewportSize(viewport);
    await page.addInitScript(() => {
      localStorage.setItem('theme', 'light');
    });
    await openEmptyApplyStand(page, true);
    const link = SERVER_LINK.replace('server.example.invalid', '198.51.100.44');

    await test.step('find Simple from Overview, import the server and select a device locally', async () => {
      await routes.configNav.click();
      await expect(routes.starter).toBeVisible();
      await routes.addFromStarter.click();
      await routes.stageServer(link);
      await interception.settings.click();
      await interception.picker.click();
      await interception.device('laptop').check();
      await expect(interception.review).toBeDisabled();
      await expect(routes.interception).toContainText(translate(SIMPLE_ROUTES_NS, 'firstSetup.waitForConfig'));
    });

    await test.step('configure DNS and stage the service with a verified path through the first server', async () => {
      await routes.firstSetupAddress.fill('192.0.2.53');
      await routes.stageFirstSetup.click();
      await expect(routes.dns).toContainText(translate(SIMPLE_ROUTES_NS, 'firstSetup.staged'));
      await catalog.trigger.click();
      await catalog.search.fill('YouTube');
      await catalog.service(CATEGORY, 'v2fly').click();
      await expect(catalog.outbound).toContainText(FIRST_SERVER);
      await catalog.select(catalog.resolver, 'dns-proxy');
      await expect(catalog.dialog).toContainText(translate(RULE_CATALOG_ADD_NS, 'routeRow', { position: 3 }));
      await expect(catalog.dialog).toContainText(translate(RULE_CATALOG_ADD_NS, 'dnsRow', { position: 1 }));
      await catalog.submit.click();
    });

    await test.step('review and keep both config changes, then review and keep the device scope', async () => {
      await applyBar.apply();
      await expect(applyBar.ruleChanges).toContainText(SET_TAG);
      await applyBar.showChangesText();
      await expect(applyBar.diff).toContainText(new RegExp(`"outbound":\\s*"${FIRST_SERVER}"`));
      await expect(applyBar.diff).toContainText(/"server":\s*"dns-proxy"/);
      await expect
        .poll(async () => page.evaluate<number>('document.documentElement.scrollWidth'))
        .toBeLessThanOrEqual(viewport.width);
      await applyBar.confirmDiff();
      await expect(applyBar.confirmPrompt).toBeVisible();
      await applyBar.keep();
      await expect(applyBar.confirmed).toBeVisible();
      await interception.review.click();
      await expect(interception.preview).toContainText('laptop');
      await interception.enable.click();
      await expect(interception.keep).toBeVisible();
      await interception.keep.click();
      await expect(interception.keep).toBeHidden();
      await expect(interception.review).toBeDisabled();
      await expect(interception.scope).toContainText('laptop');
    });
  }
);
