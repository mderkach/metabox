import { renderWithRouter } from '@test/renderWithRouter';
import { server } from '@test/server';
import { act, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { http, HttpResponse } from 'msw';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { CONFIG_ENDPOINT, ConfigDocumentStore } from '@entities/Config';
import { DAEMON_ENDPOINT } from '@entities/Daemon';
import { DAEMON_STATUS_FIXTURE } from '@entities/Daemon/__tests__/Daemon.fixture';
import { DATAPLANE_ENDPOINT, DATAPLANE_QUERY } from '@entities/Dataplane';
import { DATAPLANE_FIXTURE } from '@entities/Dataplane/__tests__/Dataplane.fixture';
import { DataplaneChangeSchema } from '@shared/api/daemon.generated';

import { DataplaneSettings } from '../ui/DataplaneSettings';
import { SETTINGS_CORE, SETTINGS_DISABLED, serveSettings } from './DataplaneSettings.fixture';

function renderSettings() {
  const onApplied = vi.fn<() => void>();
  const rendered = renderWithRouter(() => (
    <DataplaneSettings
      devicesTo='/devices'
      simpleTo='/config/simple'
      inboundsTo={{ to: '/config/$section', params: { section: 'inbounds' } }}
      routeTo={{ to: '/config/$section', params: { section: 'route' } }}
      onApplied={onApplied}
    />
  ));
  return { ...rendered, onApplied };
}

async function editSettings() {
  const button = await screen.findByRole('button', { name: 'Изменить настройки' });
  await waitFor(() => {
    expect(button).toBeEnabled();
  });
  await userEvent.click(button);
}

async function reviewSettings() {
  await userEvent.click(screen.getByRole('button', { name: 'Проверить изменения' }));
  return screen.findByRole('dialog', { name: 'Проверка настроек перехвата' });
}

describe('DataplaneSettings', () => {
  beforeEach(() => {
    ConfigDocumentStore.getState().reset();
    vi.spyOn(window, 'scrollTo').mockImplementation(() => undefined);
  });

  afterEach(() => {
    ConfigDocumentStore.getState().reset();
    vi.restoreAllMocks();
  });

  it.each([501, 404])('shows unsupported platform without offering editing or retry for %s', async (status) => {
    serveSettings();
    server.use(
      http.get(DATAPLANE_ENDPOINT.dataplane(), () =>
        HttpResponse.json(
          { code: status === 404 ? 'not_found' : 'dataplane_unavailable', message: 'not supported' },
          { status }
        )
      )
    );
    renderSettings();
    expect(
      await screen.findByText('Перехват трафика недоступен на этой платформе. Изменить настройки здесь нельзя.')
    ).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Изменить настройки' })).not.toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Повторить' })).not.toBeInTheDocument();
  });

  it('offers retry for a transient read failure and recovers the saved settings', async () => {
    serveSettings();
    let reads = 0;
    server.use(
      http.get(DATAPLANE_ENDPOINT.dataplane(), () => {
        reads++;
        return reads === 1
          ? HttpResponse.json({ code: 'dataplane_read_failed', message: 'temporary read failure' }, { status: 500 })
          : HttpResponse.json(DATAPLANE_FIXTURE, { headers: { ETag: 'recovered' } });
      })
    );
    renderSettings();
    expect(await screen.findByText('temporary read failure')).toBeInTheDocument();
    await userEvent.click(screen.getByRole('button', { name: 'Повторить' }));
    expect(await screen.findByRole('button', { name: 'Изменить настройки' })).toBeEnabled();
    expect(reads).toBe(2);
  });

  it('keeps readable configured values read-only when firewall observation is unavailable', async () => {
    let writes = 0;
    serveSettings({ ...DATAPLANE_FIXTURE, applied: false, applied_reason: 'nft_unavailable' });
    server.use(
      http.put(DATAPLANE_ENDPOINT.dataplane(), () => {
        writes++;
        return HttpResponse.json({});
      })
    );
    renderSettings();
    expect(await screen.findByText(/Сохранённые настройки доступны только для чтения/)).toBeInTheDocument();
    expect(screen.getByText(/br-lan/)).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Изменить настройки' })).toBeDisabled();
    expect(screen.getByText('Наблюдение недоступно')).toBeInTheDocument();
    expect(screen.queryByText('Правила не установлены')).not.toBeInTheDocument();
    expect(writes).toBe(0);
  });

  it('blocks editing while a config Apply transaction is active', async () => {
    serveSettings();
    server.use(
      http.get(DAEMON_ENDPOINT.status(), () =>
        HttpResponse.json({
          ...DAEMON_STATUS_FIXTURE,
          transaction: { id: 'config-busy', phase: 'awaiting_confirm', window: 60_000_000_000 },
        })
      )
    );
    renderSettings();
    expect(
      await screen.findByText('Другое изменение уже применяется. Дождитесь подтверждения или отката.')
    ).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Изменить настройки' })).toBeDisabled();
  });

  it('blocks enabling from an invalid saved config even when the local config draft is ready', async () => {
    serveSettings(SETTINGS_DISABLED, '{}');
    ConfigDocumentStore.getState().load('{}', 'saved-core');
    ConfigDocumentStore.getState().replace(SETTINGS_CORE);
    renderSettings();
    await editSettings();
    await userEvent.click(screen.getByRole('switch', { name: 'Автоматический перехват' }));
    const dialog = await reviewSettings();
    const alert = await within(dialog).findByRole('alert');
    expect(alert).toHaveTextContent('Сохранённый конфиг ядра не готов к перехвату.');
    expect(within(dialog).getByRole('button', { name: 'Применить временно' })).toBeDisabled();
    const editors = within(alert).getAllByRole('link', { name: 'Открыть нужный редактор' });
    expect(editors.map((link) => link.getAttribute('href'))).toEqual([
      '/config/inbounds',
      '/config/inbounds',
      '/config/inbounds',
      '/config/route',
    ]);
    expect(ConfigDocumentStore.getState().draft).toBe(SETTINGS_CORE);
  });

  it('uses valid saved core listeners rather than an invalid local config draft', async () => {
    serveSettings(SETTINGS_DISABLED);
    ConfigDocumentStore.getState().load(SETTINGS_CORE, 'saved-core');
    ConfigDocumentStore.getState().replace('{}');
    renderSettings();
    await editSettings();
    await userEvent.click(screen.getByRole('switch', { name: 'Автоматический перехват' }));
    const dialog = await reviewSettings();
    await waitFor(() => {
      expect(within(dialog).getByRole('button', { name: 'Применить временно' })).toBeEnabled();
    });
    expect(within(dialog).queryByText('Сохранённый конфиг ядра не готов к перехвату.')).not.toBeInTheDocument();
    expect(ConfigDocumentStore.getState().draft).toBe('{}');
  });

  it('links empty Selected-device scope to its Devices owner before enabling', async () => {
    serveSettings({ ...SETTINGS_DISABLED, model: { ...SETTINGS_DISABLED.model, source_ip: [], source_mac: [] } });
    renderSettings();
    await editSettings();
    await userEvent.click(screen.getByRole('switch', { name: 'Автоматический перехват' }));
    const dialog = await reviewSettings();
    const alert = await within(dialog).findByRole('alert');
    expect(within(alert).getByRole('link', { name: 'Устройства и исключения' })).toHaveAttribute('href', '/devices');
    expect(within(dialog).getByRole('button', { name: 'Применить временно' })).toBeDisabled();
  });

  it('retains the draft after stale preview and requires another review with the fresh ETag', async () => {
    const dataplane = serveSettings();
    const previews: { base: string | null; model: unknown }[] = [];
    server.use(
      http.post(DATAPLANE_ENDPOINT.preview(), async ({ request }) => {
        const body = DataplaneChangeSchema.parse(await request.json());
        previews.push({ base: request.headers.get('If-Match'), model: body.model });
        if (previews.length === 1) {
          dataplane.edit({ ...DATAPLANE_FIXTURE.model, source_ip: ['192.0.2.0/24'] });
          return HttpResponse.json({ code: 'dataplane_modified', message: 'concurrent edit' }, { status: 412 });
        }
        return HttpResponse.json({ interception_impact: { status: 'not_applicable' } });
      })
    );
    renderSettings();
    await editSettings();
    await userEvent.click(screen.getByRole('switch', { name: 'Перенаправлять DNS на роутер' }));
    const dialog = await reviewSettings();
    expect(await within(dialog).findByText(/Сохранённые настройки изменились/)).toBeInTheDocument();
    expect(within(dialog).getByRole('button', { name: 'Применить временно' })).toBeDisabled();
    await userEvent.click(within(dialog).getByRole('button', { name: 'Вернуться к редактированию' }));
    expect(screen.getByRole('switch', { name: 'Перенаправлять DNS на роутер' })).not.toBeChecked();
    const checked = await reviewSettings();
    await waitFor(() => {
      expect(within(checked).getByRole('button', { name: 'Применить временно' })).toBeEnabled();
    });
    expect(previews).toHaveLength(2);
    expect(previews[1]).toMatchObject({
      base: '"dataplane-2"',
      model: { dns_hijack: false, source_ip: ['192.0.2.0/24'] },
    });
  });

  it('retains edits and shows the rejection after a pre-write PUT failure or 412 conflict, and cancel restores saved values', async () => {
    const preservedModel = {
      ...DATAPLANE_FIXTURE.model,
      source_ip_exclude: ['192.168.1.42'],
      source_mac_exclude: ['AA:BB:CC:00:01:99'],
      wan_direct_cidr: ['198.51.100.0/24'],
      ipv6: true,
      lan_interface: ['br-lan', 'br-retired'],
    };
    serveSettings({ ...DATAPLANE_FIXTURE, model: preservedModel });
    const writes: unknown[] = [];
    server.use(
      http.put(DATAPLANE_ENDPOINT.dataplane(), async ({ request }) => {
        writes.push(DataplaneChangeSchema.parse(await request.json()).model);
        return HttpResponse.json(
          { code: 'dataplane_modified', message: 'Settings changed outside metabox' },
          { status: 412 }
        );
      })
    );
    const { onApplied } = renderSettings();
    await editSettings();
    await userEvent.click(screen.getByRole('switch', { name: 'Перенаправлять DNS на роутер' }));
    const dialog = await reviewSettings();
    const apply = within(dialog).getByRole('button', { name: 'Применить временно' });
    await waitFor(() => {
      expect(apply).toBeEnabled();
    });
    await userEvent.click(apply);
    expect(await screen.findByText(/Изменения не приняты. Черновик сохранён/)).toBeInTheDocument();
    expect(screen.getByRole('switch', { name: 'Перенаправлять DNS на роутер' })).not.toBeChecked();
    expect(screen.getByRole('button', { name: 'Проверить изменения' })).toBeEnabled();
    expect(onApplied).not.toHaveBeenCalled();
    expect(writes).toEqual([{ ...preservedModel, dns_hijack: false }]);

    await userEvent.click(screen.getByRole('button', { name: 'Отмена' }));
    await editSettings();
    expect(screen.getByRole('switch', { name: 'Перенаправлять DNS на роутер' })).toBeChecked();
  });

  it('rechecks the saved core ETag before enabling and does not write a changed core review', async () => {
    serveSettings(SETTINGS_DISABLED);
    let coreReads = 0;
    let writes = 0;
    server.use(
      http.get(CONFIG_ENDPOINT.config(), () => {
        coreReads++;
        return HttpResponse.text(SETTINGS_CORE, {
          headers: { ETag: coreReads === 1 ? 'reviewed-core' : 'changed-core' },
        });
      }),
      http.put(DATAPLANE_ENDPOINT.dataplane(), () => {
        writes++;
        return HttpResponse.json({});
      })
    );
    renderSettings();
    await editSettings();
    await userEvent.click(screen.getByRole('switch', { name: 'Автоматический перехват' }));
    const dialog = await reviewSettings();
    const apply = within(dialog).getByRole('button', { name: 'Применить временно' });
    await waitFor(() => {
      expect(apply).toBeEnabled();
    });
    await userEvent.click(apply);
    expect(await screen.findByText(/Сохранённый конфиг ядра изменился или больше не подходит/)).toBeInTheDocument();
    expect(screen.getByRole('switch', { name: 'Автоматический перехват' })).toBeChecked();
    expect(writes).toBe(0);
    expect(coreReads).toBe(2);
  });

  it('allows DNS-only review and apply after inventory failure without replacing saved missing networks', async () => {
    const savedModel = {
      ...DATAPLANE_FIXTURE.model,
      source_ip_exclude: ['192.168.1.42'],
      lan_interface: ['custom-missing', 'br-lan'],
    };
    serveSettings({
      ...DATAPLANE_FIXTURE,
      model: savedModel,
    });
    const previews: unknown[] = [];
    const writes: unknown[] = [];
    server.use(
      http.get(DATAPLANE_ENDPOINT.networks(), () =>
        HttpResponse.json({ code: 'inventory_failed', message: 'inventory offline' }, { status: 500 })
      ),
      http.post(DATAPLANE_ENDPOINT.preview(), async ({ request }) => {
        previews.push(DataplaneChangeSchema.parse(await request.json()).model);
        return HttpResponse.json({ interception_impact: { status: 'not_applicable' } });
      }),
      http.put(DATAPLANE_ENDPOINT.dataplane(), async ({ request }) => {
        writes.push(DataplaneChangeSchema.parse(await request.json()).model);
        return HttpResponse.json(
          {
            id: 'dataplane-inv-1',
            phase: 'awaiting_confirm',
            window: 60_000_000_000,
            interception_impact: { status: 'not_applicable' },
          },
          { status: 202 }
        );
      })
    );
    const { onApplied } = renderSettings();
    await editSettings();
    expect(await screen.findByText(/Не удалось получить сети. Сохранённые имена/)).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Повторить' })).toBeEnabled();
    expect(screen.getByRole('checkbox', { name: 'custom-missing' })).toHaveAttribute('aria-disabled', 'true');
    await userEvent.click(screen.getByRole('switch', { name: 'Перенаправлять DNS на роутер' }));
    const dialog = await reviewSettings();
    const apply = within(dialog).getByRole('button', { name: 'Применить временно' });
    await waitFor(() => {
      expect(apply).toBeEnabled();
    });
    const expectedCandidate = { ...savedModel, dns_hijack: false, lan_interface: ['custom-missing', 'br-lan'] };
    expect(previews).toEqual([expectedCandidate]);

    await userEvent.click(apply);
    await waitFor(() => {
      expect(onApplied).toHaveBeenCalledOnce();
    });
    expect(writes).toEqual([expectedCandidate]);
  });

  it('warns that impact is unknown when an older daemon has no preview endpoint', async () => {
    serveSettings();
    server.use(
      http.post(DATAPLANE_ENDPOINT.preview(), () =>
        HttpResponse.json({ code: 'not_found', message: 'not found' }, { status: 404 })
      )
    );
    renderSettings();
    await editSettings();
    await userEvent.click(screen.getByRole('switch', { name: 'Перенаправлять DNS на роутер' }));
    const dialog = await reviewSettings();
    expect(
      await within(dialog).findByText(
        'Демон не может определить влияние на эту сессию. Проверьте доступ перед подтверждением.'
      )
    ).toBeInTheDocument();
    expect(within(dialog).getByRole('button', { name: 'Применить временно' })).toBeEnabled();
  });

  it('does not turn a failed preview into an unknown-impact approval and can retry it', async () => {
    serveSettings();
    let previews = 0;
    server.use(
      http.post(DATAPLANE_ENDPOINT.preview(), () => {
        previews++;
        return previews === 1
          ? HttpResponse.json({ code: 'internal', message: 'preview failed' }, { status: 500 })
          : HttpResponse.json({ interception_impact: { status: 'not_applicable' } });
      })
    );
    renderSettings();
    await editSettings();
    await userEvent.click(screen.getByRole('switch', { name: 'Перенаправлять DNS на роутер' }));
    const dialog = await reviewSettings();
    expect(await within(dialog).findByText(/Не удалось проверить изменения/)).toBeInTheDocument();
    expect(within(dialog).getByRole('button', { name: 'Применить временно' })).toBeDisabled();
    await userEvent.click(within(dialog).getByRole('button', { name: 'Повторить' }));
    await waitFor(() => {
      expect(within(dialog).getByRole('button', { name: 'Применить временно' })).toBeEnabled();
    });
    expect(previews).toBe(2);
  });

  it('blocks a network edit after discovery fails and can restore only the saved network selection', async () => {
    serveSettings();
    const { queryClient } = renderSettings();
    await editSettings();
    const guest = await screen.findByRole('checkbox', { name: 'guest · br-guest.20' });
    await userEvent.click(guest);
    await userEvent.click(screen.getByRole('switch', { name: 'Перенаправлять DNS на роутер' }));
    server.use(
      http.get(DATAPLANE_ENDPOINT.networks(), () =>
        HttpResponse.json({ code: 'internal', message: 'inventory offline' }, { status: 500 })
      )
    );
    await act(async () => {
      await queryClient.invalidateQueries({ queryKey: DATAPLANE_QUERY.networks() });
    });
    expect(await screen.findByText(/Не удалось получить сети. Сохранённые имена/)).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Проверить изменения' })).toBeDisabled();
    await userEvent.click(screen.getByRole('button', { name: 'Оставить сохранённые сети' }));
    expect(screen.getByRole('switch', { name: 'Перенаправлять DNS на роутер' })).not.toBeChecked();
    expect(screen.getByRole('button', { name: 'Проверить изменения' })).toBeEnabled();
  });
});
