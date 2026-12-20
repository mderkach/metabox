import { worker } from '@test/browserWorker';
import { renderWithRouter } from '@test/renderWithRouter';
import { screen, waitFor, within } from '@testing-library/react';
import { http, HttpResponse } from 'msw';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { page, userEvent } from 'vitest/browser';

import { CONFIG_ENDPOINT } from '@entities/Config';
import { ConnectionStore } from '@entities/Connection';
import { DAEMON_ENDPOINT, RuntimeStore, SCHEMA_VERSION } from '@entities/Daemon';
import {
  CLASH_CONFIGS_FIXTURE,
  DAEMON_STATUS_FIXTURE,
  OUTBOUND_SYSTEM_FIXTURE,
  SERVICE_RUNNING_FIXTURE,
  TRAFFIC_HISTORY_FIXTURE,
} from '@entities/Daemon/__tests__/Daemon.fixture';
import { createDataplaneMock } from '@entities/Dataplane/__tests__/Dataplane.handlers';
import { createDeviceHandlers } from '@entities/Device/__tests__/Device.handlers';
import { PROXY_ENDPOINT } from '@entities/Proxy';
import { CLASH_PROXIES_FIXTURE } from '@entities/Proxy/__tests__/Proxy.fixture';
import { DaemonModeBanner, DaemonModeStore } from '@features/Daemon/DaemonMode';

import { OVERVIEW_ROUTED_CONFIG } from './Overview.fixture';
import { OverviewScreen } from './OverviewScreen';

const CONFIG_WITH_DIRECT_MODE = OVERVIEW_ROUTED_CONFIG.replace(
  '"rules": [',
  '"rules": [\n      { "clash_mode": "Direct", "outbound": "direct" },'
);

function rectSnapshot(element: HTMLElement) {
  const box = element.getBoundingClientRect();

  return {
    x: Math.round(box.x),
    y: Math.round(box.y),
    width: Math.round(box.width),
    height: Math.round(box.height),
  };
}

function queryPanelNotice(): HTMLElement | null {
  // oxlint-disable-next-line testing-library/no-node-access -- notice animation target carries data-slot without a distinct ARIA role.
  return document.querySelector<HTMLElement>('[data-slot="panel-notice"]');
}

async function exerciseReadingsDisclosure(
  readingsRegion: HTMLElement,
  phone: boolean
): Promise<{ expanded: boolean; collapsed: boolean; detailsVisible: boolean; restoredFocus: HTMLElement }> {
  const readings = within(readingsRegion);

  if (phone) {
    const toggle = readings.getByRole('button', { name: 'Роутер и metabox' });
    toggle.focus();
    await userEvent.keyboard('{Enter}');
    const expanded = toggle.getAttribute('aria-expanded') === 'true';
    const detailsVisible = readings.getByText('Демон metaboxd').checkVisibility();
    await userEvent.keyboard('{Enter}');
    const collapsed = toggle.getAttribute('aria-expanded') === 'false';
    return { expanded, collapsed, detailsVisible, restoredFocus: toggle };
  }

  const historySummary = readings.getByText('История показаний и подробности');
  historySummary.focus();
  await userEvent.keyboard('{Enter}');
  const detailsVisible = readings.getByText('Схема форм').checkVisibility();
  await userEvent.keyboard('{Enter}');
  return { expanded: true, collapsed: true, detailsVisible, restoredFocus: historySummary };
}

