import type { Page } from '@playwright/test';

import { OVERVIEW_NS } from '../src/pages/Overview/i18n/Overview.namespace.generated.ts';
import { SHARED_NS } from '../src/shared/i18n/Shared.namespace.generated.ts';
import { E2E_TAG, expect, test, translate } from './fixtures/index.ts';

const DESKTOP = { width: 1440, height: 900 };
const PHONE = { width: 375, height: 812 };
const VIEWPORTS = [DESKTOP, PHONE] as const;
const THEMES = ['light', 'dark'] as const;

const GROUP = 'proxy-group';
const SERVER = 'edge-a';
const COMPUTED_NORM = 180;
const CUSTOM_NORM = 500;
const NORMAL_DELAY = 120;
const CURRENT_DELAY = 240;
const HTTP_OK = 200;
const AT = '2026-11-22T17:01:00Z';

declare const localStorage: { setItem: (key: string, value: string) => void };

function saveTheme(theme: string) {
  localStorage.setItem('theme', theme);
}

async function installNormalAndLatencyMock(page: Page, initialDelay: number) {
  await page.route(
    (url) => url.pathname === '/mocks/browser.ts',
    async (route) => {
      const response = await route.fetch();
      const body = await response.text();
      const setup = `
        (() => {
          const at = ${JSON.stringify(AT)};
          const computedNorm = ${String(COMPUTED_NORM)};
          const currentDelay = ${String(initialDelay)};
          const group = ${JSON.stringify(GROUP)};
          const server = ${JSON.stringify(SERVER)};
          const entries = new Map();
          const config = {
            log: { level: 'debug' },
            inbounds: [{ type: 'mixed', tag: 'mixed-in', listen: '127.0.0.1', listen_port: 2080 }],
            outbounds: [
              { type: 'selector', tag: group, outbounds: [server] },
              { type: 'socks', tag: server, server: '198.51.100.1', server_port: 1080 },
              { type: 'direct', tag: 'direct' },
            ],
            route: {
              rules: [{ domain_suffix: ['app.example'], outbound: group }],
              final: 'direct',
            },
          };
          const raw = JSON.stringify(config, null, 2);
          const recent = [
            { at: '2026-11-22T16:59:00Z', delay_ms: currentDelay },
            { at: '2026-11-22T17:00:00Z', delay_ms: currentDelay },
            { at, delay_ms: currentDelay },
          ];
          const hourly = [{ hour: '2026-11-22T16:00:00Z', delay_ms: computedNorm }];
          const buildLatency = () => {
            const manual = entries.get(server)?.norm_ms;
            const norm = manual ?? computedNorm;
            const level = currentDelay > norm ? 'above_norm' : 'within_norm';
            return {
              servers: [
                {
                  tag: server,
                  computed_usual_ms: computedNorm,
                  usual_ms: norm,
                  origin: manual !== undefined ? 'manual' : 'computed',
                  current: { at, delay_ms: currentDelay },
                  recent,
                  hourly,
                  level,
                },
              ],
            };
          };
          const systemPayload = {
            load: { one: 0.12, five: 0.1, fifteen: 0.08, cores: 4 },
            memory: { total: 1024 * 1024 * 1024, available: 512 * 1024 * 1024 },
            thermal: [{ name: 'cpu-thermal', milli: 48000 }],
            uplink: { name: 'wan', rx: 1200, tx: 400 },
            share: {
              link: 100 * 1024 * 1024,
              proxy: 50 * 1024 * 1024,
              split: { proxy: 30 * 1024 * 1024, direct: 20 * 1024 * 1024, block: 0 },
              seconds: 600,
            },
            outbounds: [
              { tag: group, bytes: 30 * 1024 * 1024, rate: 1024, origin: 'computed' },
              {
                tag: 'direct',
                bytes: 0,
                rate: 0,
                origin: 'observed',
                final: { bytes: 20 * 1024 * 1024, rate: 512, origin: 'computed' },
              },
            ],
            servers: [{ tag: server, bytes: 30 * 1024 * 1024, rate: 1024, origin: 'computed' }],
            blocked: {
              count: 4,
              origin: 'computed',
              reject: { used: false, visible: true },
              block: { used: false, visible: true },
            },
            singbox: { pid: 4242, rss: 48 * 1024 * 1024 },
            daemon: { rss: 20 * 1024 * 1024, heap: 4 * 1024 * 1024, goroutines: 22 },
            uptime: 600,
          };
          const servicePayload = {
            managed: true,
            active: true,
            pid: 4242,
            binary: '1.14.3-extended-2.7.3',
            core: 'sing-box',
            interception: 'redirect',
          };
          const connectionsPayload = {
            downloadTotal: 25 * 1024 * 1024,
            uploadTotal: 25 * 1024 * 1024,
            connections: [],
          };
          const sseBody =
            'event: service\\ndata: ' + JSON.stringify({ topic: 'service', seq: 1, data: servicePayload }) + '\\n\\n' +
            'event: system\\ndata: ' + JSON.stringify({ topic: 'system', seq: 2, data: systemPayload }) + '\\n\\n' +
            'event: traffic\\ndata: ' + JSON.stringify({ topic: 'traffic', seq: 3, data: { up: 1024, down: 2048 } }) + '\\n\\n' +
            'event: connections\\ndata: ' + JSON.stringify({ topic: 'connections', seq: 4, data: connectionsPayload }) + '\\n\\n';

          worker.use(
            http.get('/api/config', () => HttpResponse.text(raw, { headers: { etag: '"e2e-normal-v1"' } })),
            http.get('/api/clash/proxies', () =>
              HttpResponse.json({
                proxies: {
                  [group]: { name: group, type: 'Selector', udp: true, history: [], all: [server], now: server },
                  [server]: { name: server, type: 'VLESS', udp: true, history: [{ time: at, delay: currentDelay }] },
                  direct: { name: 'direct', type: 'Direct', udp: true, history: [] },
                },
              })
            ),
            http.get('/api/outbounds', () => HttpResponse.json(Object.fromEntries(entries))),
            http.put('/api/outbounds/:tag', async ({ request }) => {
              const tag = decodeURIComponent(new URL(request.url).pathname.slice('/api/outbounds/'.length));
              const body = await request.json();
              if (typeof body !== 'object' || body === null) return HttpResponse.json({}, { status: 400 });
              if (body.label === undefined && body.norm_ms === undefined) entries.delete(tag);
              else entries.set(tag, body);
              return HttpResponse.json(Object.fromEntries(entries));
            }),
            http.get('/api/latency', () => HttpResponse.json(buildLatency())),
            http.get('/api/dataplane', () => HttpResponse.json({ checked_at: at, ok: true, issues: [] })),
            http.get('/api/events', () => {
              const encoder = new TextEncoder();
              const stream = new ReadableStream({
                start(controller) {
                  controller.enqueue(encoder.encode(sseBody));
                },
                cancel() {},
              });
              return new HttpResponse(stream, {
                headers: { 'content-type': 'text/event-stream', 'cache-control': 'no-cache' },
              });
            })
          );
        })();
      `;
      await route.fulfill({ response, body: `${body}\n${setup}` });
    }
  );
}

