import { worker } from '@test/browserWorker';
import { renderWithRouter } from '@test/renderWithRouter';
import { screen, waitFor, within } from '@testing-library/react';
import { http, HttpResponse } from 'msw';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { page, userEvent } from 'vitest/browser';

import { CONFIG_ENDPOINT, ConfigDocumentStore } from '@entities/Config';
import { DAEMON_ENDPOINT } from '@entities/Daemon';
import { DAEMON_STATUS_FIXTURE } from '@entities/Daemon/__tests__/Daemon.fixture';
import { DATAPLANE_FIXTURE } from '@entities/Dataplane/__tests__/Dataplane.fixture';
import { createDataplaneMock } from '@entities/Dataplane/__tests__/Dataplane.handlers';

import { DataplaneSettings } from '../ui/DataplaneSettings';

const SETTINGS_CORE = JSON.stringify({
  inbounds: [
    { type: 'redirect', tag: 'traffic-tcp', listen: '0.0.0.0', listen_port: 5331 },
    { type: 'tproxy', tag: 'traffic-udp', listen: '0.0.0.0', listen_port: 5332, network: 'udp' },
    { type: 'direct', tag: 'dns-local', listen: '127.0.0.1', listen_port: 5333, network: 'udp' },
  ],
  route: { default_mark: 100, rules: [{ inbound: ['dns-local'], action: 'hijack-dns' }] },
});

const PRESERVED = {
  ...DATAPLANE_FIXTURE.model,
  source_ip_exclude: ['192.168.1.42'],
  source_mac_exclude: ['AA:BB:CC:00:01:99'],
  wan_direct_cidr: ['198.51.100.0/24'],
  ipv6: true,
  lan_interface: ['br-lan', 'br-retired'],
};

describe('DataplaneSettings narrow viewport and 200% text scaling', () => {
  beforeEach(() => {
    ConfigDocumentStore.getState().reset();
  });

  afterEach(() => {
    document.documentElement.style.fontSize = '';
  });

  it('keeps Settings actions and the review inside a 320 px viewport with doubled text', async () => {
    await page.viewport(320, 812);
    document.documentElement.style.fontSize = '200%';

    const dataplane = createDataplaneMock({ ...DATAPLANE_FIXTURE, model: PRESERVED });
    worker.use(
      ...dataplane.handlers,
      http.get(DAEMON_ENDPOINT.status(), () => HttpResponse.json({ ...DAEMON_STATUS_FIXTURE, ...dataplane.status() })),
      http.get(CONFIG_ENDPOINT.config(), () => HttpResponse.text(SETTINGS_CORE, { headers: { ETag: 'saved-core' } }))
    );

    renderWithRouter(() => (
      <DataplaneSettings
        devicesTo='/devices'
        simpleTo='/config/simple'
        inboundsTo={{ to: '/config/$section', params: { section: 'inbounds' } }}
        routeTo={{ to: '/config/$section', params: { section: 'route' } }}
        onApplied={() => undefined}
      />
    ));

    const region = await screen.findByRole('region', { name: 'Перехват трафика' });
    const edit = await within(region).findByRole('button', { name: 'Изменить настройки' });
    await waitFor(() => {
      expect(edit).toBeEnabled();
    });
    expect(region.scrollWidth).toBeLessThanOrEqual(region.clientWidth);

    await userEvent.click(edit);
    await userEvent.click(within(region).getByRole('checkbox', { name: 'guest · br-guest.20' }));
    await userEvent.click(within(region).getByRole('switch', { name: 'Перенаправлять DNS на роутер' }));
    expect(region.scrollWidth).toBeLessThanOrEqual(region.clientWidth);

    await userEvent.click(within(region).getByRole('button', { name: 'Проверить изменения' }));
    const preview = await screen.findByRole('dialog', { name: 'Проверка настроек перехвата' });
    const heading = within(preview).getByRole('heading', { name: 'Проверка настроек перехвата' });
    await waitFor(() => {
      expect(within(preview).getByRole('button', { name: 'Применить временно' })).toBeEnabled();
    });
    expect(heading).toHaveFocus();
    const headingBox = heading.getBoundingClientRect();
    expect(headingBox.top).toBeGreaterThanOrEqual(0);
    expect(headingBox.bottom).toBeLessThanOrEqual(812);
    expect(preview.scrollWidth).toBeLessThanOrEqual(preview.clientWidth);
  });
});
