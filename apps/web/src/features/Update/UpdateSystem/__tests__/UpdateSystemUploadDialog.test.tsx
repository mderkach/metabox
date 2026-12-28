import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { server } from '@test/server';
import { render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { http, HttpResponse } from 'msw';
import { useState } from 'react';
import { afterEach, describe, expect, it, vi } from 'vitest';

import { DAEMON_ENDPOINT } from '@entities/Daemon';
import { DAEMON_STATUS_FIXTURE } from '@entities/Daemon/__tests__/Daemon.fixture';
import { UPDATE_ENDPOINT } from '@entities/Update';

import { setPanelReloadHandler } from '../lib/UpdateSystem.reload';
import { UpdateSystemUploadDialog } from '../ui/UpdateSystemUploadDialog';

function UploadDialogHarness({
  disabled = false,
  installedVersion = 'v0.1.0',
  architectures = ['aarch64_cortex-a53'],
}: {
  disabled?: boolean;
  installedVersion?: string;
  architectures?: readonly string[];
}) {
  const [open, setOpen] = useState(true);
  const [client] = useState(
    () =>
      new QueryClient({
        defaultOptions: { queries: { retry: false }, mutations: { retry: false } },
      })
  );

  return (
    <QueryClientProvider client={client}>
      <button
        type='button'
        onClick={() => {
          setOpen(true);
        }}
      >
        Reopen upload
      </button>
      <UpdateSystemUploadDialog
        open={open}
        onOpenChange={setOpen}
        disabled={disabled}
        installedVersion={installedVersion}
        architectures={architectures}
      />
    </QueryClientProvider>
  );
}

describe('UpdateSystemUploadDialog', () => {
  afterEach(() => {
    vi.restoreAllMocks();
  });

  it('validates file selection, clears selected files, and resets state on close', async () => {
    const user = userEvent.setup();
    render(<UploadDialogHarness />);

    const submit = screen.getByRole('button', { name: 'Установить .apk' });
    expect(submit).toBeDisabled();
    expect(screen.getByText('0.1.0')).toBeInTheDocument();
    expect(screen.getByText('aarch64_cortex-a53')).toBeInTheDocument();

    const fileInput = screen.getByLabelText('Файл пакета (.apk)');
    await user.upload(fileInput, new File(['pkg-bytes'], 'metaboxd-0.2.0.apk', { type: 'application/octet-stream' }));
    expect(screen.getByText('metaboxd-0.2.0.apk')).toBeInTheDocument();
    expect(submit).toBeEnabled();

    await user.click(screen.getByRole('button', { name: 'Сбросить' }));
    expect(screen.queryByText('metaboxd-0.2.0.apk')).not.toBeInTheDocument();
    expect(submit).toBeDisabled();

    await user.upload(fileInput, new File(['pkg-bytes'], 'metaboxd-0.2.0.apk', { type: 'application/octet-stream' }));
    await user.click(screen.getByRole('button', { name: 'Отмена' }));
    await waitFor(() => {
      expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
    });

    await user.click(screen.getByRole('button', { name: 'Reopen upload' }));
    expect(await screen.findByRole('dialog')).toBeInTheDocument();
    expect(screen.queryByText('metaboxd-0.2.0.apk')).not.toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Установить .apk' })).toBeDisabled();
  });

  it('prevents closing and shows status while an upload is pending', async () => {
    const user = userEvent.setup();
    let releaseUpload!: () => void;
    const pendingUpload = new Promise<void>((resolve) => {
      releaseUpload = resolve;
    });

    server.use(
      http.get(DAEMON_ENDPOINT.status(), () => HttpResponse.json(DAEMON_STATUS_FIXTURE)),
      http.post(UPDATE_ENDPOINT.panel(), async () => {
        await pendingUpload;
        return HttpResponse.json({ code: 'internal', message: 'aborted' }, { status: 500 });
      })
    );

    render(<UploadDialogHarness />);

    await user.upload(
      screen.getByLabelText('Файл пакета (.apk)'),
      new File(['pkg-bytes'], 'metaboxd-0.2.0.apk', { type: 'application/octet-stream' })
    );
    await user.click(screen.getByRole('button', { name: 'Установить .apk' }));

    expect(await screen.findByRole('status')).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Загружаю и устанавливаю…' })).toBeDisabled();
    expect(screen.getByRole('button', { name: 'Отмена' })).toBeDisabled();

    await user.keyboard('{Escape}');
    expect(screen.getByRole('dialog')).toBeInTheDocument();

    releaseUpload();
    expect(await screen.findByRole('alert')).toBeInTheDocument();
  });

  it('recovers from 409 rollback_package_unavailable by attaching previous.apk without opt-in', async () => {
    const user = userEvent.setup();
    const reloadSpy = vi.fn<() => void>();
    const restoreReload = setPanelReloadHandler(reloadSpy);
    let instance = DAEMON_STATUS_FIXTURE.instance;
    let attempt = 0;

    server.use(
      http.get(DAEMON_ENDPOINT.status(), () => HttpResponse.json({ ...DAEMON_STATUS_FIXTURE, instance })),
      http.post(UPDATE_ENDPOINT.panel(), async ({ request }) => {
        attempt += 1;
        if (attempt === 1) {
          return HttpResponse.json(
            { code: 'rollback_package_unavailable', message: 'previous apk missing' },
            { status: 409 }
          );
        }
        const contentType = request.headers.get('content-type') ?? '';
        const body = await request.text();
        expect(contentType).toContain('multipart/form-data');
        expect(body).toContain('name="previous"');
        expect(body).toContain('metaboxd-0.1.0.apk');
        instance = 'restarted-instance';
        return HttpResponse.json(
          { phase: 'applying', target_version: '0.2.0', previous_version: '0.1.0', started_at: 1_760_000_000 },
          { status: 202 }
        );
      })
    );

    try {
      render(<UploadDialogHarness />);

      await user.upload(
        screen.getByLabelText('Файл пакета (.apk)'),
        new File(['pkg-bytes'], 'metaboxd-0.2.0.apk', { type: 'application/octet-stream' })
      );
      await user.click(screen.getByRole('button', { name: 'Установить .apk' }));

      const optIn = await screen.findByRole('checkbox', { name: 'Продолжить без автоматического отката' });
      expect(optIn).toHaveFocus();
      expect(screen.getByRole('button', { name: 'Установить .apk' })).toBeDisabled();

      const previousInput = screen.getByLabelText('Текущий .apk для отката (необязательно)');
      await user.upload(
        previousInput,
        new File(['prev-bytes'], 'metaboxd-0.1.0.apk', { type: 'application/octet-stream' })
      );
      expect(screen.getByText('metaboxd-0.1.0.apk')).toBeInTheDocument();
      expect(screen.getByRole('button', { name: 'Установить .apk' })).toBeEnabled();

      await user.click(screen.getByRole('button', { name: 'Установить .apk' }));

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

  it('resets allow_without_rollback consent when the selected package file is replaced', async () => {
    const user = userEvent.setup();
    const reloadSpy = vi.fn<() => void>();
    const restoreReload = setPanelReloadHandler(reloadSpy);
    let instance = DAEMON_STATUS_FIXTURE.instance;
    const seenAllowWithoutRollback: (string | null)[] = [];

    server.use(
      http.get(DAEMON_ENDPOINT.status(), () => HttpResponse.json({ ...DAEMON_STATUS_FIXTURE, instance })),
      http.post(UPDATE_ENDPOINT.panel(), ({ request }) => {
        const url = new URL(request.url);
        seenAllowWithoutRollback.push(url.searchParams.get('allow_without_rollback'));

        if (seenAllowWithoutRollback.length === 1) {
          return HttpResponse.json(
            { code: 'rollback_package_unavailable', message: 'previous apk missing' },
            { status: 409 }
          );
        }

        instance = 'restarted-after-replace';
        return HttpResponse.json(
          { phase: 'applying', target_version: '0.2.1', previous_version: '0.1.0', started_at: 1_760_000_000 },
          { status: 202 }
        );
      })
    );

    try {
      render(<UploadDialogHarness />);

      const fileInput = screen.getByLabelText('Файл пакета (.apk)');
      await user.upload(fileInput, new File(['pkg-a'], 'metaboxd-0.2.0.apk', { type: 'application/octet-stream' }));
      await user.click(screen.getByRole('button', { name: 'Установить .apk' }));

      const optIn = await screen.findByRole('checkbox', { name: 'Продолжить без автоматического отката' });
      await user.click(optIn);
      expect(optIn).toBeChecked();

      await user.upload(fileInput, new File(['pkg-b'], 'metaboxd-0.2.1.apk', { type: 'application/octet-stream' }));
      expect(screen.queryByRole('checkbox', { name: 'Продолжить без автоматического отката' })).not.toBeInTheDocument();

      await user.click(screen.getByRole('button', { name: 'Установить .apk' }));

      await waitFor(
        () => {
          expect(reloadSpy).toHaveBeenCalledTimes(1);
        },
        { timeout: 5000 }
      );
      expect(seenAllowWithoutRollback).toEqual([null, null]);
    } finally {
      restoreReload();
    }
  });
});
