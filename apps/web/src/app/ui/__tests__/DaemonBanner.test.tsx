import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { renderWithQuery } from '@test/renderWithQuery';
import { server } from '@test/server';
import { act, render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { http, HttpResponse } from 'msw';
import { afterEach, describe, expect, it, vi } from 'vitest';

import { DAEMON_ENDPOINT } from '@entities/Daemon';
import { DAEMON_STATUS_FIXTURE } from '@entities/Daemon/__tests__/Daemon.fixture';
import { DAEMON_RESTART, useDaemonRestart } from '@features/Daemon/DaemonControl';

import { DaemonBanner } from '../DaemonBanner';

const UNREACHABLE = 'metabox не отвечает. Панель показывает последние загруженные данные, применять изменения нельзя.';
const RESTARTING = 'metabox перезапускается. Панель переподключится сама через несколько секунд.';
const SCHEMA = 'metabox новее панели: часть данных может не отображаться. Обновите страницу.';
const waitReal = globalThis.setTimeout;

/** Its own client instead of `renderWithQuery`: the recovery test needs a repeated status poll. */
function renderBanner() {
  const queryClient = new QueryClient({ defaultOptions: { queries: { retry: false, gcTime: 0 } } });

  render(
    <QueryClientProvider client={queryClient}>
      <DaemonBanner />
    </QueryClientProvider>
  );

  return async function refetch() {
    await act(async () => queryClient.refetchQueries());
  };
}

function serveSilence() {
  server.use(http.get(DAEMON_ENDPOINT.status(), () => new HttpResponse(null, { status: 503 })));
}

describe('DaemonBanner', () => {
  afterEach(() => {
    vi.useRealTimers();
  });

  it('asks the daemon again by the retry button', async () => {
    const asked = vi.fn<() => void>();
    const user = userEvent.setup();

    serveSilence();
    renderBanner();

    expect(await screen.findByText(UNREACHABLE)).toBeInTheDocument();

    server.use(
      http.get(DAEMON_ENDPOINT.status(), () => {
        asked();

        return HttpResponse.json(DAEMON_STATUS_FIXTURE);
      })
    );
    await user.click(screen.getByRole('button', { name: 'Повторить' }));

    await waitFor(() => {
      expect(asked).toHaveBeenCalledTimes(1);
    });
  });

  // A live region announces what was inserted into it: if it appeared together with
  // the text, a screen reader would miss the first message.
  it('reports that the daemon is not responding in a live region that was there beforehand', async () => {
    serveSilence();

    renderWithQuery(<DaemonBanner />);

    const status = screen.getByRole('status');

    expect(status).toHaveTextContent(/^$/);
    await waitFor(() => {
      expect(status).toHaveTextContent(UNREACHABLE);
    });
  });

  it('tells an unrecognized response from daemon silence', async () => {
    server.use(http.get(DAEMON_ENDPOINT.status(), () => HttpResponse.json({ unexpected: true })));

    renderWithQuery(<DaemonBanner />);

    await waitFor(() => {
      expect(screen.getByRole('status')).toHaveTextContent(SCHEMA);
    });
  });

  it('clears the live region on recovery and announces a later failure in the same region', async () => {
    serveSilence();
    const refetch = renderBanner();

    const status = screen.getByRole('status');
    await screen.findByText(UNREACHABLE);
    server.use(http.get(DAEMON_ENDPOINT.status(), () => HttpResponse.json(DAEMON_STATUS_FIXTURE)));
    await refetch();

    await waitFor(() => {
      expect(status).toHaveTextContent(/^$/);
    });
    expect(screen.getByRole('status')).toBe(status);

    serveSilence();
    await refetch();

    await waitFor(() => {
      expect(status).toHaveTextContent(UNREACHABLE);
    });
  });

  // Silence after a restart from this tab is expected: the panel already waits for the daemon.
  it('announces a restart from this tab instead of silence, without a retry', async () => {
    vi.useFakeTimers({ shouldAdvanceTime: true });
    // The daemon answers before the restart and goes silent after it.
    server.use(
      http.get(DAEMON_ENDPOINT.status(), () => HttpResponse.json(DAEMON_STATUS_FIXTURE)),
      http.post(DAEMON_ENDPOINT.restart(), () => {
        serveSilence();

        return new HttpResponse(null, { status: 202 });
      })
    );

    function Restart() {
      const restart = useDaemonRestart();

      return (
        <button
          type='button'
          onClick={() => {
            restart.mutate();
          }}
        >
          перезапуск
        </button>
      );
    }

    const user = userEvent.setup({ advanceTimers: vi.advanceTimersByTime });

    renderWithQuery(
      <>
        <DaemonBanner />
        <Restart />
      </>
    );
    await user.click(screen.getByRole('button', { name: 'перезапуск' }));
    await new Promise<void>((resolve) => {
      waitReal(resolve, 0);
    });
    await act(async () => {
      await vi.advanceTimersByTimeAsync(DAEMON_RESTART.Poll);
    });

    // The panel asks for the daemon a second after the launch.
    expect(await screen.findByText(RESTARTING)).toBeInTheDocument();
    expect(screen.queryByText(UNREACHABLE)).not.toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Повторить' })).not.toBeInTheDocument();
  });
});
