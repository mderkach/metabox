import type { Page } from '@playwright/test';

import type { DataplaneWire } from '../../src/shared/api/daemon.generated.ts';

const MOCK_MODULE = '/mocks/browser.ts';

interface SettingsFixture {
  model?: Partial<DataplaneWire['model']>;
  observationUnavailable?: boolean;
  inventoryUnavailable?: boolean;
  applyFailure?: boolean;
  transactionFailure?: 'rollback' | 'contact';
}

/** Installs per-browser state before the mock worker starts, without changing the production API. */
export async function mockSettingsInterception(page: Page, fixture: SettingsFixture = {}) {
  await page.route(
    (url) => url.pathname === MOCK_MODULE,
    async (route) => {
      const response = await route.fetch();
      await route.fulfill({
        response,
        body: `${await response.text()}
          import { DATAPLANE_FIXTURE } from '/src/entities/Dataplane/__tests__/Dataplane.fixture.ts';
          import { createDataplaneMock } from '/src/entities/Dataplane/__tests__/Dataplane.handlers.ts';
          import { createStatefulDaemonHandlers } from '/src/entities/Daemon/__tests__/Daemon.handlers.ts';
          import { DAEMON_STATUS_FIXTURE } from '/src/entities/Daemon/__tests__/Daemon.fixture.ts';
          const fixture = ${JSON.stringify(fixture)};
          const dataplane = createDataplaneMock({
            ...DATAPLANE_FIXTURE,
            ...(fixture.observationUnavailable ? { applied: false, applied_reason: 'nft_unavailable' } : {}),
            model: { ...DATAPLANE_FIXTURE.model, ...fixture.model },
          });
          worker.use(...createStatefulDaemonHandlers(dataplane.status), ...dataplane.handlers);
          if (fixture.inventoryUnavailable) worker.use(http.get('/api/dataplane/networks', () =>
            HttpResponse.json({ code: 'network_inventory_failed', message: 'Network inventory unavailable' }, { status: 500 })));
          if (fixture.applyFailure) worker.use(http.put('/api/dataplane', () =>
            HttpResponse.json({ code: 'dataplane_modified', message: 'Settings changed outside metabox' }, { status: 412 })));
          if (fixture.transactionFailure === 'rollback') worker.use(http.get('/api/dataplane/apply/:id', ({ params }) =>
            HttpResponse.json({ id: String(params.id), phase: 'failed', window: 0,
              reason_code: 'rollback_failed', reason: 'Mock service did not start after rollback' })));
          if (fixture.transactionFailure === 'contact') {
            const unavailable = () => new HttpResponse('Mock gateway unavailable', { status: 503 });
            worker.use(http.get('/api/dataplane/apply/:id', unavailable));
            worker.use(http.get('/api/status', () => {
              const status = dataplane.status();
              return status.dataplane_transaction ? unavailable() : HttpResponse.json(DAEMON_STATUS_FIXTURE);
            }));
          }
        `,
      });
    }
  );
}
