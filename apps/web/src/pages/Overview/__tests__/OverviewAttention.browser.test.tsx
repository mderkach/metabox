import { worker } from '@test/browserWorker';
import { renderWithRouter } from '@test/renderWithRouter';
import { screen, waitFor, within } from '@testing-library/react';
import i18next from 'i18next';
import { http, HttpResponse } from 'msw';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { page, userEvent } from 'vitest/browser';

import { CONFIG_ENDPOINT } from '@entities/Config';
import { STAND_CONFIG_ETAG } from '@entities/Config/__tests__/Config.handlers';
import { ConnectionStore } from '@entities/Connection';
import { DAEMON_ENDPOINT, RuntimeStore } from '@entities/Daemon';
import { DAEMON_STATUS_FIXTURE, RECOVERY_FIXTURE, SYSTEM_FIXTURE } from '@entities/Daemon/__tests__/Daemon.fixture';
import { createStatefulDaemonHandlers } from '@entities/Daemon/__tests__/Daemon.handlers';
import { createDataplaneMock } from '@entities/Dataplane/__tests__/Dataplane.handlers';
import { createDeviceHandlers } from '@entities/Device/__tests__/Device.handlers';
import { PROXY_ENDPOINT } from '@entities/Proxy';
import { CLASH_DELAY_FIXTURE, type CLASH_PROXIES_FIXTURE } from '@entities/Proxy/__tests__/Proxy.fixture';
import { createStatefulProxyHandlers } from '@entities/Proxy/__tests__/Proxy.handlers';

import { OverviewScreen } from './OverviewScreen';

const DEAD = ['edge-a', 'edge-b', 'edge-c', 'edge-d', 'edge-e', 'edge-f'];
const SLOW = 'lowland';
const PEERS = ['upland', 'ridge'];
const NEW_SERVER = 'inlet';
const SLOW_DELAY = 410;
const PEER_DELAY = 380;
const NORM = 200;
const TOLERANCE = 100;
const PEER_NORM = 400;
const PROVIDER = 'provider-one';
const REASON = 'restore cached outbound provider: no servers found';

function reading(tag: string, level: string, delay?: number, norm = NORM) {
  const point = { at: CLASH_DELAY_FIXTURE.time, delay_ms: delay };

  return {
    tag,
    level,
    current: level === 'no_measurement' ? undefined : point,
    usual_ms: norm,
    computed_usual_ms: norm,
    recent: level === 'no_measurement' ? [] : [point],
    hourly: [],
    origin: 'computed',
  };
}

function serveGroupAttention(checkedDelays: string[], switchedBodies: unknown[]) {
  const groups = [
    { tag: 'harbor', type: 'selector', outbounds: [...DEAD, 'direct'] },
    { tag: 'coast', type: 'selector', outbounds: ['cape', 'shoal'] },
    { tag: 'hills', type: 'urltest', outbounds: [SLOW, ...PEERS], tolerance: TOLERANCE },
    { tag: 'bay', type: 'selector', outbounds: [NEW_SERVER] },
  ];
  const rule = (outbound: string, domain: string) => ({ domain, outbound, action: 'route' });
  const servers = [...DEAD, 'cape', 'shoal', SLOW, ...PEERS, NEW_SERVER];
  const config = {
    outbounds: [...groups, ...servers.map((tag) => ({ tag, type: 'vless' })), { type: 'direct', tag: 'direct' }],
    route: {
      final: 'direct',
      rules: [
        ...Array.from({ length: 8 }, (_, i) => rule('harbor', `site-${String(i + 1)}.example`)),
        rule('coast', 'news.example'),
        rule('hills', 'media.example'),
        rule('bay', 'games.example'),
      ],
    },
  };
  const proxies: typeof CLASH_PROXIES_FIXTURE.proxies = {};
  for (const name of [...servers, 'direct']) {
    proxies[name] = { name, type: name === 'direct' ? 'Direct' : 'VLESS', udp: true, history: [] };
  }
  for (const group of groups) {
    proxies[group.tag] = {
      name: group.tag,
      type: group.type === 'selector' ? 'Selector' : 'URLTest',
      all: group.outbounds,
      now: group.outbounds[0],
      udp: true,
      history: [],
    };
  }
  const measured = new Map(
    [
      ...DEAD.map((tag) => reading(tag, 'no_answer')),
      reading('cape', 'within_norm', CLASH_DELAY_FIXTURE.delay),
      reading('shoal', 'no_answer'),
      reading(SLOW, 'above_norm', SLOW_DELAY),
      ...PEERS.map((tag) => reading(tag, 'within_norm', PEER_DELAY, PEER_NORM)),
      reading(NEW_SERVER, 'no_measurement'),
    ].map((entry) => [entry.tag, entry])
  );

  worker.use(
    http.get(CONFIG_ENDPOINT.config(), () =>
      HttpResponse.text(JSON.stringify(config), { headers: { ETag: STAND_CONFIG_ETAG } })
    ),
    http.get(PROXY_ENDPOINT.latency(), () => HttpResponse.json({ servers: [...measured.values()] })),
    http.get('/api/clash/proxies/:tag/delay', ({ params }) => {
      const tag = String(params.tag);
      checkedDelays.push(`/api/clash/proxies/${tag}/delay`);
      measured.set(tag, reading(tag, 'within_norm', CLASH_DELAY_FIXTURE.delay));
      return HttpResponse.json(CLASH_DELAY_FIXTURE);
    }),
    http.put('/api/clash/proxies/harbor', async ({ request }) => {
      const body: unknown = await request.json();
      switchedBodies.push(body);
      if (typeof body === 'object' && body !== null && 'name' in body && typeof body.name === 'string') {
        proxies.harbor = { ...proxies.harbor, now: body.name };
      }
      return new HttpResponse(null, { status: 204 });
    }),
    ...createStatefulProxyHandlers({ proxies }),
    ...createStatefulDaemonHandlers(undefined, RECOVERY_FIXTURE),
    ...createDataplaneMock().handlers,
    ...createDeviceHandlers()
  );
}

