import { QueryClientProvider } from '@tanstack/react-query';
import { server } from '@test/server';
import { act, renderHook } from '@testing-library/react';
import i18next from 'i18next';
import { http, HttpResponse } from 'msw';
import type { ReactNode } from 'react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { DAEMON_ENDPOINT, DAEMON_RESTART, getDaemonStatusOptions } from '@entities/Daemon';
import { DAEMON_STATUS_FIXTURE } from '@entities/Daemon/__tests__/Daemon.fixture';
import { UPDATE_ENDPOINT } from '@entities/Update';
import { API_FAILURE, ApiError, QueryClientInstance } from '@shared/api';
import type { UpdatesWire } from '@shared/api/daemon.generated';

import { useStartPanelUpdateOnline } from '../api/UpdateSystem.api';
import { UPDATE_SYSTEM_NS } from '../i18n/UpdateSystem.namespace.generated';
import { formatUpdateInstallError } from '../lib/UpdateSystem.error';
import { setPanelReloadHandler } from '../lib/UpdateSystem.reload';

// Captured before the fake clock replaces it: msw responses arrive on the real one.
const realSetTimeout = globalThis.setTimeout;

const BASE_UPDATES: UpdatesWire = {
  enabled: false,
  route: { mode: 'direct' },
  channel: 'testing',
  feed_configured: true,
  package_manager_available: true,
  installed_metabox: '0.1.0',
  installed_core: '1.14.10-extended-2.7.6',
  pinned_core: '1.14.10-extended-2.7.6',
};

function AppQuery({ children }: { children: ReactNode }) {
  return <QueryClientProvider client={QueryClientInstance}>{children}</QueryClientProvider>;
}

async function nextPoll() {
  await act(async () => {
    await vi.advanceTimersByTimeAsync(DAEMON_RESTART.Poll);
    await new Promise((resolve) => {
      realSetTimeout(resolve, 0);
    });
  });
}

describe('UpdateSystem.error', () => {
  afterEach(async () => {
    await i18next.changeLanguage('ru');
  });

  it('formats Russian 507 insufficient_space without tautology and respects i18next.language', async () => {
    const err = new ApiError(API_FAILURE.Response, 'not enough space', {
      status: 507,
      code: 'insufficient_space',
      details: { resource: 'tmp', needed_bytes: 52_428_800, available_bytes: 16_777_216 },
    });

    await i18next.changeLanguage('ru');
    const ruT = i18next.getFixedT('ru', UPDATE_SYSTEM_NS);
    expect(formatUpdateInstallError(err, ruT)).toBe(
      `Недостаточно места в /tmp: нужно 50.0\u00a0МБ (${(52_428_800).toLocaleString('ru')} Б), доступно 16.0\u00a0МБ (${(16_777_216).toLocaleString('ru')} Б).`
    );

    await i18next.changeLanguage('en');
    const enT = i18next.getFixedT('en', UPDATE_SYSTEM_NS);
    expect(formatUpdateInstallError(err, enT)).toBe(
      `Not enough /tmp space: need 50.0\u00a0MB (${(52_428_800).toLocaleString('en')} bytes), available 16.0\u00a0MB (${(16_777_216).toLocaleString('en')} bytes).`
    );
  });
});