for (const viewport of VIEWPORTS) {
  for (const theme of THEMES) {
    test.describe(`Overview normal state & latency norm at ${String(viewport.width)} px in ${theme}`, () => {
      test.use({ viewport, colorScheme: theme });

      test(
        'renders normal Overview state without attention items or horizontal overflow',
        { tag: E2E_TAG.Mock },
        async ({ page, overviewPage }) => {
          await page.addInitScript(saveTheme, theme);
          await installNormalAndLatencyMock(page, NORMAL_DELAY);
          await overviewPage.goto();

          await expect(page.locator('html')).toHaveCSS('color-scheme', theme);
          await expect(overviewPage.verdict('verdict.ok')).toBeVisible();
          await expect(overviewPage.attention).toBeHidden();
          await expect(overviewPage.trafficShares).toBeVisible();
          await expect(overviewPage.outbounds).toBeVisible();
          await expect(overviewPage.outbounds).toContainText(GROUP);
          await expect(overviewPage.outbounds).toContainText(SERVER);

          const scrollWidth = await page.evaluate<number>('document.documentElement.scrollWidth');
          expect(scrollWidth).toBeLessThanOrEqual(viewport.width);
        }
      );

      test(
        'reflects custom and automatic usual latency changes from Proxies on Overview',
        { tag: E2E_TAG.Mock },
        async ({ page, overviewPage, proxiesPage }) => {
          await page.addInitScript(saveTheme, theme);
          await installNormalAndLatencyMock(page, CURRENT_DELAY);

          const nav = page.getByRole('navigation');
          const goProxies = async () =>
            nav.getByRole('link', { name: translate(SHARED_NS, 'section.proxies'), exact: true }).click();
          const goOverview = async () =>
            nav.getByRole('link', { name: translate(SHARED_NS, 'section.overview'), exact: true }).click();

          await test.step('Overview shows computed norm and above-norm reading initially', async () => {
            await overviewPage.goto();
            await expect(overviewPage.outbounds).toContainText(
              translate(OVERVIEW_NS, 'outbounds.usually', { value: COMPUTED_NORM })
            );
            await expect(overviewPage.attention).toBeVisible();
          });

          await test.step('saving a custom norm on Proxies clears the warning on Overview', async () => {
            await goProxies();
            const edit = proxiesPage.editNorm(SERVER);
            const input = proxiesPage.normField(SERVER);
            await edit.scrollIntoViewIfNeeded();
            await edit.click();
            await input.fill(String(CUSTOM_NORM));
            const putDone = page.waitForResponse(
              (res) => res.request().method() === 'PUT' && res.url().includes('/api/outbounds/')
            );
            await input.press('Enter');
            expect((await putDone).status()).toBe(HTTP_OK);

            await goOverview();
            await expect(overviewPage.outbounds).toContainText(
              translate(OVERVIEW_NS, 'outbounds.usually', { value: CUSTOM_NORM })
            );
            await expect(overviewPage.attention).toBeHidden();
            await expect(overviewPage.verdict('verdict.ok')).toBeVisible();
          });

          await test.step('restoring automatic mode on Proxies returns the computed norm on Overview', async () => {
            await goProxies();
            const reset = proxiesPage.resetNorm(SERVER);
            await reset.scrollIntoViewIfNeeded();
            const putDone = page.waitForResponse(
              (res) => res.request().method() === 'PUT' && res.url().includes('/api/outbounds/')
            );
            await reset.click();
            expect((await putDone).status()).toBe(HTTP_OK);

            await goOverview();
            await expect(overviewPage.outbounds).toContainText(
              translate(OVERVIEW_NS, 'outbounds.usually', { value: COMPUTED_NORM })
            );
            await expect(overviewPage.attention).toBeVisible();
          });
        }
      );
    });
  }
}