describe('overview contextual motion, popover geometry and disclosures', () => {
  beforeEach(() => {
    ConnectionStore.getState().reset();
    RuntimeStore.getState().reset();
    DaemonModeStore.getState().clearSwitched();
  });

  afterEach(() => {
    document.documentElement.classList.remove('dark');
  });

  it.each([
    { width: 1440, height: 900, theme: 'light', phone: false },
    { width: 1440, height: 900, theme: 'dark', phone: false },
    { width: 375, height: 812, theme: 'light', phone: true },
    { width: 375, height: 812, theme: 'dark', phone: true },
  ] as const)(
    'keeps anchored help popover geometry stable, animates mode notice and toggles disclosures at $width px ($theme)',
    async ({ width, height, theme, phone }) => {
      await page.viewport(width, height);
      document.documentElement.classList.toggle('dark', theme === 'dark');

      let mode = CLASH_CONFIGS_FIXTURE.mode;
      worker.use(
        http.get(CONFIG_ENDPOINT.versions(), () => HttpResponse.json({ versions: [] })),
        http.get(DAEMON_ENDPOINT.status(), () =>
          HttpResponse.json({
            ...DAEMON_STATUS_FIXTURE,
            core: { ...DAEMON_STATUS_FIXTURE.core, version: SCHEMA_VERSION },
          })
        ),
        http.get(DAEMON_ENDPOINT.clashConfigs(), () => HttpResponse.json({ ...CLASH_CONFIGS_FIXTURE, mode })),
        http.patch(DAEMON_ENDPOINT.clashConfigs(), async ({ request }) => {
          const body: unknown = await request.json();
          if (typeof body === 'object' && body !== null && 'mode' in body && typeof body.mode === 'string') {
            mode = body.mode;
          }
          return new HttpResponse(null, { status: 204 });
        }),
        http.get(DAEMON_ENDPOINT.service(), () => HttpResponse.json(SERVICE_RUNNING_FIXTURE)),
        http.get(PROXY_ENDPOINT.outbounds(), () => HttpResponse.json({})),
        http.get(PROXY_ENDPOINT.latency(), () => HttpResponse.json({ servers: [] })),
        http.get(PROXY_ENDPOINT.proxies(), () => HttpResponse.json(CLASH_PROXIES_FIXTURE)),
        http.get(DAEMON_ENDPOINT.history(), () => HttpResponse.json(TRAFFIC_HISTORY_FIXTURE)),
        http.get(CONFIG_ENDPOINT.config(), () => HttpResponse.text(CONFIG_WITH_DIRECT_MODE)),
        ...createDataplaneMock().handlers,
        ...createDeviceHandlers()
      );

      RuntimeStore.getState().pushTraffic({ up: 8500, down: 43_400 });
      RuntimeStore.getState().pushSystem({ ...OUTBOUND_SYSTEM_FIXTURE, thermal: [] });

      renderWithRouter(() => (
        <>
          <DaemonModeBanner />
          <OverviewScreen />
        </>
      ));

      const outbounds = await screen.findByRole('table', { name: 'Выходы и правила' });
      await screen.findByRole('region', { name: /Требует внимания/ });
      await screen.findByRole('region', { name: 'Роутер и metabox' });
      const trafficShares = screen.getByLabelText('Доли трафика');
      const helpTrigger = screen.getByRole('button', { name: 'Что такое интернет-подключение?' });
      await document.fonts.ready;

      helpTrigger.scrollIntoView({ block: 'nearest' });
      const sharesBefore = rectSnapshot(trafficShares);
      const outboundsBefore = rectSnapshot(outbounds);

      helpTrigger.focus();
      await userEvent.keyboard('{Enter}');
      const popover = await screen.findByRole('dialog', { name: 'Что такое интернет-подключение?' });
      const popoverBox = popover.getBoundingClientRect();
      expect(popoverBox.left).toBeGreaterThanOrEqual(0);
      expect(popoverBox.right).toBeLessThanOrEqual(width);
      expect(rectSnapshot(trafficShares)).toEqual(sharesBefore);
      expect(rectSnapshot(outbounds)).toEqual(outboundsBefore);

      await userEvent.keyboard('{Escape}');
      await waitFor(() => {
        expect(screen.queryByRole('dialog', { name: 'Что такое интернет-подключение?' })).not.toBeInTheDocument();
      });
      expect(helpTrigger).toHaveFocus();

      const routingMode = screen.getByRole('combobox', { name: /Режим маршрутизации/ });
      await userEvent.click(routingMode);
      await userEvent.click(await screen.findByRole('option', { name: 'весь трафик напрямую' }));
      const restoreRules = await screen.findByRole('button', { name: 'Вернуть «по правилам»' });
      const notice = queryPanelNotice();
      expect(notice === null ? '' : getComputedStyle(notice).animationName).toBe('fade-in');

      await userEvent.click(restoreRules);
      await waitFor(() => {
        expect(screen.queryByRole('button', { name: 'Вернуть «по правилам»' })).not.toBeInTheDocument();
      });
      expect(screen.getByRole('combobox', { name: /Режим маршрутизации/ })).toHaveFocus();

      const disclosure = await exerciseReadingsDisclosure(
        screen.getByRole('region', { name: 'Роутер и metabox' }),
        phone
      );
      expect(disclosure.expanded).toBe(true);
      expect(disclosure.detailsVisible).toBe(true);
      expect(disclosure.collapsed).toBe(true);
      expect(disclosure.restoredFocus).toHaveFocus();

      expect(document.documentElement.scrollWidth).toBeLessThanOrEqual(width);
    }
  );
});
