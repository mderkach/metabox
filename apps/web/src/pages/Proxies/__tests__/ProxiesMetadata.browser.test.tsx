import { worker } from '@test/browserWorker';
import { renderWithQuery } from '@test/renderWithQuery';
import { screen, waitFor, within } from '@testing-library/react';
import { http, HttpResponse } from 'msw';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { page, userEvent } from 'vitest/browser';

import { ConfigDocumentStore } from '@entities/Config';
import { configHandlers } from '@entities/Config/__tests__/Config.handlers';
import { DAEMON_ENDPOINT } from '@entities/Daemon';
import { DAEMON_STATUS_FIXTURE } from '@entities/Daemon/__tests__/Daemon.fixture';
import { PROXY_ENDPOINT } from '@entities/Proxy';
import { OutboundMetadataEditSchema, type OutboundMetadataEditWire } from '@shared/api/daemon.generated';

import { ProxiesPage } from '../ui/ProxiesPage';

const GROUP = 'test-selector';
const PRIMARY = 'subscription/edge';
const PEER = 'peer';
const UNMEASURED = 'unmeasured';
const PRIMARY_LABEL = 'Harbor';
const PEER_LABEL = 'Backup';
const UNMEASURED_LABEL = 'New server';
const COMPUTED = 180;
const MANUAL_MAX = 10_000;
const PEER_MANUAL = 360;
const UNMEASURED_MANUAL = 470;
const DESKTOP_READING_BREAKPOINT = 1101;
const GEOMETRY_TOLERANCE_PX = 0.5;
const AT = '2026-11-22T17:01:00Z';
const PRIMARY_DELAY = 240;
const NO_ANSWER = 65_535;

function findRow(tag: string): HTMLElement {
  const input = screen.getByRole('textbox', { name: `Норма задержки: ${tag}` });
  const item = screen.getAllByRole('listitem').findLast((candidate) => candidate.contains(input));
  // oxlint-disable-next-line testing-library/no-node-access -- row grid container sits inside the server listitem.
  const row = item?.querySelector<HTMLElement>('[data-slot="proxy-node-row"]');

  if (row === null || row === undefined) throw new Error(`Missing proxy row for ${tag}`);
  return row;
}

function findSlot(row: HTMLElement, slot: string): HTMLElement {
  // oxlint-disable-next-line testing-library/no-node-access -- layout slots have no separate accessible role.
  const element = row.querySelector<HTMLElement>(`[data-slot="proxy-node-${slot}"]`);
  if (element === null) throw new Error(`Missing proxy-node-${slot}`);
  return element;
}

function measureRowGeometry(tag: string, action: HTMLElement, width: number) {
  const row = findRow(tag);
  const group = screen.getByRole('group', { name: GROUP });
  expect(document.documentElement.scrollWidth).toBeLessThanOrEqual(width);
  expect(row.scrollWidth - row.clientWidth).toBe(0);

  const origin = row.getBoundingClientRect();
  const groupRect = group.getBoundingClientRect();
  const controls: Record<string, HTMLElement> = {
    field: screen.getByRole('textbox', { name: `Норма задержки: ${tag}` }),
    actionSlot: action,
    normColumn: findSlot(row, 'norm'),
    identityColumn: findSlot(row, 'identity'),
    delayColumn: findSlot(row, 'delay'),
    ...(width >= DESKTOP_READING_BREAKPOINT ? { readingColumn: findSlot(row, 'reading') } : {}),
    statusColumn: findSlot(row, 'status'),
    adjacentRow: findRow(PEER),
  };

  const positions = Object.fromEntries(
    Object.entries(controls).map(([name, control]) => {
      const box = control.getBoundingClientRect();
      expect(box.left).toBeGreaterThanOrEqual(0);
      expect(box.right).toBeLessThanOrEqual(width + GEOMETRY_TOLERANCE_PX);

      return [
        name,
        {
          x: Math.round(box.left - origin.left),
          y: Math.round(box.top - origin.top),
          width: Math.round(box.width),
          height: Math.round(box.height),
        },
      ];
    })
  );

  return {
    row: {
      x: Math.round(origin.left - groupRect.left),
      y: Math.round(origin.top - groupRect.top),
      width: Math.round(origin.width),
      height: Math.round(origin.height),
    },
    positions,
  };
}

