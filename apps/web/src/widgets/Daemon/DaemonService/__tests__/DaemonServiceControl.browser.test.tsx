import { worker } from '@test/browserWorker';
import { renderWithQuery } from '@test/renderWithQuery';
import { screen, waitFor } from '@testing-library/react';
import { http, HttpResponse } from 'msw';
import { describe, expect, it } from 'vitest';
import { userEvent } from 'vitest/browser';

import { DAEMON_ENDPOINT } from '@entities/Daemon';
import { SERVICE_FAILED_FIXTURE, SERVICE_RUNNING_FIXTURE } from '@entities/Daemon/__tests__/Daemon.fixture';

import { DaemonServiceControl } from '../ui/DaemonServiceControl';

function deferred(): { promise: Promise<void>; resolve: () => void } {
  let resolve!: () => void;
  const promise = new Promise<void>((done) => {
    resolve = done;
  });
  return { promise, resolve };
}

describe('DaemonServiceControl focus in a real browser', () => {
  it('keeps focus on Start while starting and after an unsuccessful start', async () => {
    const reply = deferred();
    worker.use(
      http.get(DAEMON_ENDPOINT.service(), () => HttpResponse.json(SERVICE_FAILED_FIXTURE)),
      http.post(DAEMON_ENDPOINT.serviceAction(':action'), async () => {
        await reply.promise;
        return HttpResponse.json(SERVICE_FAILED_FIXTURE);
      })
    );

    renderWithQuery(<DaemonServiceControl />);

    const start = await screen.findByRole('button', { name: 'Запустить' });
    await userEvent.click(start);

    try {
      await waitFor(() => {
        expect(start).toHaveAttribute('aria-busy', 'true');
      });
      expect(start).toHaveAttribute('aria-disabled', 'true');
      expect(start).toHaveFocus();
    } finally {
      reply.resolve();
    }

    await waitFor(() => {
      expect(start).toHaveAttribute('aria-busy', 'false');
    });
    expect(start).not.toHaveAttribute('aria-disabled', 'true');
    expect(start).toHaveFocus();
  });

  it('keeps focus on Start when the start request errors', async () => {
    const reply = deferred();
    worker.use(
      http.get(DAEMON_ENDPOINT.service(), () => HttpResponse.json(SERVICE_FAILED_FIXTURE)),
      http.post(DAEMON_ENDPOINT.serviceAction(':action'), async () => {
        await reply.promise;
        return HttpResponse.json({ code: 'service_action_failed', message: 'procd failed' }, { status: 500 });
      })
    );

    renderWithQuery(<DaemonServiceControl />);

    const start = await screen.findByRole('button', { name: 'Запустить' });
    await userEvent.click(start);

    try {
      await waitFor(() => {
        expect(start).toHaveAttribute('aria-busy', 'true');
      });
      expect(start).toHaveAttribute('aria-disabled', 'true');
      expect(start).toHaveFocus();
    } finally {
      reply.resolve();
    }

    await waitFor(() => {
      expect(start).toHaveAttribute('aria-busy', 'false');
    });
    expect(start).not.toHaveAttribute('aria-disabled', 'true');
    expect(start).toHaveFocus();
  });

  it('moves focus from Start to the card heading once the service starts', async () => {
    const reply = deferred();
    let state: typeof SERVICE_RUNNING_FIXTURE = SERVICE_FAILED_FIXTURE;
    worker.use(
      http.get(DAEMON_ENDPOINT.service(), () => HttpResponse.json(state)),
      http.post(DAEMON_ENDPOINT.serviceAction(':action'), async () => {
        await reply.promise;
        state = SERVICE_RUNNING_FIXTURE;
        return HttpResponse.json(state);
      })
    );

    renderWithQuery(<DaemonServiceControl />);

    const start = await screen.findByRole('button', { name: 'Запустить' });
    await userEvent.click(start);

    try {
      await waitFor(() => {
        expect(start).toHaveAttribute('aria-busy', 'true');
      });
      expect(start).toHaveAttribute('aria-disabled', 'true');
      expect(start).toHaveFocus();
    } finally {
      reply.resolve();
    }

    await waitFor(() => {
      expect(screen.getByRole('heading', { name: 'Ядро' })).toHaveFocus();
    });
    await waitFor(() => {
      expect(screen.getByRole('button', { name: 'Остановить' })).toBeEnabled();
    });
  });
});
