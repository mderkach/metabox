import { SHARED_NS } from '../src/shared/i18n/Shared.namespace.generated.ts';
import { APP_SIDEBAR_NS } from '../src/widgets/AppSidebar/i18n/AppSidebar.namespace.generated.ts';
import { DAEMON_SERVICE_NS } from '../src/widgets/Daemon/DaemonService/i18n/DaemonService.namespace.generated.ts';
import { E2E_TAG, expect, test, translate } from './fixtures/index.ts';

const DESKTOP = { width: 1440, height: 900 };
const PHONE = { width: 375, height: 812 };
const MIN_UNDO_BUTTON_HEIGHT = 31;
const CORE_VERSION = '1.14.3-extended-2.7.3';
const OLDER_CORE_VERSION = '1.13.19-extended-2.6.6';
const SERVER_LINK = 'vless://01234567-89ab-4cde-8123-456789abcdef@server.example.invalid:443#mode-test-server';

function saveTheme(theme: string) {
  localStorage.setItem('theme', theme);
}

test(
  'Overview header mode switch, undo toast, and shell banner stay consistent across Overview, Routes and Connections',
  { tag: E2E_TAG.Mock },
  async ({ page, overviewPage, simpleRoutesPage, applyBar }) => {
    const modePatches: unknown[] = [];
    page.on('request', (request) => {
      if (request.method() === 'PATCH' && new URL(request.url()).pathname === '/api/clash/configs') {
        modePatches.push(request.postDataJSON());
      }
    });

    await page.setViewportSize(DESKTOP);
    await page.addInitScript(saveTheme, 'dark');
    await overviewPage.goto();

    await test.step('Overview header aligns mode switch and Restart core with matching height and safe cancel', async () => {
      await expect(overviewPage.routingMode).toBeVisible();
      await expect(overviewPage.restartCore).toBeVisible();

      const [modeBox, restartBox] = await Promise.all([
        overviewPage.routingMode.boundingBox(),
        overviewPage.restartCore.boundingBox(),
      ]);
      expect(modeBox).not.toBeNull();
      expect(restartBox).not.toBeNull();
      expect(Math.abs((modeBox?.height ?? 0) - (restartBox?.height ?? 0))).toBeLessThanOrEqual(1);
      expect((modeBox?.x ?? 0) + (modeBox?.width ?? 0)).toBeLessThan(restartBox?.x ?? 0);

      await overviewPage.restartCore.click();
      const dialog = page.getByRole('alertdialog', {
        name: translate(DAEMON_SERVICE_NS, 'restart.title'),
        exact: true,
      });
      await expect(dialog).toBeVisible();
      await expect(dialog).toContainText(translate(DAEMON_SERVICE_NS, 'restart.description'));
      await dialog.getByRole('button', { name: translate(SHARED_NS, 'action.cancel'), exact: true }).click();
      await expect(dialog).toBeHidden();
      await expect(overviewPage.restartCore).toBeFocused();
    });

    await test.step('switching modes distinguishes 10 s undo of the last switch from returning to the default', async () => {
      const globalLabel = translate(SHARED_NS, 'clashMode.allProxy', { outbound: 'proxy' });
      const directLabel = translate(SHARED_NS, 'clashMode.allDirect');

      await overviewPage.routingMode.click();
      await page.getByRole('option', { name: globalLabel, exact: true }).click();
      await expect(overviewPage.routingMode).toContainText(globalLabel);
      await expect(applyBar.dirty).toBeHidden();

      await overviewPage.routingMode.click();
      await page.getByRole('option', { name: directLabel, exact: true }).click();
      await expect(overviewPage.routingMode).toContainText(directLabel);
      expect(modePatches).toEqual([{ mode: 'Global' }, { mode: 'Direct' }]);

      const undo = page.getByRole('button', { name: translate(SHARED_NS, 'clashMode.undo'), exact: true });
      await expect(undo).toBeVisible();
      const undoBox = await undo.boundingBox();
      expect(undoBox?.height ?? 0).toBeGreaterThanOrEqual(MIN_UNDO_BUTTON_HEIGHT);
      await undo.click();

      await expect(overviewPage.routingMode).toContainText(globalLabel);
      await expect.poll(() => modePatches).toEqual([{ mode: 'Global' }, { mode: 'Direct' }, { mode: 'Global' }]);
      await expect(
        page.getByRole('button', { name: translate(SHARED_NS, 'clashMode.banner.restoreRules'), exact: true })
      ).toBeVisible();
    });

    await test.step('the active mode and shell banner persist across Routes and Connections until default is restored', async () => {
      const directLabel = translate(SHARED_NS, 'clashMode.allDirect');
      const rulesLabel = translate(SHARED_NS, 'clashMode.rule');
      const restoreRules = page.getByRole('button', {
        name: translate(SHARED_NS, 'clashMode.banner.restoreRules'),
        exact: true,
      });

      await overviewPage.routingMode.click();
      await page.getByRole('option', { name: directLabel, exact: true }).click();
      await expect(overviewPage.routingMode).toContainText(directLabel);
      await expect(page.getByText(translate(SHARED_NS, 'clashMode.banner.direct'))).toBeVisible();

      const nav = page.getByRole('navigation', { name: translate(APP_SIDEBAR_NS, 'nav.label') });
      await nav.getByRole('link', { name: translate(SHARED_NS, 'section.config'), exact: true }).click();
      await expect(simpleRoutesPage.routingMode).toContainText(directLabel);
      await expect(restoreRules).toBeVisible();
      await expect(applyBar.dirty).toBeHidden();

      await nav.getByRole('link', { name: translate(SHARED_NS, 'section.connections'), exact: true }).click();
      await expect(page).toHaveURL('/connections');
      await expect(restoreRules).toBeVisible();

      await restoreRules.click();
      await expect(restoreRules).toBeHidden();

      await nav.getByRole('link', { name: translate(SHARED_NS, 'section.overview'), exact: true }).click();
      await expect(overviewPage.routingMode).toContainText(rulesLabel);
    });
  }
);

