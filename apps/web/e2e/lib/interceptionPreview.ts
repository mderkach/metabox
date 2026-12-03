import type { Page, Request } from '@playwright/test';

import type { InterceptionImpactWire } from '../../src/shared/api/daemon.generated.ts';

const MOCK_MODULE = '/mocks/browser.ts';
export const DATAPLANE_PATH = '/api/dataplane';
export const DATAPLANE_PREVIEW_PATH = '/api/dataplane/preview';
export const INTERCEPTION_VIEWPORTS = [
  { width: 1440, height: 900 },
  { width: 375, height: 812 },
] as const;
export const INTERCEPTION_THEMES = ['dark', 'light'] as const;
export const TV_ADDRESS = '192.168.1.180';
export const OTHER_ADDRESS = '192.168.1.120';
export const TV_SUBNET = '192.168.1.0/24';
export const SUBNET_FIXTURE = '/devices?subnetFixture=1';

interface PreviewFailure {
  status: number;
  code: string;
}

export async function mockInterceptionPreview(
  page: Page,
  respond: () => InterceptionImpactWire | PreviewFailure | Promise<InterceptionImpactWire | PreviewFailure>
) {
  await page.exposeFunction('interceptionPreviewFixture', respond);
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
          const sourceIps = new URLSearchParams(location.search).has('subnetFixture')
            ? ['${TV_SUBNET}'] : ['${TV_ADDRESS}', '${OTHER_ADDRESS}'];
          const dataplane = createDataplaneMock({
            ...DATAPLANE_FIXTURE, model: { ...DATAPLANE_FIXTURE.model, source_ip: sourceIps, source_mac: [] }
          });
          worker.use(...createStatefulDaemonHandlers(dataplane.status), ...dataplane.handlers);
          worker.use(http.post('${DATAPLANE_PREVIEW_PATH}', async () => {
            const assessment = await window.interceptionPreviewFixture();
            return typeof assessment.status === 'number'
              ? HttpResponse.json({ code: assessment.code, message: assessment.code }, { status: assessment.status })
              : HttpResponse.json({ interception_impact: assessment });
          }));
        `,
      });
    }
  );
}

export function watchInterceptionRequests(page: Page) {
  const previews: Request[] = [];
  const writes: Request[] = [];
  page.on('request', (request) => {
    const path = new URL(request.url()).pathname;
    if (path === DATAPLANE_PREVIEW_PATH && request.method() === 'POST') previews.push(request);
    if (path === DATAPLANE_PATH && request.method() === 'PUT') writes.push(request);
  });

  return { previews, writes };
}

export function reviewedCandidate(request: Request | undefined): { base: string | undefined; body: unknown } {
  const body: unknown = request?.postDataJSON();
  return { base: request?.headers()['if-match'], body };
}