function findAttentionRow(regionElement: HTMLElement, pattern: RegExp): HTMLElement {
  const row = within(regionElement)
    .getAllByRole('listitem')
    .find((item) => within(item).queryByRole('heading', { name: pattern }) !== null);
  if (row === undefined) throw new Error(`Missing attention row matching ${String(pattern)}`);

  return row;
}

function checkStackedPhoneRows(rows: readonly HTMLElement[]): boolean {
  return rows.every((row) => {
    const heading = within(row).getByRole('heading').getBoundingClientRect();
    const [actionElement] = within(row).getAllByRole('button');
    const action = actionElement.getBoundingClientRect();

    return (
      Math.round(action.x) === Math.round(heading.x) &&
      Math.round(action.width) === Math.round(heading.width) &&
      Math.round(action.y) >= Math.round(heading.y + heading.height)
    );
  });
}

describe('overview attention actions, geometry and recovery retry', () => {
  beforeEach(() => {
    ConnectionStore.getState().reset();
    RuntimeStore.getState().reset();
    RuntimeStore.getState().pushTraffic({ up: 8500, down: 43_400 });
    RuntimeStore.getState().pushSystem({ ...SYSTEM_FIXTURE, thermal: [] });
  });

  afterEach(async () => {
    document.documentElement.classList.remove('dark');
    await i18next.changeLanguage('ru');
  });

  it.each([
    { width: 1440, theme: 'light', language: 'en', phone: false, attentionName: /Needs attention/ },
    { width: 375, theme: 'dark', language: 'ru', phone: true, attentionName: /Требует внимания/ },
  ] as const)(
    'resolves the selected group and checks only requested servers at $width px ($theme, $language)',
    async ({ width, theme, language, phone, attentionName }) => {
      await page.viewport(width, 900);
      document.documentElement.classList.toggle('dark', theme === 'dark');
      await i18next.changeLanguage(language);

      const checked: string[] = [];
      const switched: unknown[] = [];
      serveGroupAttention(checked, switched);

      const { unmount } = renderWithRouter(() => (
        <div className='flex h-dvh flex-col overflow-hidden'>
          <OverviewScreen />
        </div>
      ));

      const regionElement = await screen.findByRole('region', { name: attentionName });
      const region = within(regionElement);
      await waitFor(() => {
        expect(within(region.getByRole('heading', { level: 2 })).getByText('5')).toBeVisible();
      });

      const failed = findAttentionRow(regionElement, /edge-a/);
      const partial = findAttentionRow(regionElement, /shoal/);
      const slow = findAttentionRow(regionElement, /lowland/);
      const unmeasured = findAttentionRow(regionElement, /inlet/);
      const recovery = findAttentionRow(regionElement, new RegExp(PROVIDER));

      expect(within(failed).getByRole('heading', { name: /edge-a.*edge-b.*edge-c.*edge-d.*2/ })).toBeVisible();
      expect(within(failed).queryByText(/edge-[ef]/)).not.toBeInTheDocument();
      expect(within(failed).getByText(/site-1\.example/)).toBeVisible();
      expect(within(failed).getByText(/site-2\.example/)).toBeVisible();
      expect(within(partial).getByText(/1\D+2/)).toBeVisible();
      expect(within(partial).getByText(/news\.example/)).toBeVisible();
      expect(within(slow).getByText(/100/)).toBeVisible();
      expect(within(recovery).getByText(new RegExp(REASON))).toBeVisible();
      expect(!phone || checkStackedPhoneRows([failed, partial, slow, unmeasured, recovery])).toBe(true);

      const details = within(partial).getByRole('button');
      details.focus();
      await userEvent.keyboard('{Enter}');
      const dialog = await screen.findByRole('dialog');
      expect(within(dialog).getByText(/shoal/)).toBeVisible();
      await userEvent.keyboard('{Escape}');
      await waitFor(() => {
        expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
      });
      expect(details).toHaveFocus();
      expect(checked).toEqual([]);

      const selectDirect = within(failed).getByRole('button', { name: /direct/ });
      selectDirect.focus();
      await userEvent.keyboard('{Enter}');
      await waitFor(() => {
        expect(switched).toEqual([{ name: 'direct' }]);
        expect(within(regionElement).queryByRole('button', { name: /direct/ })).not.toBeInTheDocument();
      });

      const slowAction = within(slow).getByRole('button');
      slowAction.focus();
      await userEvent.keyboard('{Enter}');
      await waitFor(() => {
        expect([...checked].sort()).toEqual(['/api/clash/proxies/ridge/delay', '/api/clash/proxies/upland/delay']);
      });

      const probe = within(findAttentionRow(regionElement, /inlet/)).getByRole('button');
      await waitFor(() => {
        expect(probe).toBeEnabled();
      });
      probe.focus();
      await userEvent.keyboard('{Enter}');
      await waitFor(() => {
        expect(checked).toContain('/api/clash/proxies/inlet/delay');
        expect(within(regionElement).queryByRole('heading', { name: /inlet/ })).not.toBeInTheDocument();
      });

      unmount();
    }
  );

  it('keeps the sole recovery notice on DELETE failure and returns focus after retry', async () => {
    await page.viewport(375, 667);
    await i18next.changeLanguage('en');

    let attempts = 0;
    let present = true;
    worker.use(
      http.get(CONFIG_ENDPOINT.config(), () =>
        HttpResponse.text(JSON.stringify({ outbounds: [{ type: 'direct', tag: 'direct' }] }))
      ),
      http.get(PROXY_ENDPOINT.proxies(), () => HttpResponse.json({ proxies: {} })),
      http.get(PROXY_ENDPOINT.outbounds(), () => HttpResponse.json({})),
      http.get(PROXY_ENDPOINT.latency(), () => HttpResponse.json({ available: false, servers: [] })),
      http.get(DAEMON_ENDPOINT.status(), () =>
        HttpResponse.json({
          ...DAEMON_STATUS_FIXTURE,
          ...(present ? { recovery: RECOVERY_FIXTURE } : {}),
        })
      ),
      http.delete('/api/status/recovery', () => {
        attempts += 1;
        if (attempts === 1) {
          return HttpResponse.json({ code: 'temporary', message: 'Try again' }, { status: 503 });
        }
        present = false;
        return new HttpResponse(null, { status: 204 });
      }),
      ...createStatefulDaemonHandlers(undefined, RECOVERY_FIXTURE),
      ...createDataplaneMock().handlers,
      ...createDeviceHandlers()
    );

    const { unmount } = renderWithRouter(() => (
      <div className='flex h-dvh flex-col overflow-hidden'>
        <OverviewScreen />
      </div>
    ));

    const attentionElement = await screen.findByRole('region', { name: /Needs attention/ });
    expect(within(attentionElement).getAllByRole('listitem')).toHaveLength(1);
    const row = findAttentionRow(attentionElement, new RegExp(PROVIDER));
    expect(within(row).getByText(new RegExp(REASON))).toBeVisible();

    const dismiss = within(row).getByRole('button');
    const heading = screen.getByRole('heading', { level: 1 });
    dismiss.focus();
    dismiss.scrollIntoView({ block: 'start' });
    expect(heading.getBoundingClientRect().bottom).toBeGreaterThan(0);

    await userEvent.keyboard('{Enter}');
    expect(await within(row).findByRole('alert')).toBeVisible();
    expect(dismiss).toHaveFocus();

    await userEvent.keyboard('{Enter}');
    await waitFor(() => {
      expect(screen.queryByRole('region', { name: /Needs attention/ })).not.toBeInTheDocument();
    });
    expect(heading).toHaveFocus();
    expect(heading.getBoundingClientRect().bottom).toBeGreaterThan(0);

    unmount();
  });
});
