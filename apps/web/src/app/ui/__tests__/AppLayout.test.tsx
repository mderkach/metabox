import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import {
  createMemoryHistory,
  createRootRoute,
  createRoute,
  createRouter,
  RouterProvider,
} from '@tanstack/react-router';
import { finishApplyBarTransition } from '@test/applyBar';
import { server } from '@test/server';
import { act, render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { http, HttpResponse } from 'msw';
import { afterEach, describe, expect, it, vi } from 'vitest';

import { createAuthHandlers } from '@entities/Auth/__tests__/Auth.handlers';
import { CONFIG_ENDPOINT, ConfigDocumentState } from '@entities/Config';
import { DAEMON_ENDPOINT } from '@entities/Daemon';
import {
  CLASH_CONFIGS_FIXTURE,
  DAEMON_STATUS_FIXTURE,
  SERVICE_RUNNING_FIXTURE,
} from '@entities/Daemon/__tests__/Daemon.fixture';
import { DATAPLANE_ENDPOINT } from '@entities/Dataplane';
import { createUpdateHandlers } from '@entities/Update/__tests__/Update.handlers';
import { NARROW_SCREEN } from '@shared/lib/media';

import { AppLayout } from '../AppLayout';

function ScreenStub() {
  return <p>Экран содержимого</p>;
}

/**
 * Its own router per test, as in `test/renderWithRouter.tsx`, but with `AppLayout` at
 * the root: the shell needs a child route so there is something to show in `Outlet`.
 */
function renderAppLayout() {
  const queryClient = new QueryClient({ defaultOptions: { queries: { retry: false, gcTime: 0 } } });
  const rootRoute = createRootRoute({ component: AppLayout });
  const screenRoute = createRoute({ getParentRoute: () => rootRoute, path: '/', component: ScreenStub });
  const router = createRouter({
    routeTree: rootRoute.addChildren([screenRoute]),
    history: createMemoryHistory({ initialEntries: ['/'] }),
  });

  return render(
    <QueryClientProvider client={queryClient}>
      <RouterProvider router={router} />
    </QueryClientProvider>
  );
}

function serveDaemon() {
  server.use(
    ...createAuthHandlers(),
    ...createUpdateHandlers(),
    http.get(DAEMON_ENDPOINT.status(), () => HttpResponse.json(DAEMON_STATUS_FIXTURE)),
    http.get(DAEMON_ENDPOINT.service(), () => HttpResponse.json(SERVICE_RUNNING_FIXTURE)),
    http.get(DAEMON_ENDPOINT.clashConfigs(), () => HttpResponse.json(CLASH_CONFIGS_FIXTURE)),
    http.get(CONFIG_ENDPOINT.config(), () => HttpResponse.text('{}')),
    http.get(CONFIG_ENDPOINT.ruleSetFiles(), () => HttpResponse.json({ files: {}, etag: '"lists"' }))
  );
}

/** jsdom has no `matchMedia`: answer only the narrow-width query. */
function mockNarrowScreen() {
  vi.stubGlobal('matchMedia', function matchNarrowQuery(media: string) {
    return {
      matches: media === NARROW_SCREEN,
      media,
      addEventListener: vi.fn<() => void>(),
      removeEventListener: vi.fn<() => void>(),
    };
  });
}

describe('AppLayout', () => {
  afterEach(() => {
    vi.unstubAllGlobals();
    vi.restoreAllMocks();
    ConfigDocumentState.getState().reset();
  });

  it('the "skip to content" link is first in tab order and leads to #content', async () => {
    serveDaemon();
    const user = userEvent.setup();

    renderAppLayout();

    const skip = await screen.findByRole('link', { name: 'К содержимому' });

    expect(skip).toHaveAttribute('href', '#content');

    await user.tab();

    expect(skip).toHaveFocus();
  });

  it('main with id "content" wraps the route content', async () => {
    serveDaemon();

    renderAppLayout();

    const main = await screen.findByRole('main');

    expect(main).toHaveAttribute('id', 'content');
    expect(main).toHaveTextContent('Экран содержимого');
  });

  it('shows the daemon unavailability strip above the screen, and the screen stays in place', async () => {
    serveDaemon();
    server.use(http.get(DAEMON_ENDPOINT.status(), () => new HttpResponse(null, { status: 503 })));

    renderAppLayout();

    expect(await screen.findByText(/metabox не отвечает/)).toBeInTheDocument();
    expect(screen.getByRole('main')).toHaveTextContent('Экран содержимого');
  });

  it('the apply bar floats under the screen and frees space beneath it instead of shifting the screen', async () => {
    const barHeight = 64;

    serveDaemon();
    vi.spyOn(HTMLElement.prototype, 'offsetHeight', 'get').mockReturnValue(barHeight);
    ConfigDocumentState.getState().load('{}', `"${'e'.repeat(64)}"`);
    ConfigDocumentState.getState().replace('{ "log": {} }');

    renderAppLayout();

    const bar = await screen.findByRole('region', { name: 'Применение конфига' });
    const main = screen.getByRole('main');

    expect(main.compareDocumentPosition(bar) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
    expect(main).toHaveStyle({ paddingBottom: `${String(barHeight)}px` });

    act(() => {
      ConfigDocumentState.getState().discard();
    });

    expect(main).toHaveStyle({ paddingBottom: `${String(barHeight)}px` });

    finishApplyBarTransition();

    expect(main).toHaveStyle({ paddingBottom: '0px' });
  });

  it('holds the interception change confirmation on any screen, not only on the devices one', async () => {
    const transaction = { id: 'dp-1', phase: 'awaiting_confirm', window: 60_000_000_000, sha256: 'b'.repeat(64) };

    serveDaemon();
    server.use(
      http.get(DAEMON_ENDPOINT.status(), () =>
        HttpResponse.json({ ...DAEMON_STATUS_FIXTURE, dataplane_transaction: transaction })
      ),
      http.get(DATAPLANE_ENDPOINT.applyState(transaction.id), () => HttpResponse.json(transaction))
    );

    renderAppLayout();

    const user = userEvent.setup();
    const keep = await screen.findByRole('button', { name: 'Связь есть, оставить' });
    const skip = screen.getByRole('link', { name: 'К содержимому' });
    server.use(
      http.post(DATAPLANE_ENDPOINT.applyConfirm(transaction.id), () =>
        HttpResponse.json({ ...transaction, phase: 'confirmed', window: 0 })
      )
    );
    skip.focus();
    await user.click(keep);
    await waitFor(() => {
      expect(keep).not.toBeInTheDocument();
    });
    expect(skip).toHaveFocus();
    expect(screen.getByRole('main')).toHaveTextContent('Экран содержимого');
  });

  it('frees space under the interception bar measured against its container, even while the layer is empty', async () => {
    const transaction = { id: 'dp-1', phase: 'awaiting_confirm', window: 60_000_000_000, sha256: 'b'.repeat(64) };
    const containerHeight = 600;
    const layerTop = 540;

    serveDaemon();
    server.use(
      http.get(DAEMON_ENDPOINT.status(), () =>
        HttpResponse.json({ ...DAEMON_STATUS_FIXTURE, dataplane_transaction: transaction })
      ),
      http.get(DATAPLANE_ENDPOINT.applyState(transaction.id), () => HttpResponse.json(transaction))
    );
    vi.spyOn(HTMLElement.prototype, 'offsetHeight', 'get').mockReturnValue(containerHeight - layerTop);
    vi.spyOn(HTMLElement.prototype, 'offsetTop', 'get').mockReturnValue(layerTop);
    vi.spyOn(HTMLElement.prototype, 'clientHeight', 'get').mockReturnValue(containerHeight);
    vi.spyOn(HTMLElement.prototype, 'offsetParent', 'get').mockReturnValue(null);

    renderAppLayout();

    expect(await screen.findByRole('button', { name: 'Связь есть, оставить' })).toBeInTheDocument();
    expect(screen.getByRole('main')).toHaveStyle({ paddingBottom: `${String(containerHeight - layerTop)}px` });
  });

  it('on a wide screen the sections are in the sidebar, there is no bottom bar', async () => {
    serveDaemon();

    renderAppLayout();

    expect(await screen.findByRole('complementary', { name: 'Панель разделов' })).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Ещё' })).not.toBeInTheDocument();
  });

  it('on a phone there is no sidebar: the sections are in the bottom bar after the content', async () => {
    serveDaemon();
    mockNarrowScreen();

    renderAppLayout();

    const nav = await screen.findByRole('navigation', { name: 'Разделы панели' });

    expect(screen.queryByRole('complementary', { name: 'Панель разделов' })).not.toBeInTheDocument();
    expect(within(nav).getByRole('button', { name: 'Ещё' })).toBeInTheDocument();
    // The bar is in flow after `main`, not over it: the screen under it is not hidden.
    expect(screen.getByRole('main').compareDocumentPosition(nav) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
  });

  it('? opens the list of keyboard shortcuts, Escape closes it', async () => {
    serveDaemon();

    const user = userEvent.setup();

    renderAppLayout();
    await screen.findByText('Экран содержимого');

    await user.keyboard('?');

    const help = await screen.findByRole('dialog', { name: 'Сочетания клавиш' });

    expect(within(help).getByText('Поиск по списку на экране')).toBeInTheDocument();
    expect(within(help).getByText('Показать этот список')).toBeInTheDocument();

    await user.keyboard('{Escape}');

    await waitFor(() => {
      expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
    });
  });

  it('shows the non-default routing mode banner in the shell on any screen and restores the default', async () => {
    let mode = 'Direct';
    const routedConfig = JSON.stringify({
      outbounds: [{ type: 'direct', tag: 'direct' }],
      route: { rules: [{ clash_mode: 'Direct', outbound: 'direct' }] },
    });
    serveDaemon();
    server.use(
      http.get(CONFIG_ENDPOINT.config(), () => HttpResponse.text(routedConfig)),
      http.get(DAEMON_ENDPOINT.clashConfigs(), () => HttpResponse.json({ ...CLASH_CONFIGS_FIXTURE, mode })),
      http.patch(DAEMON_ENDPOINT.clashConfigs(), async ({ request }) => {
        const body: unknown = await request.json();
        if (typeof body === 'object' && body !== null && 'mode' in body && typeof body.mode === 'string') {
          mode = body.mode;
        }
        return new HttpResponse(null, { status: 204 });
      })
    );
    const user = userEvent.setup();

    renderAppLayout();

    const restore = await screen.findByRole('button', { name: 'Вернуть «по правилам»' });
    expect(screen.getByText('Правила маршрутизации отключены. Весь трафик идёт напрямую.')).toBeInTheDocument();

    await user.click(restore);

    await waitFor(() => {
      expect(screen.queryByRole('button', { name: 'Вернуть «по правилам»' })).not.toBeInTheDocument();
    });
    expect(screen.getByRole('main')).toHaveFocus();
  });
});