describe('UpdateSystem.api early exit', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    QueryClientInstance.clear();
  });

  afterEach(() => {
    vi.useRealTimers();
  });

  it('stops waiting on the first poll when self_update leaves applying before daemon restart', async () => {
    const reloadSpy = vi.fn<() => void>();
    const restoreReload = setPanelReloadHandler(reloadSpy);
    let updatesPolls = 0;

    server.use(
      http.get(DAEMON_ENDPOINT.status(), () => HttpResponse.json(DAEMON_STATUS_FIXTURE)),
      http.post(UPDATE_ENDPOINT.panel(), () =>
        HttpResponse.json(
          {
            phase: 'applying',
            target_version: '0.2.0',
            previous_version: '0.1.0',
            started_at: 1_760_000_000,
          },
          { status: 202 }
        )
      ),
      http.get(UPDATE_ENDPOINT.updates(), () => {
        updatesPolls += 1;
        return HttpResponse.json({
          ...BASE_UPDATES,
          self_update: {
            phase: 'rolled_back',
            target_version: '0.2.0',
            previous_version: '0.1.0',
            started_at: 1_760_000_000,
            finished_at: 1_760_000_001,
            reason: 'apk add failed: unsatisfiable constraints',
          },
        });
      })
    );

    try {
      await QueryClientInstance.query(getDaemonStatusOptions());
      vi.useFakeTimers({ toFake: ['setTimeout', 'Date'] });

      const { result } = renderHook(() => useStartPanelUpdateOnline(), { wrapper: AppQuery });
      let mutationPromise!: Promise<unknown>;

      act(() => {
        mutationPromise = result.current.mutateAsync({}).catch((error: unknown) => error);
      });

      await act(async () => {
        await new Promise((resolve) => {
          realSetTimeout(resolve, 0);
        });
      });

      await nextPoll();

      const rejection = await mutationPromise;

      expect(updatesPolls).toBe(1);
      expect(reloadSpy).not.toHaveBeenCalled();
      expect(rejection).toEqual(new Error('apk add failed: unsatisfiable constraints'));
    } finally {
      restoreReload();
    }
  });

  it('falls back to the shared panel failure message when early error has no reason', async () => {
    const reloadSpy = vi.fn<() => void>();
    const restoreReload = setPanelReloadHandler(reloadSpy);

    server.use(
      http.get(DAEMON_ENDPOINT.status(), () => HttpResponse.json(DAEMON_STATUS_FIXTURE)),
      http.post(UPDATE_ENDPOINT.panel(), () =>
        HttpResponse.json(
          {
            phase: 'applying',
            target_version: '0.2.0',
            previous_version: '0.1.0',
            started_at: 1_760_000_000,
          },
          { status: 202 }
        )
      ),
      http.get(UPDATE_ENDPOINT.updates(), () =>
        HttpResponse.json({
          ...BASE_UPDATES,
          self_update: {
            phase: 'failed',
            target_version: '0.2.0',
            previous_version: '0.1.0',
            started_at: 1_760_000_000,
            finished_at: 1_760_000_001,
            reason: '',
          },
        })
      )
    );

    try {
      await QueryClientInstance.query(getDaemonStatusOptions());
      vi.useFakeTimers({ toFake: ['setTimeout', 'Date'] });

      const { result } = renderHook(() => useStartPanelUpdateOnline(), { wrapper: AppQuery });
      let mutationPromise!: Promise<unknown>;

      act(() => {
        mutationPromise = result.current.mutateAsync({}).catch((error: unknown) => error);
      });

      await act(async () => {
        await new Promise((resolve) => {
          realSetTimeout(resolve, 0);
        });
      });

      await nextPoll();

      const rejection = await mutationPromise;

      expect(reloadSpy).not.toHaveBeenCalled();
      expect(rejection).toEqual(new Error(i18next.t('toast.updates.panel.failed', { ns: 'shared' })));
    } finally {
      restoreReload();
    }
  });

  it('resolves without reload when self_update reaches confirmed on the same instance', async () => {
    const reloadSpy = vi.fn<() => void>();
    const restoreReload = setPanelReloadHandler(reloadSpy);
    const panelResponse = {
      phase: 'applying',
      target_version: '0.2.0',
      previous_version: '0.1.0',
      started_at: 1_760_000_000,
    };

    server.use(
      http.get(DAEMON_ENDPOINT.status(), () => HttpResponse.json(DAEMON_STATUS_FIXTURE)),
      http.post(UPDATE_ENDPOINT.panel(), () => HttpResponse.json(panelResponse, { status: 202 })),
      http.get(UPDATE_ENDPOINT.updates(), () =>
        HttpResponse.json({
          ...BASE_UPDATES,
          self_update: {
            phase: 'confirmed',
            target_version: '0.2.0',
            previous_version: '0.1.0',
            started_at: 1_760_000_000,
            finished_at: 1_760_000_001,
          },
        })
      )
    );

    try {
      await QueryClientInstance.query(getDaemonStatusOptions());
      vi.useFakeTimers({ toFake: ['setTimeout', 'Date'] });

      const { result } = renderHook(() => useStartPanelUpdateOnline(), { wrapper: AppQuery });
      let mutationPromise!: Promise<unknown>;

      act(() => {
        mutationPromise = result.current.mutateAsync({});
      });

      await act(async () => {
        await new Promise((resolve) => {
          realSetTimeout(resolve, 0);
        });
      });

      await nextPoll();

      const outcome = await mutationPromise;

      expect(reloadSpy).not.toHaveBeenCalled();
      expect(outcome).toEqual(panelResponse);
    } finally {
      restoreReload();
    }
  });

  it('reloads the panel and resolves when a new daemon instance answers', async () => {
    const reloadSpy = vi.fn<() => void>();
    const restoreReload = setPanelReloadHandler(reloadSpy);
    let instance = DAEMON_STATUS_FIXTURE.instance;
    const panelResponse = {
      phase: 'applying',
      target_version: '0.2.0',
      previous_version: '0.1.0',
      started_at: 1_760_000_000,
    };

    server.use(
      http.get(DAEMON_ENDPOINT.status(), () => HttpResponse.json({ ...DAEMON_STATUS_FIXTURE, instance })),
      http.post(UPDATE_ENDPOINT.panel(), () => {
        instance = 'new-daemon-instance';
        return HttpResponse.json(panelResponse, { status: 202 });
      }),
      http.get(UPDATE_ENDPOINT.updates(), () => HttpResponse.json(BASE_UPDATES))
    );

    try {
      await QueryClientInstance.query(getDaemonStatusOptions());
      vi.useFakeTimers({ toFake: ['setTimeout', 'Date'] });

      const { result } = renderHook(() => useStartPanelUpdateOnline(), { wrapper: AppQuery });
      let mutationPromise!: Promise<unknown>;

      act(() => {
        mutationPromise = result.current.mutateAsync({});
      });

      await act(async () => {
        await new Promise((resolve) => {
          realSetTimeout(resolve, 0);
        });
      });

      await nextPoll();

      const outcome = await mutationPromise;

      expect(reloadSpy).toHaveBeenCalledTimes(1);
      expect(outcome).toEqual(panelResponse);
    } finally {
      restoreReload();
    }
  });

  it('rejects without reload when waiting for a new instance times out', async () => {
    const reloadSpy = vi.fn<() => void>();
    const restoreReload = setPanelReloadHandler(reloadSpy);

    server.use(
      http.get(DAEMON_ENDPOINT.status(), () => HttpResponse.json(DAEMON_STATUS_FIXTURE)),
      http.post(UPDATE_ENDPOINT.panel(), () =>
        HttpResponse.json(
          {
            phase: 'applying',
            target_version: '0.2.0',
            previous_version: '0.1.0',
            started_at: 1_760_000_000,
          },
          { status: 202 }
        )
      ),
      http.get(UPDATE_ENDPOINT.updates(), () =>
        HttpResponse.json({
          ...BASE_UPDATES,
          self_update: {
            phase: 'applying',
            target_version: '0.2.0',
            previous_version: '0.1.0',
            started_at: 1_760_000_000,
          },
        })
      )
    );

    try {
      await QueryClientInstance.query(getDaemonStatusOptions());
      vi.useFakeTimers({ toFake: ['setTimeout', 'Date'] });

      const { result } = renderHook(() => useStartPanelUpdateOnline(), { wrapper: AppQuery });
      let mutationPromise!: Promise<unknown>;

      act(() => {
        mutationPromise = result.current.mutateAsync({}).catch((error: unknown) => error);
      });

      await act(async () => {
        await new Promise((resolve) => {
          realSetTimeout(resolve, 0);
        });
      });

      const pollCount = DAEMON_RESTART.Timeout / DAEMON_RESTART.Poll;
      for (let i = 0; i < pollCount; i += 1) {
        await nextPoll();
      }

      const rejection = await mutationPromise;

      expect(reloadSpy).not.toHaveBeenCalled();
      expect(rejection).toEqual(new Error(i18next.t('toast.daemon.restart.stalled', { ns: 'shared' })));
    } finally {
      restoreReload();
    }
  });
});