test(
  'Routes switches mode without touching a draft and updates Overview',
  { tag: E2E_TAG.Mock },
  async ({ page, overviewPage, simpleRoutesPage, applyBar }) => {
    await page.setViewportSize(DESKTOP);
    await page.addInitScript(saveTheme, 'light');
    await simpleRoutesPage.goto('direct');

    await test.step('switching mode from Routes preserves a pending draft and updates Overview', async () => {
      await simpleRoutesPage.addFromOutbounds.click();
      await simpleRoutesPage.stageServer(SERVER_LINK);
      await expect(applyBar.dirty).toBeVisible();

      const directLabel = translate(SHARED_NS, 'clashMode.allDirect');
      await simpleRoutesPage.routingMode.click();
      await page.getByRole('option', { name: directLabel, exact: true }).click();
      await expect(simpleRoutesPage.routingMode).toContainText(directLabel);
      await expect(applyBar.dirty).toBeVisible();

      const nav = page.getByRole('navigation', { name: translate(APP_SIDEBAR_NS, 'nav.label') });
      await nav.getByRole('link', { name: translate(SHARED_NS, 'section.overview'), exact: true }).click();
      await expect(overviewPage.routingMode).toContainText(directLabel);
      await expect(applyBar.dirty).toBeVisible();
    });
  }
);

