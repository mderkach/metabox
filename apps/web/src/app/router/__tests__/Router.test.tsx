import { createMemoryHistory, RouterProvider } from '@tanstack/react-router';
import { renderWithQuery } from '@test/renderWithQuery';
import { server } from '@test/server';
import { mockVirtualSizes } from '@test/virtualSizes';
import { act, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import i18next from 'i18next';
import { http, HttpResponse } from 'msw';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { createAuthHandlers } from '@entities/Auth/__tests__/Auth.handlers';
import { CONFIG_ENDPOINT, CONFIG_SECTION, ConfigDocumentState } from '@entities/Config';
import { DAEMON_ENDPOINT, RuntimeStore } from '@entities/Daemon';
import {
  CLASH_CONFIGS_FIXTURE,
  DAEMON_STATUS_FIXTURE,
  OUTBOUND_SYSTEM_FIXTURE,
  SERVICE_FAILED_FIXTURE,
  SERVICE_RUNNING_FIXTURE,
  TRAFFIC_HISTORY_FIXTURE,
} from '@entities/Daemon/__tests__/Daemon.fixture';
import { DATAPLANE_ENDPOINT } from '@entities/Dataplane';
import { DATAPLANE_FIXTURE } from '@entities/Dataplane/__tests__/Dataplane.fixture';
import { DEVICE_ENDPOINT } from '@entities/Device';
import { createDeviceHandlers } from '@entities/Device/__tests__/Device.handlers';
import { PROXY_ENDPOINT } from '@entities/Proxy';
import { proxyHandlers } from '@entities/Proxy/__tests__/Proxy.handlers';
import { ROUTE_ENDPOINT } from '@entities/Route';
import { ruleSetHandlers } from '@entities/RuleSet/__tests__/RuleSet.handlers';
import { createUpdateHandlers } from '@entities/Update/__tests__/Update.handlers';
import { SIMPLE_ROUTES_NS } from '@pages/SimpleRoutes';
import { NARROW_SCREEN } from '@shared/lib/media';

import { createPanelRouter } from '../Router';

function serveDaemon() {
  server.use(
    ...createAuthHandlers(),
    ...createUpdateHandlers(),
    ...createDeviceHandlers(),
    ...ruleSetHandlers,
    ...proxyHandlers,
    http.get(DAEMON_ENDPOINT.status(), () => HttpResponse.json(DAEMON_STATUS_FIXTURE)),
    http.get(DAEMON_ENDPOINT.service(), () => HttpResponse.json(SERVICE_RUNNING_FIXTURE)),
    http.get(DAEMON_ENDPOINT.clashConfigs(), () => HttpResponse.json(CLASH_CONFIGS_FIXTURE)),
    http.get(CONFIG_ENDPOINT.config(), () => HttpResponse.text(MINIMAL_CONFIG)),
    http.get(CONFIG_ENDPOINT.ruleSetFiles(), () => HttpResponse.json({ files: {}, etag: '"lists"' })),
    http.get(CONFIG_ENDPOINT.versions(), () => HttpResponse.json({ versions: [] })),
    http.get(DATAPLANE_ENDPOINT.dataplane(), () => HttpResponse.json(DATAPLANE_FIXTURE)),
    http.get(ROUTE_ENDPOINT.hits(), () => HttpResponse.json({ seconds: 0, rules: [], final: 0 }))
  );
}

/** The screen only needs a parsable config: the rule list is not checked here. */
const MINIMAL_CONFIG = JSON.stringify({ route: { rules: [{ outbound: 'direct' }] } }, null, 2);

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

/**
 * Overview reads the runtime stream, and the shell opens an `EventSource` that
 * jsdom lacks: without a stub the route would fall into the error screen. Frames
 * are not needed here: the test checks which screen opened.
 */
class SilentEventSource {
  addEventListener(): void {
    // No frames will come: nothing to listen to.
  }

  removeEventListener(): void {
    // No subscriptions: nothing to remove.
  }

  close(): void {
    // No connection: nothing to close.
  }
}

/** A router per test: opens straight at the needed address and does not share it with neighbors. */
function renderRouter(path = '/') {
  const router = createPanelRouter(createMemoryHistory({ initialEntries: [path] }));

  renderWithQuery(<RouterProvider router={router} />);

  return router;
}

describe('panel routes', () => {
  beforeEach(() => {
    ConfigDocumentState.getState().reset();
  });

  afterEach(() => {
    vi.restoreAllMocks();
    vi.unstubAllGlobals();
  });

  it('opens Simple Routes from the Configuration menu', async () => {
    const user = userEvent.setup();
    serveDaemon();
    const router = renderRouter('/config/raw');
    const nav = await screen.findByRole('navigation', { name: 'Разделы панели' });
    await user.click(within(nav).getByRole('link', { name: 'Маршруты' }));

    const views = await screen.findByRole('tablist', { name: 'Виды маршрутов' });
    await waitFor(() => {
      expect(within(views).getByRole('tab', { name: 'Простой', selected: true })).toBeInTheDocument();
    });
    expect(router.state.location.pathname).toBe('/config/simple');
  });

  it('offers JSON to repair a malformed config instead of offering empty setup', async () => {
    serveDaemon();
    server.use(http.get(CONFIG_ENDPOINT.config(), () => HttpResponse.text('{ invalid')));

    renderRouter('/config/simple');

    expect(await screen.findByText(i18next.t('unavailable.title', { ns: SIMPLE_ROUTES_NS }))).toBeInTheDocument();
    expect(screen.queryByRole('region', { name: 'Начало настройки' })).not.toBeInTheDocument();

    const views = screen.getByRole('tablist', { name: 'Виды маршрутов' });
    expect(within(views).getByRole('tab', { name: 'JSON' })).toHaveAttribute('href', '/config/raw');
  });

  it.each(['desktop', 'phone'])('opens Overview from the root on %s', async (viewport) => {
    serveDaemon();
    server.use(
      http.get(DAEMON_ENDPOINT.clashConfigs(), () => HttpResponse.json(CLASH_CONFIGS_FIXTURE)),
      http.get(PROXY_ENDPOINT.proxies(), () => HttpResponse.json({ proxies: {} })),
      http.get(DAEMON_ENDPOINT.history(), () => HttpResponse.json(TRAFFIC_HISTORY_FIXTURE))
    );
    if (viewport === 'phone') mockNarrowScreen();
    vi.stubGlobal('EventSource', SilentEventSource);

    const router = renderRouter();

    expect(await screen.findByRole('heading', { level: 1, name: 'Обзор' })).toBeInTheDocument();
    expect(router.state.location.pathname).toBe('/overview');

    const nav = screen.getByRole('navigation', { name: 'Разделы панели' });

    expect(within(nav).getByRole('link', { current: 'page' })).toHaveAttribute('href', '/overview');
  });

  it('opens current outbound rules from the applied Overview count', async () => {
    const user = userEvent.setup();
    serveDaemon();
    vi.stubGlobal('EventSource', SilentEventSource);
    server.use(
      http.get(DAEMON_ENDPOINT.clashConfigs(), () => HttpResponse.json(CLASH_CONFIGS_FIXTURE)),
      http.get(PROXY_ENDPOINT.proxies(), () => HttpResponse.json({ proxies: {} })),
      http.get(DAEMON_ENDPOINT.history(), () => HttpResponse.json(TRAFFIC_HISTORY_FIXTURE)),
      http.get(CONFIG_ENDPOINT.config(), () =>
        HttpResponse.text(
          JSON.stringify({
            outbounds: [
              { type: 'direct', tag: 'first' },
              { type: 'direct', tag: 'default' },
            ],
            route: {
              rules: [
                { domain: ['before.example'], outbound: 'first' },
                { outbound: 'default' },
                { domain: ['after.example'], outbound: 'first' },
              ],
            },
          })
        )
      )
    );
    RuntimeStore.getState().pushSystem({ ...OUTBOUND_SYSTEM_FIXTURE, thermal: [] });
    try {
      const router = renderRouter('/overview');
      await user.click(await screen.findByRole('link', { name: 'Всего 1 правило для выхода first' }));

      const rules = within(await screen.findByRole('region', { name: 'Правила' }));
      expect(router.state.location.pathname).toBe('/config/simple');
      expect(router.state.location.search).toMatchObject({ outbound: 'first' });
      expect(router.state.location.hash).toBe('rules');
      expect(rules.getByText('before.example')).toBeInTheDocument();
      expect(rules.getByText('after.example')).toBeInTheDocument();
    } finally {
      RuntimeStore.getState().reset();
    }
  });

  it('opens How metabox works at its own address', async () => {
    serveDaemon();
    vi.stubGlobal('EventSource', SilentEventSource);
    server.use(
      http.get(PROXY_ENDPOINT.proxies(), () => HttpResponse.json({ proxies: {} })),
      http.get(PROXY_ENDPOINT.providers(), () => HttpResponse.json({ providers: {} })),
      http.get(DEVICE_ENDPOINT.devices(), () => HttpResponse.json({ devices: [] }))
    );

    const router = renderRouter('/how-it-works');

    expect(await screen.findByRole('heading', { level: 1, name: 'Как работает metabox' })).toBeInTheDocument();
    expect(router.state.location.pathname).toBe('/how-it-works');
  });

  it('in the navigation, finished sections lead to their routes', async () => {
    serveDaemon();

    renderRouter('/config');

    await screen.findByRole('navigation', { name: 'Разделы панели' });

    // The item is checked by address, not by label: the label is subject to text edits,
    // while the menu promises where it leads.
    const targets = [...screen.getAllByRole('link'), ...screen.getAllByRole('tab')].map((link) =>
      link.getAttribute('href')
    );

    expect(targets).toContain('/config/simple');
    expect(targets).toContain('/config');
    expect(targets).toContain('/config/rule-set');
  });

  it('every section is reachable: frequent and selected ones as tabs, the rest in the "More" menu', async () => {
    serveDaemon();
    const user = userEvent.setup();

    renderRouter('/config/log');

    const sections = await screen.findByRole('tablist', { name: 'Секции конфига' });
    const tabs = within(sections).getAllByRole('tab');

    expect(within(sections).getByRole('tab', { selected: true })).toHaveAttribute('href', '/config/log');

    await user.click(screen.getByRole('button', { name: 'Ещё' }));

    const items = await screen.findAllByRole('menuitem');
    const targets = [...tabs, ...items].map((link) => link.getAttribute('href'));

    expect(new Set(targets).size).toBe(Object.values(CONFIG_SECTION).length);
    expect(targets).toHaveLength(Object.values(CONFIG_SECTION).length);

    // The section is not in the file: the editor offers an empty node, saving will create it.
    expect(await screen.findByRole('textbox', { name: 'Запись log текстом' })).toHaveValue('{}');
  });

  it('the "More" menu item opens a section, and it becomes the selected tab', async () => {
    serveDaemon();
    const user = userEvent.setup();

    const router = renderRouter('/config');

    const frequent = within(await screen.findByRole('tablist', { name: 'Секции конфига' })).getAllByRole('tab').length;

    await user.click(screen.getByRole('button', { name: 'Ещё' }));
    await user.click(await screen.findByRole('menuitem', { name: 'NTP' }));

    await waitFor(() => {
      expect(router.state.location.pathname).toBe('/config/ntp');
    });

    const sections = screen.getByRole('tablist', { name: 'Секции конфига' });

    expect(within(sections).getByRole('tab', { selected: true })).toHaveTextContent('NTP');
    expect(within(sections).getAllByRole('tab')).toHaveLength(frequent + 1);
  });

  it('JSON opens from the mode tabs and leaves the schema section strip to Editor', async () => {
    serveDaemon();
    const user = userEvent.setup();

    const router = renderRouter('/config');

    const views = await screen.findByRole('tablist', { name: 'Виды маршрутов' });
    await user.click(within(views).getByRole('tab', { name: 'JSON' }));

    await waitFor(() => {
      expect(router.state.location.pathname).toBe('/config/raw');
    });
    expect(within(views).getByRole('tab', { name: 'JSON', selected: true })).toBeInTheDocument();
    expect(screen.queryByRole('tablist', { name: 'Секции конфига' })).not.toBeInTheDocument();
  });

  // The section header belongs to the layout, not to a tab: a copy on each tab
  // drifts in font size and in the contents of the right part.
  it('the header and version history exist in the section as a single instance', async () => {
    serveDaemon();

    renderRouter('/config/rule-set');

    expect(await screen.findAllByRole('heading', { level: 1, name: 'Маршруты' })).toHaveLength(1);
    expect(screen.getAllByRole('button', { name: 'История версий' })).toHaveLength(1);
  });

  it('switching from JSON to Editor returns to the previous schema section', async () => {
    serveDaemon();
    const user = userEvent.setup();

    const router = renderRouter('/config/ntp');

    const views = await screen.findByRole('tablist', { name: 'Виды маршрутов' });
    await user.click(within(views).getByRole('tab', { name: 'JSON' }));
    await within(views).findByRole('tab', { name: 'JSON', selected: true });
    await user.click(within(views).getByRole('tab', { name: 'Редактор' }));

    await waitFor(() => {
      expect(router.state.location.pathname).toBe('/config/ntp');
    });

    const sections = screen.getByRole('tablist', { name: 'Секции конфига' });

    expect(within(sections).getByRole('tab', { selected: true })).toHaveTextContent('NTP');
  });

  it('a direct JSON link offers the routing section as its Editor destination', async () => {
    serveDaemon();

    renderRouter('/config/raw');

    const views = await screen.findByRole('tablist', { name: 'Виды маршрутов' });

    expect(within(views).getByRole('tab', { name: 'JSON', selected: true })).toBeInTheDocument();
    expect(within(views).getByRole('tab', { name: 'Редактор' })).toHaveAttribute('href', '/config');
  });

  it('with sing-box down the config text editor opens and an edit goes into the draft', async () => {
    serveDaemon();
    server.use(http.get(DAEMON_ENDPOINT.service(), () => HttpResponse.json(SERVICE_FAILED_FIXTURE)));
    const user = userEvent.setup();

    renderRouter('/config/raw');

    await user.type(await screen.findByLabelText('Конфиг текстом'), ' ');

    await waitFor(() => {
      expect(ConfigDocumentState.getState().draft).toBe(`${MINIMAL_CONFIG} `);
    });
  });

  // A dictionary not preloaded by the loader pushes part of the screen into `Suspense`: the
  // "Custom rule set" form opens through a fallback instead of text. In the test the dictionaries are
  // in memory, so what is checked is what the loader asks for.
  it('the rule sets loader preloads dictionaries of every slice the screen shows', async () => {
    serveDaemon();
    const loadNamespaces = vi.spyOn(i18next, 'loadNamespaces');

    renderRouter('/config/rule-set');

    await screen.findAllByRole('heading', { level: 1, name: 'Маршруты' });

    const requested = loadNamespaces.mock.calls.flatMap(([namespaces]) => [namespaces].flat());

    expect(requested).toEqual(
      expect.arrayContaining([
        'pages/RuleSets',
        'widgets/RuleSet/RuleSetTable',
        'entities/RuleSet',
        'features/RuleSet/RuleSetRemoteForm',
        'features/RuleSet/RuleSetCustom',
        'features/RuleSet/RuleSetDelete',
        'features/Config/ConfigCacheFile',
      ])
    );
  });

  // The draft badge belongs to the section header and is visible from any of its tabs.
  it('the draft badge is shown by the section header, and there is one', async () => {
    serveDaemon();

    renderRouter('/config/simple');

    await waitFor(() => {
      expect(ConfigDocumentState.getState().applied).toBe(MINIMAL_CONFIG);
    });

    expect(screen.queryByText('/etc/sing-box/config.json')).not.toBeInTheDocument();
    expect(screen.queryByText('черновик')).not.toBeInTheDocument();

    act(() => {
      ConfigDocumentState.getState().replace(`${MINIMAL_CONFIG}\n`);
    });

    expect(screen.getAllByText('черновик')).toHaveLength(1);
  });

  // An unknown path must not crash the shell: without its own fallback TanStack
  // Router renders a bare "Not Found" with no sidebar and no translation.
  it('on an unknown path shows a translated fallback together with the panel navigation', async () => {
    serveDaemon();

    renderRouter('/nope');

    expect(await screen.findByRole('heading', { name: 'Такой страницы нет' })).toBeInTheDocument();
    expect(screen.getByRole('navigation', { name: 'Разделы панели' })).toBeInTheDocument();
  });

  it('in the navigation exactly one item is marked current, even when the address is nested in another', async () => {
    serveDaemon();

    renderRouter('/config/rule-set');

    const sidebar = await screen.findByRole('navigation', { name: 'Разделы панели' });
    const current = within(sidebar).getAllByRole('link', { current: 'page' });

    expect(current).toHaveLength(1);
    expect(current[0]).toHaveAccessibleName('Маршруты');
    expect(current[0]).toHaveAttribute('href', '/config/simple');
  });

  it('opens the Editor rules list filtered by an outbound from /config?target and clears the address on reset', async () => {
    const user = userEvent.setup();
    const config = JSON.stringify(
      {
        outbounds: [
          { type: 'direct', tag: 'direct' },
          { type: 'selector', tag: 'germany', outbounds: ['direct'] },
        ],
        route: {
          rules: [
            { domain: ['video.example'], outbound: 'germany' },
            { domain: ['home.example'], outbound: 'direct' },
            { port: 53, action: 'hijack-dns' },
          ],
        },
      },
      null,
      2
    );

    mockVirtualSizes();
    serveDaemon();
    server.use(http.get(CONFIG_ENDPOINT.config(), () => HttpResponse.text(config)));

    const router = renderRouter('/config?target=germany');

    expect(await screen.findByRole('button', { name: 'Действия правил: germany' })).toBeInTheDocument();
    const main = within(screen.getByRole('main'));

    expect(main.getByRole('button', { name: 'video.example → germany, правило 1' })).toBeInTheDocument();
    expect(main.queryByRole('button', { name: /, правило 2(,|$)/ })).not.toBeInTheDocument();
    expect(main.getByRole('status')).toHaveTextContent('Показано 1 из 3');
    expect(ConfigDocumentState.getState().draft).toBeNull();

    await user.click(main.getByRole('button', { name: 'Действия правил: germany' }));
    await user.click(await screen.findByRole('button', { name: 'Сбросить' }));

    await waitFor(() => {
      expect(router.state.location.pathname).toBe('/config');
      expect(router.state.location.search).toEqual({});
    });
    expect(main.getByRole('status')).toHaveTextContent('3 правила');
    expect(main.getByRole('button', { name: 'home.example → direct, правило 2' })).toBeInTheDocument();
    expect(ConfigDocumentState.getState().draft).toBeNull();
  });

  it.each([
    { query: '100', tag: '100' },
    { query: '1e2', tag: '1e2' },
    { query: 'true', tag: 'true' },
    { query: '%221e2%22', tag: '1e2' },
  ])('opens Simple Routes for outbound=$query and clears the filter on reset', async ({ query, tag }) => {
    const user = userEvent.setup();
    const config = JSON.stringify(
      {
        outbounds: [
          { type: 'direct', tag: 'direct' },
          { type: 'selector', tag, outbounds: ['direct'] },
        ],
        route: {
          rules: [
            { domain: ['video.example'], outbound: tag },
            { domain: ['home.example'], outbound: 'direct' },
          ],
        },
      },
      null,
      2
    );

    serveDaemon();
    server.use(http.get(CONFIG_ENDPOINT.config(), () => HttpResponse.text(config)));

    const router = renderRouter(`/config/simple?outbound=${query}`);

    const rules = await screen.findByRole('region', { name: 'Правила' });
    const outbounds = screen.getByRole('region', { name: 'Выходы' });

    expect(within(outbounds).getByRole('button', { name: new RegExp(tag) })).toHaveAttribute('aria-pressed', 'true');
    expect(within(rules).getByRole('combobox', { name: 'Фильтр по выходу' })).toHaveAccessibleDescription(tag);
    expect(within(rules).getByText('video.example')).toBeInTheDocument();
    expect(within(rules).queryByText('home.example')).not.toBeInTheDocument();
    expect(ConfigDocumentState.getState().draft).toBeNull();

    await user.click(within(rules).getByRole('button', { name: 'Сбросить фильтр' }));

    await waitFor(() => {
      expect(router.state.location.pathname).toBe('/config/simple');
      expect(router.state.location.search).toEqual({});
    });
    expect(within(rules).getByText('home.example')).toBeInTheDocument();
    expect(ConfigDocumentState.getState().draft).toBeNull();
  });
});
