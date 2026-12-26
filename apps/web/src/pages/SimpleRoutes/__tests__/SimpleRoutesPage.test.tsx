import { linkOptions } from '@tanstack/react-router';
import { renderWithRouter } from '@test/renderWithRouter';
import { RULE_SET_LINKS } from '@test/ruleSetLinks';
import { server } from '@test/server';
import { screen, within } from '@testing-library/react';
import { http, HttpResponse } from 'msw';
import { beforeEach, describe, expect, it, vi } from 'vitest';

import { CONFIG_ENDPOINT, ConfigDocumentStore } from '@entities/Config';
import { DAEMON_ENDPOINT } from '@entities/Daemon';
import { DAEMON_STATUS_FIXTURE } from '@entities/Daemon/__tests__/Daemon.fixture';
import { DATAPLANE_ENDPOINT } from '@entities/Dataplane';
import { DATAPLANE_FIXTURE } from '@entities/Dataplane/__tests__/Dataplane.fixture';
import { createDeviceHandlers } from '@entities/Device/__tests__/Device.handlers';
import { ruleSetHandlers } from '@entities/RuleSet/__tests__/RuleSet.handlers';
import { ConfigNodeAddDialogProvider } from '@features/Config/ConfigNodeAdd';

import type { SimpleRoutesLinks } from '../model/SimpleRoutes.links';
import { SimpleRoutesPage } from '../ui/SimpleRoutesPage';

const LINKS: SimpleRoutesLinks = {
  self: '/config/simple',
  help: '/how-it-works',
  proxies: '/proxies',
  providers: linkOptions({ to: '/config/$section', params: { section: 'providers' } }),
  raw: () => linkOptions({ to: '/config/raw' }),
  rule: (rule) => linkOptions({ to: '/config', search: { rule } }),
  diagnostics: (search) => linkOptions({ to: '/diagnostics', search }),
};

function renderSimplePage(config: Record<string, unknown>) {
  const text = JSON.stringify(config, null, 2);
  server.use(
    http.get(CONFIG_ENDPOINT.config(), () => HttpResponse.text(text, { headers: { ETag: '"test-etag"' } })),
    http.get(CONFIG_ENDPOINT.ruleSetFiles(), () => HttpResponse.json({ files: {}, etag: '"lists"' })),
    http.get(DAEMON_ENDPOINT.status(), () => HttpResponse.json(DAEMON_STATUS_FIXTURE)),
    http.get(DATAPLANE_ENDPOINT.dataplane(), () => HttpResponse.json(DATAPLANE_FIXTURE))
  );

  function Screen() {
    return (
      <ConfigNodeAddDialogProvider>
        <SimpleRoutesPage
          links={LINKS}
          referenceLink={RULE_SET_LINKS.reference}
          onOutboundChange={vi.fn<(outbound?: string) => void>()}
        />
      </ConfigNodeAddDialogProvider>
    );
  }

  renderWithRouter(Screen, { path: '/config/simple', initialEntry: '/config/simple' });
}

describe('SimpleRoutesPage', () => {
  beforeEach(() => {
    ConfigDocumentStore.getState().reset();
    server.use(...createDeviceHandlers(), ...ruleSetHandlers);
  });

  it('orders configured sections task-first with Rules before Outbounds, DNS, and Interception', async () => {
    renderSimplePage({
      outbounds: [{ type: 'direct', tag: 'direct' }],
      route: {
        final: 'direct',
        rules: [{ domain: ['example.com'], outbound: 'direct' }],
      },
      dns: {
        final: 'local',
        servers: [{ type: 'local', tag: 'local' }],
      },
    });

    const headings = await screen.findAllByRole('heading', { level: 2 });
    expect(headings.map((heading) => heading.textContent)).toEqual(['Правила', 'Выходы', 'DNS', 'Перехват']);

    const addButtons = screen.getAllByRole('button', { name: 'Сервер или подписка' });
    expect(addButtons).toHaveLength(1);
    const outbounds = screen.getByRole('region', { name: 'Выходы' });
    expect(within(outbounds).getByRole('button', { name: 'Сервер или подписка' })).toBeInTheDocument();
  });

  it('leads an empty configuration with the starter card before the four sections', async () => {
    renderSimplePage({});

    const headings = await screen.findAllByRole('heading', { level: 2 });
    expect(headings.map((heading) => heading.textContent)).toEqual([
      'Начало настройки',
      'Правила',
      'Выходы',
      'DNS',
      'Перехват',
    ]);
  });
});