test(
  'reverts to the previous mode and shows an error toast when the runtime rejects a switch',
  { tag: E2E_TAG.Mock },
  async ({ page, overviewPage }) => {
    await page.setViewportSize(DESKTOP);
    await page.route(
      (url) => url.pathname === '/mocks/browser.ts',
      async (route) => {
        const response = await route.fetch();
        const override = `
          worker.use(
            http.patch('/api/clash/configs', () =>
              HttpResponse.json({ code: 'runtime_unavailable', message: 'core down' }, { status: 502 })
            )
          );
        `;
        await route.fulfill({ response, body: `${await response.text()}\n${override}` });
      }
    );

    await overviewPage.goto();
    const rulesLabel = translate(SHARED_NS, 'clashMode.rule');
    const directLabel = translate(SHARED_NS, 'clashMode.allDirect');
    await expect(overviewPage.routingMode).toContainText(rulesLabel);

    await overviewPage.routingMode.click();
    await page.getByRole('option', { name: directLabel, exact: true }).click();

    await expect(overviewPage.routingMode).toContainText(rulesLabel);
    await expect(page.getByText(new RegExp(translate(SHARED_NS, 'toast.clashMode.failed')))).toBeVisible();
  }
);

test(
  'hides the mode switch on Overview and Routes when the running config has no clash_mode rules',
  { tag: E2E_TAG.Mock },
  async ({ page, overviewPage, simpleRoutesPage }) => {
    await page.setViewportSize(DESKTOP);
    await simpleRoutesPage.mockConfig({
      outbounds: [{ type: 'direct', tag: 'direct' }],
      route: { rules: [{ domain_suffix: ['example.com'], outbound: 'direct' }] },
    });

    await overviewPage.goto();
    await expect(overviewPage.restartCore).toBeVisible();
    await expect(overviewPage.routingMode).toBeHidden();

    const nav = page.getByRole('navigation', { name: translate(APP_SIDEBAR_NS, 'nav.label') });
    await nav.getByRole('link', { name: translate(SHARED_NS, 'section.config'), exact: true }).click();
    await expect(simpleRoutesPage.title).toBeVisible();
    await expect(simpleRoutesPage.routingMode).toBeHidden();
  }
);

test(
  'honours a custom experimental.clash_api.default_mode in the shell banner',
  { tag: E2E_TAG.Mock },
  async ({ page, overviewPage }) => {
    await page.setViewportSize(DESKTOP);
    const customConfig = JSON.stringify({
      experimental: { clash_api: { default_mode: 'Office' } },
      outbounds: [
        { type: 'direct', tag: 'direct' },
        { type: 'vless', tag: 'office-vpn' },
      ],
      route: {
        rules: [
          { clash_mode: 'Direct', outbound: 'direct' },
          { clash_mode: 'Office', outbound: 'office-vpn' },
        ],
      },
    });
    await page.route(
      (url) => url.pathname === '/mocks/browser.ts',
      async (route) => {
        const response = await route.fetch();
        const override = `
          let customMode = 'Office';
          worker.use(
            http.get('/api/config', () => HttpResponse.text(${JSON.stringify(customConfig)})),
            http.get('/api/clash/configs', () => HttpResponse.json({
              mode: customMode,
              'mode-list': ['Office', 'Rule', 'Direct'],
              'log-level': 'error',
              'allow-lan': false,
              'bind-address': '*',
              ipv6: false,
            })),
            http.patch('/api/clash/configs', async ({ request }) => {
              const body = await request.json();
              if (body && typeof body.mode === 'string') customMode = body.mode;
              return new HttpResponse(null, { status: 204 });
            })
          );
        `;
        await route.fulfill({ response, body: `${await response.text()}\n${override}` });
      }
    );

    await overviewPage.goto();
    const restoreOffice = page.getByRole('button', {
      name: translate(SHARED_NS, 'clashMode.banner.restore', { mode: 'Office' }),
      exact: true,
    });
    await expect(overviewPage.routingMode).toContainText(
      translate(SHARED_NS, 'clashMode.allProxy', { outbound: 'office-vpn' })
    );
    await expect(restoreOffice).toBeHidden();

    await overviewPage.routingMode.click();
    await page.getByRole('option', { name: translate(SHARED_NS, 'clashMode.allDirect'), exact: true }).click();
    await expect(restoreOffice).toBeVisible();

    await restoreOffice.click();
    await expect(restoreOffice).toBeHidden();
    await expect(overviewPage.routingMode).toContainText(
      translate(SHARED_NS, 'clashMode.allProxy', { outbound: 'office-vpn' })
    );
  }
);