function serveProxyNormMocks() {
  const writes: { tag: string; entry: OutboundMetadataEditWire }[] = [];
  const applyCalls = vi.fn<() => void>();
  const entries = new Map<string, OutboundMetadataEditWire>([
    [PRIMARY, { label: PRIMARY_LABEL }],
    [PEER, { label: PEER_LABEL, norm_ms: PEER_MANUAL }],
    [UNMEASURED, { label: UNMEASURED_LABEL, norm_ms: UNMEASURED_MANUAL }],
  ]);
  const norms = new Map<string, number>([
    [PEER, PEER_MANUAL],
    [UNMEASURED, UNMEASURED_MANUAL],
  ]);
  const reading = { at: AT, delay_ms: PRIMARY_DELAY };

  worker.use(
    ...configHandlers,
    http.get(DAEMON_ENDPOINT.status(), () => HttpResponse.json(DAEMON_STATUS_FIXTURE)),
    http.get(PROXY_ENDPOINT.providers(), () => HttpResponse.json({ providers: {} })),
    http.post('/api/apply', () => {
      applyCalls();
      return new HttpResponse(null, { status: 500 });
    }),
    http.get(PROXY_ENDPOINT.proxies(), () =>
      HttpResponse.json({
        proxies: {
          [GROUP]: {
            name: GROUP,
            type: 'Selector',
            udp: true,
            history: [],
            all: [PRIMARY, PEER, UNMEASURED],
            now: PRIMARY,
          },
          [PRIMARY]: { name: PRIMARY, type: 'VLESS', udp: true, history: [{ time: AT, delay: PRIMARY_DELAY }] },
          [PEER]: { name: PEER, type: 'VLESS', udp: true, history: [{ time: AT, delay: NO_ANSWER }] },
          [UNMEASURED]: { name: UNMEASURED, type: 'VLESS', udp: true, history: [] },
        },
      })
    ),
    http.get(PROXY_ENDPOINT.outbounds(), () => HttpResponse.json(Object.fromEntries(entries))),
    http.put(`${PROXY_ENDPOINT.outbounds()}/:tag`, async ({ request }) => {
      const tag = decodeURIComponent(new URL(request.url).pathname.slice(`${PROXY_ENDPOINT.outbounds()}/`.length));
      const entry = OutboundMetadataEditSchema.parse(await request.json());
      writes.push({ tag, entry });
      entries.set(tag, entry);
      if (entry.norm_ms !== undefined) norms.set(tag, entry.norm_ms);
      else norms.delete(tag);

      return HttpResponse.json(Object.fromEntries(entries));
    }),
    http.get(PROXY_ENDPOINT.latency(), () => {
      const primaryNorm = norms.get(PRIMARY) ?? COMPUTED;

      return HttpResponse.json({
        servers: [
          {
            tag: PRIMARY,
            computed_usual_ms: COMPUTED,
            usual_ms: primaryNorm,
            origin: norms.has(PRIMARY) ? 'manual' : 'computed',
            current: reading,
            recent: [reading, reading, reading],
            hourly: [{ hour: AT, delay_ms: COMPUTED }],
            level: PRIMARY_DELAY > primaryNorm ? 'above_norm' : 'within_norm',
          },
          {
            tag: PEER,
            usual_ms: norms.get(PEER),
            origin: 'manual',
            current: { at: AT },
            recent: [{ at: AT }],
            hourly: [],
            level: 'no_answer',
          },
          {
            tag: UNMEASURED,
            usual_ms: norms.get(UNMEASURED),
            origin: norms.has(UNMEASURED) ? 'manual' : 'computed',
            recent: [],
            hourly: [],
            level: 'no_measurement',
          },
        ],
      });
    })
  );

  return { writes, applyCalls };
}

