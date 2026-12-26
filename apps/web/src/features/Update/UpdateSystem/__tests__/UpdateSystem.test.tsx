import { renderWithRouter } from '@test/renderWithRouter';
import { server } from '@test/server';
import { screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { http, HttpResponse } from 'msw';
import { afterEach, describe, expect, it, vi } from 'vitest';

import { CONFIG_ENDPOINT, ConfigDocumentStore } from '@entities/Config';
import { DAEMON_ENDPOINT } from '@entities/Daemon';
import { DAEMON_STATUS_FIXTURE } from '@entities/Daemon/__tests__/Daemon.fixture';
import { UPDATE_ENDPOINT, UpdateChainStore } from '@entities/Update';
import type { TransactionWire, UpdatesWire } from '@shared/api/daemon.generated';

import { useCoreUpdateFlow } from '../lib/UpdateSystem.coreFlow';
import { setPanelReloadHandler } from '../lib/UpdateSystem.reload';
import { UpdateSystemCard } from '../ui/UpdateSystemCard';
import { UpdateSystemCoreBar } from '../ui/UpdateSystemCoreBar';
import { UpdateSystemSidebarBadge } from '../ui/UpdateSystemSidebarBadge';

const CONFIG_WITH_OUTBOUNDS = JSON.stringify({
  outbounds: [
    { type: 'direct', tag: 'direct' },
    { type: 'vless', tag: 'tokyo-vless' },
    { type: 'selector', tag: 'proxy-group', outbounds: ['tokyo-vless'] },
  ],
});

const INITIAL_UPDATES: UpdatesWire = {
  enabled: false,
  route: { mode: 'direct' },
  channel: 'testing',
  feed_configured: true,
  package_manager_available: true,
  installed_metabox: '0.1.0',
  installed_core: '1.14.0-alpha.14-extended-2.10.2',
  pinned_core: '1.14.0-alpha.14-extended-2.10.2',
};

function UpdatesHarness() {
  const core = useCoreUpdateFlow();

  return (
    <div>
      <UpdateSystemSidebarBadge collapsed={false} settingsTo='/settings' configTo='/config/simple' />
      <UpdateSystemCard configTo='/config/simple' />
      <UpdateSystemCoreBar
        transaction={core.transaction}
        isConfirming={core.isConfirming}
        chainedPanel={core.chainedPanel}
        onConfirm={core.confirm}
      />
    </div>
  );
}

function mountBaseHandlers(overrides?: Partial<UpdatesWire>) {
  let current: UpdatesWire = { ...INITIAL_UPDATES, ...overrides };
  let instance = DAEMON_STATUS_FIXTURE.instance;

  server.use(
    http.get(DAEMON_ENDPOINT.status(), () =>
      HttpResponse.json({
        ...DAEMON_STATUS_FIXTURE,
        instance,
        version: current.installed_metabox,
        core: { ...DAEMON_STATUS_FIXTURE.core, version: current.installed_core },
        ...(current.core_transaction === undefined
          ? {}
          : {
              core_transaction: current.core_transaction,
              core_transaction_href: `/api/updates/core/${current.core_transaction.id}`,
            }),
      })
    ),
    http.get(CONFIG_ENDPOINT.config(), () => HttpResponse.text(CONFIG_WITH_OUTBOUNDS, { headers: { ETag: 'cfg-1' } })),
    http.get(UPDATE_ENDPOINT.updates(), () => HttpResponse.json(current))
  );

  return {
    setState: (next: UpdatesWire) => {
      current = next;
    },
    setInstance: (next: string) => {
      instance = next;
    },
  };
}

describe('UpdateSystem', () => {
  afterEach(() => {
    vi.restoreAllMocks();
    ConfigDocumentStore.getState().reset();
    UpdateChainStore.getState().setChainPanelAfterCore(false);
  });

  it('shows installed/latest versions, toggles daily checks, runs Check now, and shows GitHub fallback + stale state', async () => {
    const user = userEvent.setup();
    const state = mountBaseHandlers();
    let lastPut: unknown = null;

    server.use(
      http.put(UPDATE_ENDPOINT.settings(), async ({ request }) => {
        lastPut = await request.json();
        const next: UpdatesWire = {
          ...INITIAL_UPDATES,
          enabled: true,
        };
        state.setState(next);
        return HttpResponse.json(next);
      }),
      http.post(UPDATE_ENDPOINT.check(), () => {
        const checked: UpdatesWire = {
          ...INITIAL_UPDATES,
          enabled: true,
          checked_at: 1_760_000_000,
          metabox: {
            latest: '0.2.0-rc.1',
            source: 'github',
            notes: '### Release notes\n- Added panel updates.',
          },
          core: {
            latest: '1.14.0-alpha.14-extended-2.10.2',
          },
          last_error_code: 'sources_unavailable',
          last_error: 'feed unreachable',
        };
        state.setState(checked);
        return HttpResponse.json(checked);
      })
    );

    renderWithRouter(UpdatesHarness);

    expect(await screen.findByText('0.1.0')).toBeInTheDocument();
    expect(screen.getByText('Обновления')).toBeInTheDocument();
    expect(screen.getByText('Ещё не проверялось')).toBeInTheDocument();
    expect(screen.getByText(/каталог сервисов/i)).toBeInTheDocument();

    const dailySwitch = screen.getByRole('switch', { name: 'Проверять обновления ежедневно' });
    expect(dailySwitch).not.toBeChecked();
    await user.click(dailySwitch);
    await waitFor(() => {
      expect(lastPut).toEqual({ enabled: true, route: { mode: 'direct' } });
    });

    await user.click(screen.getByRole('button', { name: 'Проверить сейчас' }));
    expect(await screen.findByText('резерв GitHub Releases')).toBeInTheDocument();
    expect(screen.getByText('Устаревшие данные')).toBeInTheDocument();
    expect(screen.getByRole('button', { name: /Обновить до 0\.2\.0-rc\.1/i })).toBeInTheDocument();
  });

  it('disables Update and Upload .apk when config draft is dirty and shows explanation', async () => {
    mountBaseHandlers({
      checked_at: 1_760_000_000,
      metabox: { latest: '0.2.0-rc.1', source: 'feed', notes: '- Fixes' },
      core: { latest: '1.14.0-alpha.14-extended-2.10.2' },
    });
    ConfigDocumentStore.getState().load(CONFIG_WITH_OUTBOUNDS, 'cfg-1');
    ConfigDocumentStore.getState().replace('{"outbounds":[]}');

    renderWithRouter(UpdatesHarness);

    expect(await screen.findByText('Сначала примените или отмените изменения в черновике.')).toBeInTheDocument();
    expect(await screen.findByRole('button', { name: 'Обновить' })).toBeDisabled();
    expect(screen.getByRole('button', { name: 'Загрузить .apk…' })).toBeDisabled();
  });

  it('chains core Apply -> Confirm -> panel install -> reload automatically when target requires a newer core', async () => {
    const user = userEvent.setup();
    const reloadSpy = vi.fn<() => void>();
    const restoreReload = setPanelReloadHandler(reloadSpy);

    try {
      const state = mountBaseHandlers({
        checked_at: 1_760_000_000,
        metabox: { latest: '0.2.0-rc.1', source: 'feed', notes: '### What changed\n- Core bump.' },
        core: { latest: '1.14.0-alpha.14-extended-2.10.3' },
      });

      let coreTx: TransactionWire | null = null;
      let panelPostCount = 0;

      server.use(
        http.post(UPDATE_ENDPOINT.core(), () => {
          coreTx = {
            id: 'core-tx-1',
            phase: 'awaiting_confirm',
            window: 60_000_000_000,
          };
          state.setState({
            ...INITIAL_UPDATES,
            checked_at: 1_760_000_000,
            metabox: { latest: '0.2.0-rc.1', source: 'feed', notes: '### What changed\n- Core bump.' },
            core: { latest: '1.14.0-alpha.14-extended-2.10.3' },
            core_transaction: coreTx,
          });
          return HttpResponse.json(coreTx, { status: 202 });
        }),
        http.get(UPDATE_ENDPOINT.coreState(':id'), () => HttpResponse.json(coreTx)),
        http.post(UPDATE_ENDPOINT.coreConfirm(':id'), () => {
          coreTx = { id: 'core-tx-1', phase: 'confirmed', window: 0 };
          state.setState({
            ...INITIAL_UPDATES,
            installed_core: '1.14.0-alpha.14-extended-2.10.3',
            core_transaction: coreTx,
          });
          return HttpResponse.json(coreTx);
        }),
        http.post(UPDATE_ENDPOINT.panel(), () => {
          panelPostCount += 1;
          state.setInstance('new-daemon-instance');
          return HttpResponse.json(
            {
              phase: 'applying',
              target_version: '0.2.0-rc.1',
              previous_version: '0.1.0',
              started_at: 1_760_000_001,
            },
            { status: 202 }
          );
        })
      );

      renderWithRouter(UpdatesHarness);

      await user.click(await screen.findByRole('button', { name: /Обновить до 0\.2\.0-rc\.1/i }));
      const dialog = await screen.findByRole('dialog');
      expect(within(dialog).getByText(/Core bump/i)).toBeInTheDocument();
      await user.click(within(dialog).getByRole('button', { name: 'Обновить' }));

      const confirmButton = await screen.findByRole('button', { name: 'Подтвердить' });
      await user.click(confirmButton);

      await waitFor(
        () => {
          expect(panelPostCount).toBe(1);
          expect(reloadSpy).toHaveBeenCalledTimes(1);
        },
        { timeout: 5000 }
      );
    } finally {
      restoreReload();
    }
  });

  it('handles insufficient_space exact bytes and rollback_package_unavailable opt-in in manual .apk upload', async () => {
    const user = userEvent.setup();
    const reloadSpy = vi.fn<() => void>();
    const restoreReload = setPanelReloadHandler(reloadSpy);

    try {
      const state = mountBaseHandlers();
      let attempt = 0;

      server.use(
        http.post(UPDATE_ENDPOINT.panel(), ({ request }) => {
          attempt += 1;
          if (attempt === 1) {
            return HttpResponse.json(
              {
                code: 'insufficient_space',
                message: 'not enough space',
                details: { resource: 'tmp', needed_bytes: 52_428_800, available_bytes: 16_777_216 },
              },
              { status: 507 }
            );
          }
          const url = new URL(request.url);
          if (url.searchParams.get('allow_without_rollback') !== 'true') {
            return HttpResponse.json(
              { code: 'rollback_package_unavailable', message: 'previous apk missing' },
              { status: 409 }
            );
          }
          state.setInstance('uploaded-daemon-instance');
          return HttpResponse.json(
            { phase: 'applying', target_version: '0.2.0-rc.1', previous_version: '0.1.0', started_at: 1_760_000_001 },
            { status: 202 }
          );
        })
      );

      renderWithRouter(UpdatesHarness);

      await user.click(await screen.findByRole('button', { name: 'Загрузить .apk…' }));
      const dialog = await screen.findByRole('dialog');
      const fileInput = within(dialog).getByLabelText('Файл пакета (.apk)');
      const apkFile = new File(['apk-bytes'], 'metaboxd-0.2.0-rc.1.apk', { type: 'application/octet-stream' });
      await user.upload(fileInput, apkFile);

      await user.click(within(dialog).getByRole('button', { name: 'Установить .apk' }));
      expect(await within(dialog).findByText(/50\.0/)).toBeInTheDocument();
      expect(within(dialog).getByText(/16\.0/)).toBeInTheDocument();

      await user.click(within(dialog).getByRole('button', { name: 'Установить .apk' }));
      const optIn = await within(dialog).findByRole('checkbox', { name: 'Продолжить без автоматического отката' });
      await user.click(optIn);
      await user.click(within(dialog).getByRole('button', { name: 'Установить .apk' }));

      await waitFor(
        () => {
          expect(reloadSpy).toHaveBeenCalledTimes(1);
        },
        { timeout: 5000 }
      );
    } finally {
      restoreReload();
    }
  });

  it('shows persistent helper rollback notice and dismisses it via DELETE /api/updates/panel', async () => {
    const user = userEvent.setup();
    const state = mountBaseHandlers({
      self_update: {
        phase: 'rolled_back',
        target_version: '0.2.0-rc.1',
        previous_version: '0.1.0',
        started_at: 1_760_000_000,
        finished_at: 1_760_000_035,
        reason: 'healthz timeout after 30s',
      },
    });

    let deleted = false;
    server.use(
      http.delete(UPDATE_ENDPOINT.panel(), () => {
        deleted = true;
        state.setState(INITIAL_UPDATES);
        return new HttpResponse(null, { status: 204 });
      })
    );

    renderWithRouter(UpdatesHarness);

    expect(await screen.findByText('Обновление панели до 0.2.0-rc.1 было откачено')).toBeInTheDocument();
    expect(screen.getByText('healthz timeout after 30s')).toBeInTheDocument();

    await user.click(screen.getByRole('button', { name: 'Скрыть' }));
    await waitFor(() => {
      expect(deleted).toBe(true);
    });
  });

  it('shows read-only versions and explanation when apk is unavailable on host', async () => {
    mountBaseHandlers({ package_manager_available: false });

    renderWithRouter(UpdatesHarness);

    expect(await screen.findByText(/пакетный менеджер apk не найден/i)).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Обновить' })).not.toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Загрузить .apk…' })).not.toBeInTheDocument();
  });

  it('recognizes valid inline and remote provider outbounds and does not mark them missing', async () => {
    mountBaseHandlers({
      route: { mode: 'outbound', outbound: 'inline-sub/inline-vless' },
    });
    server.use(
      http.get(CONFIG_ENDPOINT.config(), () =>
        HttpResponse.text(
          JSON.stringify({
            outbounds: [{ type: 'direct', tag: 'direct' }],
            providers: [
              {
                type: 'inline',
                tag: 'inline-sub',
                outbounds: [
                  { type: 'vless', tag: 'inline-vless' },
                  { type: 'vless', tag: 'inline-vless' },
                ],
              },
              {
                type: 'remote',
                tag: 'remote-sub',
              },
            ],
          }),
          { headers: { ETag: 'cfg-inline' } }
        )
      )
    );

    renderWithRouter(UpdatesHarness);

    expect(await screen.findByRole('combobox', { name: 'Запросы демона в интернет' })).toHaveTextContent(
      'inline-sub/inline-vless'
    );
    expect(screen.queryByText(/нет в применённом конфиге/i)).not.toBeInTheDocument();
  });

  it('disables sidebar badge during coreTransaction without showing a false apply_active alert', async () => {
    const activeTransaction: TransactionWire = {
      id: 'core-tx-active',
      phase: 'awaiting_confirm',
      window: 60_000_000_000,
    };
    mountBaseHandlers({
      checked_at: 1_760_000_000,
      metabox: { latest: 'v0.2.0-rc.1', source: 'feed', notes: '### Release notes\n- Item.' },
      core: { latest: '1.14.0-alpha.14-extended-2.10.3' },
      core_transaction: activeTransaction,
    });
    server.use(http.get(UPDATE_ENDPOINT.coreState(activeTransaction.id), () => HttpResponse.json(activeTransaction)));

    renderWithRouter(UpdatesHarness);

    const badge = await screen.findByRole('button', { name: /Обновить до 0\.2\.0-rc\.1/i });
    expect(badge).toBeDisabled();
    expect(screen.getByRole('button', { name: 'Обновить' })).toBeDisabled();
    expect(
      screen.queryByText('Дождитесь завершения активного применения перед установкой обновлений.')
    ).not.toBeInTheDocument();
  });

  it('normalizes version, strips duplicate Release notes heading, and hides settings link on /settings', async () => {
    const user = userEvent.setup();
    mountBaseHandlers({
      installed_metabox: 'v0.1.0',
      checked_at: 1_760_000_000,
      metabox: { latest: 'v0.2.0-rc.1', source: 'feed', notes: '### Release notes\n- Actual change.' },
      core: { latest: '1.14.0-alpha.14-extended-2.10.2' },
    });

    renderWithRouter(UpdatesHarness, { path: '/settings' });

    await user.click(await screen.findByRole('button', { name: /Обновить до 0\.2\.0-rc\.1/i }));
    const dialog = await screen.findByRole('dialog');
    expect(within(dialog).getByRole('heading', { name: /Обновить до 0\.2\.0-rc\.1/i })).toBeInTheDocument();
    expect(within(dialog).queryByRole('heading', { name: 'Release notes' })).not.toBeInTheDocument();
    expect(within(dialog).getByText('Actual change.')).toBeInTheDocument();
    expect(within(dialog).queryByRole('link', { name: 'Открыть Настройки → Система' })).not.toBeInTheDocument();
  });

  it('hides previous.apk under disclosure and focuses allowWithoutRollback on 409', async () => {
    const user = userEvent.setup();
    mountBaseHandlers({
      core: { latest: '1.14.0-alpha.14-extended-2.10.2', sha256: { 'aarch64_cortex-a53': 'abc' } },
    });
    server.use(
      http.post(UPDATE_ENDPOINT.panel(), () =>
        HttpResponse.json({ code: 'rollback_package_unavailable', message: 'previous apk missing' }, { status: 409 })
      )
    );

    renderWithRouter(UpdatesHarness);

    await user.click(await screen.findByRole('button', { name: 'Загрузить .apk…' }));
    const dialog = await screen.findByRole('dialog');
    expect(within(dialog).getByText('0.1.0')).toBeInTheDocument();
    expect(within(dialog).queryByText('aarch64_cortex-a53')).not.toBeInTheDocument();
    expect(within(dialog).queryByLabelText('Текущий .apk для отката (необязательно)')).not.toBeInTheDocument();

    const fileInput = within(dialog).getByLabelText('Файл пакета (.apk)');
    expect(fileInput).toHaveAttribute('tabindex', '-1');
    await user.upload(fileInput, new File(['apk-bytes'], 'metaboxd-0.2.0.apk', { type: 'application/octet-stream' }));
    expect(within(dialog).getByText('metaboxd-0.2.0.apk')).toBeInTheDocument();

    await user.click(within(dialog).getByRole('button', { name: 'Установить .apk' }));
    const optIn = await within(dialog).findByRole('checkbox', { name: 'Продолжить без автоматического отката' });
    expect(optIn).toHaveFocus();
    expect(within(dialog).getByLabelText('Текущий .apk для отката (необязательно)')).toBeInTheDocument();
  });
});