test(
  'shows full core version in expanded and collapsed sidebar on desktop',
  { tag: E2E_TAG.Mock },
  async ({ page, overviewPage }) => {
    await page.setViewportSize(DESKTOP);
    await overviewPage.goto();

    const sidebar = page.getByRole('complementary', { name: translate(APP_SIDEBAR_NS, 'label') });
    await expect(sidebar.getByText(CORE_VERSION, { exact: true })).toBeVisible();

    await sidebar.getByRole('button', { name: translate(APP_SIDEBAR_NS, 'nav.collapse'), exact: true }).click();
    const collapsedLabel = translate(APP_SIDEBAR_NS, 'service.withVersion', {
      status: translate(APP_SIDEBAR_NS, 'service.running'),
      version: CORE_VERSION,
    });
    await expect(sidebar.getByRole('button', { name: collapsedLabel })).toBeVisible();
    await expect(sidebar.getByTitle(collapsedLabel)).toBeVisible();
  }
);

test(
  'shows amber More dot on phone for an older core and aligns Overview header controls at 375 px',
  { tag: E2E_TAG.Mock },
  async ({ page, overviewPage }) => {
    await page.setViewportSize(PHONE);
    await page.addInitScript(saveTheme, 'light');
    const olderConfig = JSON.stringify({
      outbounds: [{ type: 'direct', tag: 'direct' }],
      route: { rules: [{ clash_mode: 'Direct', outbound: 'direct' }] },
    });
    await page.route(
      (url) => url.pathname === '/mocks/browser.ts',
      async (route) => {
        const response = await route.fetch();
        const override = `
          import { DAEMON_STATUS_FIXTURE, SERVICE_RUNNING_FIXTURE } from '/src/entities/Daemon/__tests__/Daemon.fixture.ts';
          const olderService = { ...SERVICE_RUNNING_FIXTURE, binary: ${JSON.stringify(OLDER_CORE_VERSION)} };
          worker.use(
            http.get('/api/config', () => HttpResponse.text(${JSON.stringify(olderConfig)})),
            http.get('/api/service', () => HttpResponse.json(olderService)),
            http.get('/api/status', () => HttpResponse.json({
              ...DAEMON_STATUS_FIXTURE,
              core: { ...DAEMON_STATUS_FIXTURE.core, version: ${JSON.stringify(OLDER_CORE_VERSION)} },
              singbox_version: ${JSON.stringify(OLDER_CORE_VERSION)},
            })),
            http.get('/api/events', () => new HttpResponse(
              'event: service\\ndata: ' + JSON.stringify({ seq: 1, data: olderService }) + '\\n\\n',
              { headers: { 'content-type': 'text/event-stream' } }
            ))
          );
        `;
        await route.fulfill({ response, body: `${await response.text()}\n${override}` });
      }
    );

    await overviewPage.goto();

    const more = page.getByRole('button', {
      name: translate(APP_SIDEBAR_NS, 'more.withStatus', {
        status: translate(APP_SIDEBAR_NS, 'drift.older'),
      }),
      exact: true,
    });
    await expect(more).toBeVisible();
    await expect(overviewPage.routingMode).toBeVisible();
    await expect(overviewPage.restartCore).toBeVisible();
    const [modeBox, restartBox] = await Promise.all([
      overviewPage.routingMode.boundingBox(),
      overviewPage.restartCore.boundingBox(),
    ]);
    expect(Math.abs((modeBox?.height ?? 0) - (restartBox?.height ?? 0))).toBeLessThanOrEqual(1);
    expect((modeBox?.y ?? 0) + (modeBox?.height ?? 0)).toBeLessThanOrEqual(restartBox?.y ?? 0);
    expect(await page.evaluate<number>('document.documentElement.scrollWidth')).toBeLessThanOrEqual(PHONE.width);
  }
);
