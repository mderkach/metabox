import { QueryClientProvider } from '@tanstack/react-query';
import { worker } from '@test/browserWorker';
import { renderWithQuery } from '@test/renderWithQuery';
import { render, screen, waitFor } from '@testing-library/react';
import { http, HttpResponse } from 'msw';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { userEvent } from 'vitest/browser';

import { CONFIG_ENDPOINT } from '@entities/Config';
import { DAEMON_ENDPOINT } from '@entities/Daemon';
import {
  CLASH_CONFIGS_FIXTURE,
  DAEMON_STATUS_FIXTURE,
  SERVICE_RUNNING_FIXTURE,
} from '@entities/Daemon/__tests__/Daemon.fixture';
import { QueryClientInstance } from '@shared/api';

import { MODE_UNDO_MS } from '../api';
import { DaemonModeStore } from '../model';
import { DaemonModeSwitch } from '../ui/DaemonModeSwitch';

interface ToastOptions {
  id?: string;
  duration?: number;
  action?: { label: string; onClick: () => void };
}

const { toastSuccess, toastError, toastDismiss } = vi.hoisted(() => ({
  toastSuccess: vi.fn<(text: string, options?: ToastOptions) => void>(),
  toastError: vi.fn<(text: string) => void>(),
  toastDismiss: vi.fn<(id?: string) => void>(),
}));

vi.mock('sonner', async (importOriginal) => {
  const actual = await importOriginal<typeof import('sonner')>();

  return {
    ...actual,
    toast: {
      error: toastError,
      success: toastSuccess,
      dismiss: toastDismiss,
    },
  };
});

const ROUTED_MODE_CONFIG = JSON.stringify({
  outbounds: [
    { type: 'direct', tag: 'direct' },
    { type: 'selector', tag: 'proxy' },
  ],
  route: {
    rules: [
      { clash_mode: 'Direct', outbound: 'direct' },
      { clash_mode: 'Global', outbound: 'proxy' },
    ],
  },
});

/** A runtime that accepts only modes from its own list, like sing-box. */
function serveClash(initialMode = CLASH_CONFIGS_FIXTURE.mode) {
  let configs = { ...CLASH_CONFIGS_FIXTURE, mode: initialMode };
  const patches: unknown[] = [];

  worker.use(
    http.get(DAEMON_ENDPOINT.status(), () => HttpResponse.json(DAEMON_STATUS_FIXTURE)),
    http.get(DAEMON_ENDPOINT.service(), () => HttpResponse.json(SERVICE_RUNNING_FIXTURE)),
    http.get(CONFIG_ENDPOINT.config(), () => HttpResponse.text(ROUTED_MODE_CONFIG)),
    http.get(DAEMON_ENDPOINT.clashConfigs(), () => HttpResponse.json(configs)),
    http.patch(DAEMON_ENDPOINT.clashConfigs(), async ({ request }) => {
      const body: unknown = await request.json();
      patches.push(body);

      const mode = typeof body === 'object' && body !== null && 'mode' in body ? String(body.mode) : '';

      if (configs['mode-list'].includes(mode)) {
        configs = { ...configs, mode };
      }

      return new HttpResponse(null, { status: 204 });
    })
  );

  return patches;
}

describe('DaemonModeSwitch picked with the mouse', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    QueryClientInstance.clear();
    DaemonModeStore.getState().clearSwitched();
  });

  it('switches the mode with a runtime request and offers a 10 s undo returning the previous mode', async () => {
    const patches = serveClash('Global');
    renderWithQuery(<DaemonModeSwitch inHeader />);

    await userEvent.click(
      await screen.findByRole('combobox', { name: 'Режим маршрутизации: весь трафик через прокси «proxy»' })
    );
    await userEvent.click(await screen.findByRole('option', { name: 'весь трафик напрямую' }));

    expect(
      await screen.findByRole('combobox', { name: 'Режим маршрутизации: весь трафик напрямую' })
    ).toBeInTheDocument();
    await waitFor(() => {
      expect(patches).toEqual([{ mode: 'Direct' }]);
      expect(toastSuccess).toHaveBeenCalledOnce();
    });

    const [, options] = toastSuccess.mock.calls[0];
    expect(options?.duration).toBe(MODE_UNDO_MS);
    expect(options?.action?.label).toBe('Отменить');

    options?.action?.onClick();

    expect(
      await screen.findByRole('combobox', { name: 'Режим маршрутизации: весь трафик через прокси «proxy»' })
    ).toBeInTheDocument();
    await waitFor(() => {
      expect(patches).toEqual([{ mode: 'Direct' }, { mode: 'Global' }]);
    });
    expect(toastSuccess).toHaveBeenCalledOnce();
  });

  it('a failed switch returns the previous mode and shows a toast', async () => {
    worker.use(
      http.get(DAEMON_ENDPOINT.status(), () => HttpResponse.json(DAEMON_STATUS_FIXTURE)),
      http.get(DAEMON_ENDPOINT.service(), () => HttpResponse.json(SERVICE_RUNNING_FIXTURE)),
      http.get(CONFIG_ENDPOINT.config(), () => HttpResponse.text(ROUTED_MODE_CONFIG)),
      http.get(DAEMON_ENDPOINT.clashConfigs(), () => HttpResponse.json(CLASH_CONFIGS_FIXTURE)),
      http.patch(DAEMON_ENDPOINT.clashConfigs(), () =>
        HttpResponse.json({ code: 'runtime_unavailable', message: 'sing-box runtime unavailable' }, { status: 502 })
      )
    );
    // Toasts are shown by the app client mutation cache, the test client has none.
    render(
      <QueryClientProvider client={QueryClientInstance}>
        <DaemonModeSwitch inHeader />
      </QueryClientProvider>
    );

    await userEvent.click(await screen.findByRole('combobox', { name: 'Режим маршрутизации: по правилам' }));
    await userEvent.click(await screen.findByRole('option', { name: 'весь трафик через прокси «proxy»' }));

    expect(await screen.findByRole('combobox', { name: 'Режим маршрутизации: по правилам' })).toBeInTheDocument();
    await waitFor(() => {
      expect(toastError).toHaveBeenCalledOnce();
    });
    expect(toastSuccess).not.toHaveBeenCalled();
  });
});
