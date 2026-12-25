import { renderWithQuery } from '@test/renderWithQuery';
import { server } from '@test/server';
import { screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { http, HttpResponse } from 'msw';
import { Toaster } from 'sonner';
import { afterEach, expect, it, vi } from 'vitest';

import { ConfigDocumentStore, selectConfigCurrent } from '@entities/Config';
import { configHandlers } from '@entities/Config/__tests__/Config.handlers';
import { DAEMON_ENDPOINT } from '@entities/Daemon';
import { DAEMON_STATUS_FIXTURE } from '@entities/Daemon/__tests__/Daemon.fixture';
import { PROXY_ENDPOINT } from '@entities/Proxy';
import { CLASH_DELAY_FIXTURE, CLASH_PROXIES_FIXTURE } from '@entities/Proxy/__tests__/Proxy.fixture';
import { createStatefulProxyHandlers } from '@entities/Proxy/__tests__/Proxy.handlers';
import {
  OutboundMetadataEditSchema,
  type OutboundMetadataEditWire,
  type OutboundsWire,
} from '@shared/api/daemon.generated';

import { ProxiesPage } from '../ui/ProxiesPage';

const SERVER = 'sub-eu/eu-reality';
const MISSING = 'old-lab';
const TARGET = 'sub-nl/nl-xhttp';
const UNUSED_FIXTURE: OutboundsWire = { [MISSING]: { label: 'Лаборатория', norm_ms: 180, unused: true } };

function serveMetadata(initial: OutboundsWire = {}, failTag?: string) {
  const writes: { tag: string; entry: OutboundMetadataEditWire }[] = [];
  const entries = new Map(Object.entries(initial));

  server.use(...configHandlers, ...createStatefulProxyHandlers(undefined, undefined, initial));
  server.use(
    http.get(DAEMON_ENDPOINT.status(), () => HttpResponse.json(DAEMON_STATUS_FIXTURE)),
    http.get(PROXY_ENDPOINT.outbounds(), () => HttpResponse.json(Object.fromEntries(entries))),
    http.put(`${PROXY_ENDPOINT.outbounds()}/:tag`, async ({ request }) => {
      const tag = decodeURIComponent(new URL(request.url).pathname.split('/').at(-1) ?? '');
      const entry = OutboundMetadataEditSchema.parse(await request.json());
      writes.push({ tag, entry });
      if (tag === failTag) return HttpResponse.json({ code: 'internal' }, { status: 500 });

      if (entry.label === undefined && entry.norm_ms === undefined) {
        entries.delete(tag);
      } else {
        entries.set(tag, { ...entry, ...(!Object.hasOwn(CLASH_PROXIES_FIXTURE.proxies, tag) ? { unused: true } : {}) });
      }

      return HttpResponse.json(Object.fromEntries(entries));
    })
  );

  return writes;
}

afterEach(() => {
  ConfigDocumentStore.getState().reset();
  vi.restoreAllMocks();
});

it('edits one group label in place and returns focus to the pencil on Escape', async () => {
  const writes = serveMetadata();
  const user = userEvent.setup();
  renderWithQuery(<ProxiesPage />);

  const pencil = await screen.findByRole('button', { name: 'Имя: proxy' });
  await user.click(pencil);
  const field = screen.getByRole('textbox', { name: 'Своё имя' });
  expect(field).toHaveFocus();
  expect(screen.queryByRole('textbox', { name: 'Обычная задержка, мс' })).not.toBeInTheDocument();

  await user.type(field, 'Временное имя');
  await user.keyboard('{Escape}');
  expect(screen.queryByRole('textbox', { name: 'Своё имя' })).not.toBeInTheDocument();
  expect(pencil).toHaveFocus();
  expect(writes).toEqual([]);
});

it('edits the server label independently and keeps the current delay visible', async () => {
  serveMetadata();
  const sample = { at: CLASH_DELAY_FIXTURE.time, delay_ms: CLASH_DELAY_FIXTURE.delay };
  server.use(
    http.get(PROXY_ENDPOINT.latency(), () =>
      HttpResponse.json({
        servers: [
          {
            tag: SERVER,
            current: sample,
            usual_ms: sample.delay_ms,
            computed_usual_ms: sample.delay_ms,
            recent: [sample],
            hourly: [],
            level: 'within_norm',
            origin: 'computed',
          },
        ],
      })
    )
  );
  const user = userEvent.setup();
  renderWithQuery(<ProxiesPage />);

  const pencil = await screen.findByRole('button', { name: `Имя: ${SERVER}` });
  const group = within(await screen.findByRole('group', { name: 'proxy' }));
  const delayText = `${String(sample.delay_ms)} мс`;
  expect(await group.findByText(delayText, { selector: 'data' })).toBeVisible();
  await user.click(pencil);

  expect(group.getByRole('textbox', { name: 'Своё имя' })).toHaveFocus();
  const norm = group.getByRole('textbox', { name: `Норма задержки: ${SERVER}` });
  expect(norm).toHaveAttribute('readonly');
  expect(group.getByText(delayText, { selector: 'data' })).toBeVisible();

  await user.click(group.getByRole('button', { name: `Изменить норму задержки: ${SERVER}` }));
  expect(norm).toHaveFocus();
  await user.clear(norm);
  await user.type(norm, '1.5');
  expect(group.getByRole('alert')).toHaveTextContent('Введите целое число');
  await user.keyboard('{Escape}');
  expect(norm).toHaveAttribute('readonly');
  expect(group.getByRole('button', { name: `Изменить норму задержки: ${SERVER}` })).toHaveFocus();
});

it('saves a label through the daemon without changing the config draft or the core', async () => {
  const writes = serveMetadata();
  const service = vi.fn<() => void>();
  const apply = vi.fn<() => void>();
  server.use(
    http.post('/api/apply', () => {
      apply();

      return new HttpResponse(null, { status: 500 });
    }),
    http.post('/api/service/:action', () => {
      service();

      return new HttpResponse(null, { status: 500 });
    })
  );
  const user = userEvent.setup();
  renderWithQuery(<ProxiesPage />);

  await user.click(await screen.findByRole('button', { name: 'Имя: proxy' }));
  await user.type(screen.getByRole('textbox', { name: 'Своё имя' }), 'Европа');
  const currentBefore = selectConfigCurrent(ConfigDocumentStore.getState());
  await user.click(screen.getByRole('button', { name: 'Сохранить' }));

  const heading = await screen.findByRole('heading', { name: /Европа\s*proxy/ });
  expect(within(heading).getByText('proxy')).toHaveClass('font-mono');
  expect(writes).toEqual([{ tag: 'proxy', entry: { label: 'Европа' } }]);
  expect(selectConfigCurrent(ConfigDocumentStore.getState())).toBe(currentBefore);
  expect(service).not.toHaveBeenCalled();
  expect(apply).not.toHaveBeenCalled();
  expect(await screen.findByText('Теперь proxy называется «Европа». Применять ничего не нужно.')).toBeInTheDocument();
  expect(screen.getByRole('button', { name: 'Имя: proxy' })).toHaveFocus();
});

it('clears a label and retains the manual norm for an encoded server tag', async () => {
  const writes = serveMetadata({ [SERVER]: { label: 'Основной сервер', norm_ms: 500 } });
  const user = userEvent.setup();
  renderWithQuery(<ProxiesPage />);

  await user.click(await screen.findByRole('button', { name: `Имя: ${SERVER}` }));
  const group = within(screen.getByRole('group', { name: 'proxy' }));
  await user.clear(group.getByRole('textbox', { name: 'Своё имя' }));
  await user.click(group.getByRole('button', { name: 'Сохранить' }));

  await waitFor(() => {
    expect(group.queryByText('Основной сервер')).not.toBeInTheDocument();
  });
  expect(group.getByRole('textbox', { name: `Норма задержки: ${SERVER}` })).toHaveValue('500');
  expect(writes).toEqual([{ tag: SERVER, entry: { norm_ms: 500 } }]);
});

it('does not label an old manual norm as computed while refreshed history is pending', async () => {
  serveMetadata({ [SERVER]: { norm_ms: 500 } });
  let release = () => {};
  const ready = new Promise<void>((resolve) => {
    release = resolve;
  });
  const refreshStarted = vi.fn<() => void>();
  let rounds = 0;
  server.use(
    http.get(PROXY_ENDPOINT.latency(), async () => {
      rounds++;
      if (rounds > 1) {
        refreshStarted();
        await ready;
      }

      return HttpResponse.json({
        servers: [
          {
            tag: SERVER,
            usual_ms: 500,
            recent: [],
            hourly: [],
            level: 'no_measurement',
            origin: 'computed',
          },
        ],
      });
    })
  );

  const user = userEvent.setup();
  renderWithQuery(<ProxiesPage />);

  try {
    const reset = await screen.findByRole('button', { name: `Вернуть авто: ${SERVER}` });
    const group = within(screen.getByRole('group', { name: 'proxy' }));
    const norm = group.getByRole('textbox', { name: `Норма задержки: ${SERVER}` });
    expect(norm).toHaveValue('500');
    await user.click(reset);

    await waitFor(() => {
      expect(refreshStarted).toHaveBeenCalled();
    });
    expect(norm).toHaveValue('');
    expect(norm).toHaveAttribute('placeholder', 'Нет данных');
  } finally {
    release();
  }
});

it('does not save or reset a manual norm when the edited field is empty', async () => {
  const writes = serveMetadata({ [SERVER]: { norm_ms: 500 } });
  const user = userEvent.setup();
  renderWithQuery(<ProxiesPage />);

  await user.click(await screen.findByRole('button', { name: `Изменить норму задержки: ${SERVER}` }));
  const input = screen.getByRole('textbox', { name: `Норма задержки: ${SERVER}` });
  await user.clear(input);
  await user.keyboard('{Enter}');
  expect(await screen.findByRole('alert')).toHaveTextContent('Введите целое число');
  await user.click(screen.getByRole('button', { name: `Сохранить норму задержки: ${SERVER}` }));
  expect(writes).toEqual([]);
  expect(screen.getByRole('button', { name: `Вернуть авто: ${SERVER}` })).toBeVisible();
  await user.keyboard('{Escape}');
  expect(input).toHaveValue('500');
});

it('reads the latest server name before clearing its manual norm', async () => {
  const writes = serveMetadata({ [SERVER]: { label: 'Старое имя', norm_ms: 500 } });
  const user = userEvent.setup();
  renderWithQuery(<ProxiesPage />);

  const reset = await screen.findByRole('button', { name: `Вернуть авто: ${SERVER}` });
  server.use(
    http.get(PROXY_ENDPOINT.outbounds(), () => HttpResponse.json({ [SERVER]: { label: 'Новое имя', norm_ms: 500 } }))
  );
  await user.click(reset);

  await waitFor(() => {
    expect(writes).toEqual([{ tag: SERVER, entry: { label: 'Новое имя' } }]);
  });
  expect(await screen.findByText('Новое имя')).toBeVisible();
});

it('lists unused tags apart and preserves object key names', async () => {
  serveMetadata({
    ...UNUSED_FIXTURE,
    ['__proto__']: { label: 'Особый тег', unused: true },
    constructor: { label: 'Другой тег', unused: true },
  });
  const user = userEvent.setup();
  renderWithQuery(<ProxiesPage />);

  const sourcesTab = await screen.findByRole('tab', { name: /Источники и подписки.*3/ });
  await user.click(sourcesTab);

  expect(await screen.findByRole('heading', { name: 'Имена без выхода' })).toBeVisible();
  expect(screen.getByText('Лаборатория')).toBeVisible();
  expect(screen.getByText('__proto__')).toBeVisible();
  expect(screen.getByText('constructor')).toBeVisible();
});

it('moves unused metadata to a subscription server before clearing its old tag', async () => {
  const writes = serveMetadata(UNUSED_FIXTURE);
  const user = userEvent.setup();
  renderWithQuery(<ProxiesPage />);

  await user.click(await screen.findByRole('tab', { name: /Источники и подписки/ }));
  await user.selectOptions(await screen.findByRole('combobox', { name: `Куда перенести ${MISSING}` }), TARGET);
  await user.click(screen.getByRole('button', { name: `Перенести настройки для ${MISSING}` }));

  await waitFor(() => {
    expect(screen.queryByRole('heading', { name: 'Имена без выхода' })).not.toBeInTheDocument();
  });
  expect(writes).toEqual([
    { tag: TARGET, entry: { label: 'Лаборатория', norm_ms: 180 } },
    { tag: MISSING, entry: {} },
  ]);
});

it('asks before overwrite and keeps the source if removing it fails', async () => {
  const writes = serveMetadata({ ...UNUSED_FIXTURE, [TARGET]: { label: 'Текущее' } }, MISSING);
  const user = userEvent.setup();
  renderWithQuery(<ProxiesPage />);

  await user.click(await screen.findByRole('tab', { name: /Источники и подписки/ }));
  await user.selectOptions(await screen.findByRole('combobox', { name: `Куда перенести ${MISSING}` }), TARGET);
  await user.click(screen.getByRole('button', { name: `Перенести настройки для ${MISSING}` }));
  const dialog = within(await screen.findByRole('alertdialog', { name: `Заменить настройки для ${TARGET}?` }));
  expect(writes).toEqual([]);
  await user.click(dialog.getByRole('button', { name: 'Заменить и перенести' }));

  expect(await screen.findByText('Настройки скопированы. Удалить исходную запись не удалось.')).toBeVisible();
  expect(screen.getByRole('heading', { name: 'Имена без выхода' })).toBeVisible();
  expect(writes.map(({ tag }) => tag)).toEqual([TARGET, MISSING]);
});

it('deletes unused metadata and can restore it from the toast', async () => {
  const writes = serveMetadata(UNUSED_FIXTURE);
  const user = userEvent.setup();
  renderWithQuery(
    <>
      <ProxiesPage />
      <Toaster />
    </>
  );

  await user.click(await screen.findByRole('tab', { name: /Источники и подписки/ }));
  await user.click(await screen.findByRole('button', { name: `Удалить настройки для ${MISSING}` }));
  await waitFor(() => {
    expect(screen.queryByRole('heading', { name: 'Имена без выхода' })).not.toBeInTheDocument();
  });
  const undo = await screen.findByRole('button', { name: 'Отменить' });
  undo.focus();
  await user.keyboard('{Enter}');

  expect(await screen.findByRole('heading', { name: 'Имена без выхода' })).toBeVisible();
  expect(writes).toEqual([
    { tag: MISSING, entry: {} },
    { tag: MISSING, entry: { label: 'Лаборатория', norm_ms: 180 } },
  ]);
});

function findRowByNormField(tag: string): HTMLElement {
  const field = screen.getByRole('textbox', { name: `Норма задержки: ${tag}` });
  const row = screen.getAllByRole('listitem').findLast((item) => item.contains(field));
  if (row === undefined) throw new Error(`Missing row for ${tag}`);

  return row;
}

function queryRowSlot(row: HTMLElement, slot: string): HTMLElement | null {
  // oxlint-disable-next-line testing-library/no-node-access -- decorative meter slots have no accessible role.
  return row.querySelector(`[data-slot="${slot}"]`);
}

it('shows tags without editing buttons when metadata endpoints are unavailable', async () => {
  serveMetadata();
  server.use(http.get(PROXY_ENDPOINT.outbounds(), () => new HttpResponse(null, { status: 404 })));
  renderWithQuery(<ProxiesPage />);

  expect(await screen.findByRole('heading', { name: 'proxy' })).toBeVisible();
  expect(screen.queryByRole('button', { name: /^Имя:/ })).not.toBeInTheDocument();
  expect(screen.queryByRole('heading', { name: 'Имена без выхода' })).not.toBeInTheDocument();
});

it('clears the norm immediately when a raw sample has no hourly median', async () => {
  const writes = serveMetadata({
    [SERVER]: { label: 'Новый сервер', norm_ms: 470 },
    [TARGET]: { label: 'Резерв', norm_ms: 360 },
  });
  const apply = vi.fn<() => void>();
  let releaseRefetch = () => {};
  const refetchGate = new Promise<void>((resolve) => {
    releaseRefetch = resolve;
  });
  const refetchStarted = vi.fn<() => void>();
  let holdRefetch = false;
  const rawSample = { at: CLASH_DELAY_FIXTURE.time, delay_ms: 240 };

  server.use(
    http.post('/api/apply', () => {
      apply();
      return new HttpResponse(null, { status: 500 });
    }),
    http.get(PROXY_ENDPOINT.proxies(), () =>
      HttpResponse.json({
        proxies: {
          proxy: { name: 'proxy', type: 'Selector', udp: true, history: [], all: [SERVER, TARGET], now: SERVER },
          [SERVER]: { name: SERVER, type: 'VLESS', udp: true, history: [{ time: rawSample.at, delay: 240 }] },
          [TARGET]: { name: TARGET, type: 'VLESS', udp: true, history: [{ time: rawSample.at, delay: 120 }] },
        },
      })
    ),
    http.get(PROXY_ENDPOINT.latency(), async () => {
      if (holdRefetch) {
        refetchStarted();
        await refetchGate;
      }

      const hasManual = writes.length === 0;
      return HttpResponse.json({
        servers: [
          {
            tag: SERVER,
            usual_ms: hasManual ? 470 : undefined,
            origin: hasManual ? 'manual' : 'computed',
            current: rawSample,
            recent: [rawSample],
            hourly: [],
            level: 'within_norm',
          },
          {
            tag: TARGET,
            usual_ms: 360,
            origin: 'manual',
            current: { at: rawSample.at, delay_ms: 120 },
            recent: [{ at: rawSample.at, delay_ms: 120 }],
            hourly: [],
            level: 'within_norm',
          },
        ],
      });
    })
  );

  const user = userEvent.setup();
  renderWithQuery(<ProxiesPage />);

  try {
    const reset = await screen.findByRole('button', { name: `Вернуть авто: ${SERVER}` });
    const row = findRowByNormField(SERVER);
    const input = screen.getByRole('textbox', { name: `Норма задержки: ${SERVER}` });

    await waitFor(() => {
      expect(queryRowSlot(row, 'proxy-node-norm-marker')).toHaveAttribute('data-value', '470');
    });
    expect(within(row).getByText('240 мс', { selector: 'data' })).toBeVisible();

    holdRefetch = true;
    await user.click(reset);

    await waitFor(() => {
      expect(refetchStarted).toHaveBeenCalled();
    });
    expect(writes).toEqual([{ tag: SERVER, entry: { label: 'Новый сервер' } }]);
    expect(input).toHaveValue('');
    expect(input).toHaveAttribute('placeholder', 'Нет данных');
    expect(queryRowSlot(row, 'proxy-node-norm-marker')).toBeNull();
    expect(queryRowSlot(row, 'proxy-node-meter')).toHaveAttribute('data-state', 'unknown');
    expect(within(row).getByText('240 мс', { selector: 'data' })).toBeVisible();
    expect(within(row).getByText('Новый сервер')).toBeVisible();
    expect(screen.getByRole('textbox', { name: `Норма задержки: ${TARGET}` })).toHaveValue('360');

    releaseRefetch();
    await waitFor(() => {
      expect(queryRowSlot(row, 'proxy-node-meter')).toHaveAttribute('data-state', 'unknown');
    });
    expect(input).toHaveValue('');
    expect(apply).not.toHaveBeenCalled();
  } finally {
    releaseRefetch();
  }
});

it('updates the chart from current automatic data while refetch waits and preserves no-answer status', async () => {
  const writes = serveMetadata({
    [SERVER]: { label: 'Гавань', norm_ms: 10_000 },
    [TARGET]: { label: 'Резерв', norm_ms: 360 },
  });
  let releaseRefetch = () => {};
  const refetchGate = new Promise<void>((resolve) => {
    releaseRefetch = resolve;
  });
  const refetchStarted = vi.fn<() => void>();
  let holdRefetch = false;
  const sample = { at: CLASH_DELAY_FIXTURE.time, delay_ms: 240 };

  server.use(
    http.get(PROXY_ENDPOINT.proxies(), () =>
      HttpResponse.json({
        proxies: {
          proxy: { name: 'proxy', type: 'Selector', udp: true, history: [], all: [SERVER, TARGET], now: SERVER },
          [SERVER]: { name: SERVER, type: 'VLESS', udp: true, history: [{ time: sample.at, delay: 240 }] },
          [TARGET]: { name: TARGET, type: 'VLESS', udp: true, history: [{ time: sample.at, delay: 65_535 }] },
        },
      })
    ),
    http.get(PROXY_ENDPOINT.latency(), async () => {
      if (holdRefetch) {
        refetchStarted();
        await refetchGate;
      }

      const serverReset = writes.some((write) => write.tag === SERVER && write.entry.norm_ms === undefined);
      const targetReset = writes.some((write) => write.tag === TARGET && write.entry.norm_ms === undefined);
      const primaryNorm = serverReset ? 180 : 10_000;

      return HttpResponse.json({
        servers: [
          {
            tag: SERVER,
            computed_usual_ms: 180,
            usual_ms: primaryNorm,
            origin: serverReset ? 'computed' : 'manual',
            current: sample,
            recent: [sample, sample, sample],
            hourly: [{ hour: sample.at, delay_ms: 180 }],
            level: sample.delay_ms > primaryNorm ? 'above_norm' : 'within_norm',
          },
          {
            tag: TARGET,
            usual_ms: targetReset ? undefined : 360,
            origin: 'manual',
            current: { at: sample.at },
            recent: [{ at: sample.at }],
            hourly: [],
            level: 'no_answer',
          },
        ],
      });
    })
  );

  const user = userEvent.setup();
  renderWithQuery(<ProxiesPage />);

  try {
    const primaryReset = await screen.findByRole('button', { name: `Вернуть авто: ${SERVER}` });
    const primaryRow = findRowByNormField(SERVER);
    const peerRow = findRowByNormField(TARGET);

    await waitFor(() => {
      expect(queryRowSlot(primaryRow, 'proxy-node-meter')).toHaveAttribute('data-state', 'fast');
    });
    expect(queryRowSlot(primaryRow, 'proxy-node-norm-marker')).toHaveAttribute('data-value', '10000');
    expect(within(primaryRow).queryByText('Выше нормы')).not.toBeInTheDocument();
    expect(queryRowSlot(peerRow, 'proxy-node-meter')).toHaveAttribute('data-state', 'failed');
    expect(queryRowSlot(peerRow, 'proxy-node-meter-fill')).toBeNull();
    expect(within(peerRow).getByText('не ответил')).toBeVisible();

    holdRefetch = true;
    await user.click(primaryReset);

    await waitFor(() => {
      expect(refetchStarted).toHaveBeenCalled();
    });
    expect(screen.getByRole('textbox', { name: `Норма задержки: ${SERVER}` })).toHaveValue('180');
    expect(queryRowSlot(primaryRow, 'proxy-node-norm-marker')).toHaveAttribute('data-value', '180');
    expect(queryRowSlot(primaryRow, 'proxy-node-meter')).toHaveAttribute('data-state', 'unknown');
    expect(within(primaryRow).queryByText('Выше нормы')).not.toBeInTheDocument();
    expect(queryRowSlot(peerRow, 'proxy-node-meter')).toHaveAttribute('data-state', 'failed');
    expect(within(peerRow).getByText('не ответил')).toBeVisible();

    holdRefetch = false;
    releaseRefetch();

    expect(await within(primaryRow).findByText('Выше нормы')).toBeVisible();
    expect(queryRowSlot(primaryRow, 'proxy-node-meter')).toHaveAttribute('data-state', 'slow');

    await user.click(screen.getByRole('button', { name: `Вернуть авто: ${TARGET}` }));
    await waitFor(() => {
      expect(screen.getByRole('textbox', { name: `Норма задержки: ${TARGET}` })).toHaveValue('');
    });
    expect(writes.at(-1)).toEqual({ tag: TARGET, entry: { label: 'Резерв' } });
    expect(queryRowSlot(peerRow, 'proxy-node-meter')).toHaveAttribute('data-state', 'failed');
    expect(queryRowSlot(peerRow, 'proxy-node-meter-fill')).toBeNull();
    expect(within(peerRow).getByText('не ответил')).toBeVisible();
  } finally {
    releaseRefetch();
  }
});