describe('proxy norm inline layout across responsive breakpoints', () => {
  afterEach(() => {
    ConfigDocumentStore.getState().reset();
    document.documentElement.classList.remove('dark');
  });

  it.each([
    { width: 320, height: 812, theme: 'dark' },
    { width: 375, height: 812, theme: 'light' },
    { width: 901, height: 1080, theme: 'dark' },
    { width: 1101, height: 1080, theme: 'light' },
    { width: 2213, height: 1080, theme: 'dark' },
    { width: 2711, height: 1080, theme: 'light' },
  ] as const)('keeps the row and controls fixed at $width px ($theme)', async ({ width, height, theme }) => {
    await page.viewport(width, height);
    document.documentElement.classList.toggle('dark', theme === 'dark');
    const { writes, applyCalls } = serveProxyNormMocks();

    const { unmount } = renderWithQuery(<ProxiesPage />);

    const input = await screen.findByRole('textbox', { name: `Норма задержки: ${PRIMARY}` });
    await waitFor(() => {
      expect(input).toHaveValue(String(COMPUTED));
    });
    await document.fonts.ready;

    const editButton = () => screen.getByRole('button', { name: `Изменить норму задержки: ${PRIMARY}` });
    const saveButton = () => screen.getByRole('button', { name: `Сохранить норму задержки: ${PRIMARY}` });
    const resetButton = () => screen.getByRole('button', { name: `Вернуть авто: ${PRIMARY}` });
    const row = findRow(PRIMARY);
    const atRest = measureRowGeometry(PRIMARY, editButton(), width);

    expect(input).toHaveAttribute('readonly');
    editButton().focus();
    await userEvent.keyboard('{Enter}');
    expect(input).not.toHaveAttribute('readonly');
    expect(input).toHaveFocus();
    expect(measureRowGeometry(PRIMARY, saveButton(), width)).toEqual(atRest);

    await userEvent.fill(input, String(MANUAL_MAX));
    await userEvent.keyboard('{Escape}');
    expect(editButton()).toHaveFocus();
    expect(input).toHaveValue(String(COMPUTED));
    expect(measureRowGeometry(PRIMARY, editButton(), width)).toEqual(atRest);
    expect(writes).toEqual([]);

    await userEvent.click(input);
    expect(input).not.toHaveAttribute('readonly');
    await userEvent.fill(input, String(MANUAL_MAX));
    expect(measureRowGeometry(PRIMARY, saveButton(), width)).toEqual(atRest);
    await userEvent.keyboard('{Enter}');

    await waitFor(() => {
      expect(writes).toEqual([{ tag: PRIMARY, entry: { label: PRIMARY_LABEL, norm_ms: MANUAL_MAX } }]);
      expect(within(row).getByText('Своя норма')).toBeVisible();
      expect(resetButton()).toHaveAttribute('tabindex', '0');
    });
    expect(editButton()).toHaveFocus();
    expect(input).toHaveAttribute('readonly');
    expect(input).toHaveValue(String(MANUAL_MAX));
    expect(measureRowGeometry(PRIMARY, editButton(), width)).toEqual(atRest);

    await userEvent.tab();
    expect(resetButton()).toHaveFocus();
    await userEvent.keyboard('{Enter}');

    await waitFor(() => {
      expect(writes.at(-1)).toEqual({ tag: PRIMARY, entry: { label: PRIMARY_LABEL } });
    });
    await waitFor(() => {
      expect(input).toHaveValue(String(COMPUTED));
    });
    expect(editButton()).toHaveFocus();
    expect(within(row).getByText(PRIMARY_LABEL)).toBeVisible();
    expect(screen.getByRole('textbox', { name: `Норма задержки: ${PEER}` })).toHaveValue(String(PEER_MANUAL));
    expect(measureRowGeometry(PRIMARY, editButton(), width)).toEqual(atRest);

    const unmeasuredInput = screen.getByRole('textbox', { name: `Норма задержки: ${UNMEASURED}` });
    const unmeasuredEdit = () => screen.getByRole('button', { name: `Изменить норму задержки: ${UNMEASURED}` });
    const unmeasuredReset = screen.getByRole('button', { name: `Вернуть авто: ${UNMEASURED}` });
    expect(unmeasuredInput).toHaveValue(String(UNMEASURED_MANUAL));
    const beforeReset = measureRowGeometry(UNMEASURED, unmeasuredEdit(), width);

    unmeasuredReset.focus();
    await userEvent.keyboard('{Enter}');
    await waitFor(() => {
      expect(unmeasuredInput).toHaveValue('');
    });
    expect(writes.at(-1)).toEqual({ tag: UNMEASURED, entry: { label: UNMEASURED_LABEL } });
    expect(unmeasuredInput).toHaveAttribute('placeholder', 'Нет данных');
    expect(unmeasuredEdit()).toHaveFocus();
    expect(measureRowGeometry(UNMEASURED, unmeasuredEdit(), width)).toEqual(beforeReset);
    expect(applyCalls).not.toHaveBeenCalled();
    unmount();
  });

  it.each([
    { width: 320, theme: 'light' },
    { width: 375, theme: 'dark' },
  ] as const)(
    'keeps proxy group controls aligned while editing a label at $width px in $theme',
    async ({ width, theme }) => {
      await page.viewport(width, 812);
      document.documentElement.classList.toggle('dark', theme === 'dark');
      const { writes } = serveProxyNormMocks();

      const { unmount } = renderWithQuery(<ProxiesPage />);
      const edit = await screen.findByRole('button', { name: `Имя: ${GROUP}` });
      await document.fonts.ready;

      const group = screen.getByRole('group', { name: GROUP });
      const measureControls = () => {
        expect(document.documentElement.scrollWidth).toBeLessThanOrEqual(width);
        expect(group.scrollWidth - group.clientWidth).toBe(0);
        const origin = group.getBoundingClientRect();
        const heading = within(group).getByRole('heading', { name: GROUP });
        const editBtn = screen.getByRole('button', { name: `Имя: ${GROUP}` });
        const testBtn = within(group).getByRole('button', { name: /Проверить/ });

        return [heading, editBtn, testBtn].map((control) => {
          const box = control.getBoundingClientRect();
          expect(box.left).toBeGreaterThanOrEqual(0);
          expect(box.right).toBeLessThanOrEqual(width + GEOMETRY_TOLERANCE_PX);
          return {
            x: Math.round(box.left - origin.left),
            y: Math.round(box.top - origin.top),
            width: Math.round(box.width),
            height: Math.round(box.height),
          };
        });
      };

      edit.scrollIntoView({ block: 'nearest' });
      const atRest = measureControls();

      edit.focus();
      await userEvent.keyboard('{Enter}');
      const field = screen.getByRole('textbox', { name: 'Своё имя' });
      expect(field).toHaveFocus();
      expect(measureControls()).toEqual(atRest);
      expect(ConfigDocumentStore.getState().draft).toBeNull();

      await userEvent.keyboard('{Escape}');
      await waitFor(() => {
        expect(screen.queryByRole('textbox', { name: 'Своё имя' })).not.toBeInTheDocument();
      });
      expect(screen.getByRole('button', { name: `Имя: ${GROUP}` })).toHaveFocus();
      expect(measureControls()).toEqual(atRest);
      expect(writes).toEqual([]);

      unmount();
    }
  );
});
