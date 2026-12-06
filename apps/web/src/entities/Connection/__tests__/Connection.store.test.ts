import { fakeEventSource } from '@test/fakeEventSource';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { RUNTIME_TOPIC } from '@shared/api';
import { MS_IN_SECOND } from '@shared/lib/time';

import { listenConnections } from '../api/Connection.api';
import type { ConnectionWire } from '../api/Connection.schema';
import { toConnectionRow } from '../model/Connection.adapter';
import { CLOSED_LIMIT, FINAL_ACTION, ROUTE_KIND, TOP_LIMIT, toRouteKind } from '../model/Connection.model';
import {
  CONNECTION_STALE_AFTER,
  ConnectionStore,
  HISTORY_STEP_SECONDS,
  HISTORY_WINDOW_POINTS,
  HISTORY_WINDOW_SECONDS,
  toHistoryTimes,
} from '../model/Connection.store';
import { CONNECTIONS_FIXTURE, makeConnectionsSnapshot } from './Connection.fixture';

describe('connections stream', () => {
  beforeEach(() => {
    vi.useFakeTimers();
    ConnectionStore.getState().reset();
  });

  afterEach(() => {
    vi.useRealTimers();
  });

  it('applies a snapshot in a batch on a timer, not on every message', async () => {
    const { source, send } = fakeEventSource();
    const unsubscribe = listenConnections(source);
    const applied = vi.fn<() => void>();
    const stop = ConnectionStore.subscribe(applied);

    send(RUNTIME_TOPIC.Connections, makeConnectionsSnapshot(3));
    send(RUNTIME_TOPIC.Connections, makeConnectionsSnapshot(4));
    send(RUNTIME_TOPIC.Connections, makeConnectionsSnapshot(5));

    expect(applied).not.toHaveBeenCalled();

    await vi.advanceTimersByTimeAsync(600);

    expect(applied).toHaveBeenCalledTimes(1);
    expect(ConnectionStore.getState().active).toHaveLength(5);

    stop();
    unsubscribe();
  });

  it('removes the handler and timer on unsubscribe', async () => {
    const fake = fakeEventSource();
    const unsubscribe = listenConnections(fake.source);

    expect(fake.count()).toBe(1);

    unsubscribe();

    expect(fake.count()).toBe(0);

    fake.send(RUNTIME_TOPIC.Connections, makeConnectionsSnapshot(2));
    await vi.advanceTimersByTimeAsync(600);

    expect(ConnectionStore.getState().active).toHaveLength(0);
  });

  it('invalidates unavailable suggestions while retaining connection history and accepts a fresh frame', async () => {
    const fake = fakeEventSource();
    const unsubscribe = listenConnections(fake.source);
    const snapshot = makeConnectionsSnapshot(3);

    fake.send(RUNTIME_TOPIC.Connections, snapshot);
    await vi.advanceTimersByTimeAsync(500);
    expect(ConnectionStore.getState().hasCurrentSnapshot).toBe(true);

    await vi.advanceTimersByTimeAsync(CONNECTION_STALE_AFTER);
    expect(ConnectionStore.getState().hasCurrentSnapshot).toBe(false);
    expect(ConnectionStore.getState().active).toHaveLength(3);

    fake.send(RUNTIME_TOPIC.Connections, snapshot);
    await vi.advanceTimersByTimeAsync(500);
    expect(ConnectionStore.getState().hasCurrentSnapshot).toBe(true);

    fake.send(RUNTIME_TOPIC.Connections, { connections: 'bad snapshot' });
    await vi.advanceTimersByTimeAsync(500);
    expect(ConnectionStore.getState().hasCurrentSnapshot).toBe(false);

    fake.send(RUNTIME_TOPIC.Connections, snapshot);
    await vi.advanceTimersByTimeAsync(500);
    unsubscribe();
    expect(ConnectionStore.getState().hasCurrentSnapshot).toBe(false);
  });

  it('updates the host of an existing connection even when its byte counters are unchanged', () => {
    const store = ConnectionStore.getState();
    const snapshot = makeConnectionsSnapshot(1);
    const first = snapshot.connections[0];

    store.apply(snapshot);
    store.apply({ ...snapshot, connections: [{ ...first, host: 'observed.example.org:443' }] });

    expect(ConnectionStore.getState().active[0].host).toBe('observed.example.org:443');
  });

  it('moves connections that vanished between snapshots to closed', async () => {
    const { source, send } = fakeEventSource();
    const unsubscribe = listenConnections(source);

    send(RUNTIME_TOPIC.Connections, makeConnectionsSnapshot(4));
    await vi.advanceTimersByTimeAsync(600);
    send(RUNTIME_TOPIC.Connections, makeConnectionsSnapshot(2));
    await vi.advanceTimersByTimeAsync(600);

    expect(ConnectionStore.getState().active).toHaveLength(2);
    expect(ConnectionStore.getState().closed).toHaveLength(2);

    unsubscribe();
  });

  it('does not accumulate closed ones indefinitely', () => {
    const store = ConnectionStore.getState();

    store.apply(makeConnectionsSnapshot(CLOSED_LIMIT + 50));
    store.apply(makeConnectionsSnapshot(0));

    expect(ConnectionStore.getState().closed).toHaveLength(CLOSED_LIMIT);
  });

  it('counts closed ones evicted by the limit', () => {
    const store = ConnectionStore.getState();

    store.apply(makeConnectionsSnapshot(CLOSED_LIMIT - 10));
    store.apply(makeConnectionsSnapshot(0));

    expect(ConnectionStore.getState().evicted).toBe(0);

    store.apply(makeConnectionsSnapshot(30));
    store.apply(makeConnectionsSnapshot(0));

    // 220 closed: 200 stay in the list, another 20 are evicted.
    expect(ConnectionStore.getState().closed).toHaveLength(CLOSED_LIMIT);
    expect(ConnectionStore.getState().evicted).toBe(20);

    store.reset();

    expect(ConnectionStore.getState().evicted).toBe(0);
  });

  it('computes the speed over the interval between snapshots, not between batch timer ticks', async () => {
    const { source, send } = fakeEventSource();
    const unsubscribe = listenConnections(source);
    const first = makeConnectionsSnapshot(1);
    const [connection] = first.connections;

    send(RUNTIME_TOPIC.Connections, first);
    await vi.advanceTimersByTimeAsync(1_900);
    send(RUNTIME_TOPIC.Connections, {
      ...first,
      connections: [{ ...connection, download: connection.download + 1_900 }],
    });
    await vi.advanceTimersByTimeAsync(100);

    expect(ConnectionStore.getState().active[0].downRate).toBe(1_000);

    unsubscribe();
  });

  it('a torn frame is skipped, the next snapshot is applied', async () => {
    const { source, send, sendRaw } = fakeEventSource();
    const unsubscribe = listenConnections(source);

    sendRaw(RUNTIME_TOPIC.Connections, '{"topic":"connections","seq":1,"data":{"connections":[{"id":"a"');
    await vi.advanceTimersByTimeAsync(600);

    expect(ConnectionStore.getState().active).toHaveLength(0);

    send(RUNTIME_TOPIC.Connections, makeConnectionsSnapshot(2));
    await vi.advanceTimersByTimeAsync(600);

    expect(ConnectionStore.getState().active).toHaveLength(2);

    unsubscribe();
  });

  it('holds a 5000-connection snapshot in one apply', async () => {
    const { source, send } = fakeEventSource();
    const unsubscribe = listenConnections(source);
    const applied = vi.fn<() => void>();
    const stop = ConnectionStore.subscribe(applied);

    send(RUNTIME_TOPIC.Connections, makeConnectionsSnapshot(5000));
    await vi.advanceTimersByTimeAsync(600);

    expect(applied).toHaveBeenCalledTimes(1);
    expect(ConnectionStore.getState().active).toHaveLength(5000);

    stop();
    unsubscribe();
  });
});

describe('row identity between snapshots', () => {
  it('an unchanged connection stays the same object: otherwise memo on the row is useless', () => {
    const store = ConnectionStore.getState();
    const snapshot = makeConnectionsSnapshot(3);

    store.apply(snapshot);

    const before = ConnectionStore.getState().active[0];

    store.apply(snapshot);

    expect(ConnectionStore.getState().active[0]).toBe(before);
  });

  it('changed traffic yields a new object', () => {
    const store = ConnectionStore.getState();
    const snapshot = makeConnectionsSnapshot(2);

    store.apply(snapshot);

    const before = ConnectionStore.getState().active[0];

    store.apply({
      ...snapshot,
      connections: snapshot.connections.map((connection: ConnectionWire, index: number) =>
        index === 0 ? { ...connection, download: connection.download + 1 } : connection
      ),
    });

    expect(ConnectionStore.getState().active[0]).not.toBe(before);
  });
});

describe('connection row', () => {
  const base = makeConnectionsSnapshot(1).connections[0];
  const NO_RATE = { down: 0, up: 0 };

  it('shows the default outbound as a config node, not an empty string', () => {
    const row = toConnectionRow({ ...base, rule: '', action: '', final: true }, NO_RATE);

    expect(row.rule).toBe('');
    expect(row.action).toBe(FINAL_ACTION);
  });

  it('a rule without conditions is not counted as the default outbound', () => {
    const row = toConnectionRow({ ...base, rule: '', action: 'route(direct)', final: false }, NO_RATE);

    expect(row.action).toBe('route(direct)');
  });

  it('reverses the chain into human reading order', () => {
    const row = toConnectionRow({ ...base, chain: ['hk-01', 'proxy'] }, NO_RATE);

    expect(row.chain).toEqual(['proxy', 'hk-01']);
  });
});

describe('snapshot rejection', () => {
  it('counts snapshots the schema did not accept and does not touch the list', () => {
    const store = ConnectionStore.getState();

    store.reset();
    store.apply(makeConnectionsSnapshot(3));
    store.apply({ connections: 'не список', upload_total: 0, download_total: 0, memory: 0 });

    expect(ConnectionStore.getState().dropped).toBe(1);
    expect(ConnectionStore.getState().active).toHaveLength(3);
  });
});

describe('summary and snapshot history', () => {
  beforeEach(() => {
    vi.useFakeTimers({ toFake: ['Date'] });
  });

  afterEach(() => {
    vi.useRealTimers();
  });

  it('writes the open connection count into a buffer that does not keep more than a minute', () => {
    const store = ConnectionStore.getState();

    store.reset();

    for (let tick = 0; tick < 2 * HISTORY_WINDOW_POINTS; tick += 1) {
      store.apply(makeConnectionsSnapshot(2));
    }

    const { history } = ConnectionStore.getState();

    expect(history.length).toBeGreaterThanOrEqual(HISTORY_WINDOW_POINTS);
    expect(history.length).toBeLessThan(2 * HISTORY_WINDOW_POINTS);
    expect(history.at(-1)).toBe(2);
  });

  it('remembers when the last history point arrived: the chart time is counted from it', () => {
    const store = ConnectionStore.getState();

    store.reset();
    vi.setSystemTime(1_000 * MS_IN_SECOND);
    store.apply(makeConnectionsSnapshot(2));

    expect(ConnectionStore.getState().historyAt).toBe(1_000 * MS_IN_SECOND);
  });

  it('seeds an empty history with the daemon minute at the seed time, and does not touch a filled one', () => {
    const store = ConnectionStore.getState();

    store.reset();
    vi.setSystemTime(2_000 * MS_IN_SECOND);
    store.seedHistory([1, 2, 3]);

    expect(ConnectionStore.getState()).toMatchObject({ history: [1, 2, 3], historyAt: 2_000 * MS_IN_SECOND });

    ConnectionStore.getState().seedHistory([9, 9]);

    expect(ConnectionStore.getState().history).toEqual([1, 2, 3]);
  });

  it('after a break in the stream starts the history anew and fills it from the daemon minute once', () => {
    const store = ConnectionStore.getState();

    store.reset();
    vi.setSystemTime(1_000 * MS_IN_SECOND);
    store.apply(makeConnectionsSnapshot(1));
    store.seedHistory([7, 7]);

    expect(ConnectionStore.getState().history).toEqual([7, 1]);

    vi.setSystemTime(1_600 * MS_IN_SECOND);
    store.apply(makeConnectionsSnapshot(4));

    expect(ConnectionStore.getState().history).toEqual([4]);

    store.seedHistory([5, 6, 8]);

    expect(ConnectionStore.getState().history).toEqual([5, 6, 4]);

    store.seedHistory([9, 9, 9]);

    expect(ConnectionStore.getState().history).toEqual([5, 6, 4]);
  });

  it('counts history point times from the last one backward with the snapshot step', () => {
    expect(toHistoryTimes(3, 10 * MS_IN_SECOND)).toEqual([
      10 - 2 * HISTORY_STEP_SECONDS,
      10 - HISTORY_STEP_SECONDS,
      10,
    ]);
  });

  it('a full history buffer starts no further right than the left edge of the window, even when a point has just arrived', () => {
    const store = ConnectionStore.getState();

    store.reset();

    for (let tick = 0; tick < 2 * HISTORY_WINDOW_POINTS; tick += 1) {
      store.apply(makeConnectionsSnapshot(1));
    }

    const arrivedAt = 100 * MS_IN_SECOND;
    const [oldest] = toHistoryTimes(ConnectionStore.getState().history.length, arrivedAt);
    const leftEdge = arrivedAt / MS_IN_SECOND - HISTORY_STEP_SECONDS - HISTORY_WINDOW_SECONDS;

    expect(oldest).toBeLessThanOrEqual(leftEdge);
  });

  it('computes the summary from the same snapshot as the list', () => {
    const store = ConnectionStore.getState();

    store.reset();
    store.apply(CONNECTIONS_FIXTURE);

    const { summary, active } = ConnectionStore.getState();
    const counted = summary.actions.reduce((sum, share) => sum + share.count, 0);

    expect(counted).toBe(active.length);
    expect(summary.sources.length).toBeGreaterThan(0);
  });

  it('takes the chain end as the summary nodes, and only for a route through a proxy', () => {
    const store = ConnectionStore.getState();

    store.reset();
    store.apply(CONNECTIONS_FIXTURE);

    const { summary, active } = ConnectionStore.getState();
    const proxied = active.filter((row) => row.action.includes('route(') && !row.action.includes('direct'));

    expect(summary.nodes.map((share) => share.key)).toEqual(
      expect.arrayContaining(proxied.map((row) => row.chain.at(-1)))
    );
    expect(summary.nodes.every((share) => share.key !== 'direct')).toBe(true);
  });

  it('puts node and device tops by volume, not by speed: otherwise rows would swap places every second', () => {
    const store = ConnectionStore.getState();

    store.reset();
    store.apply(CONNECTIONS_FIXTURE);

    const { summary } = ConnectionStore.getState();

    for (const top of [summary.nodes, summary.sources]) {
      const volumes = top.map((share) => share.volume);

      expect(volumes).toEqual([...volumes].sort((left, right) => right - left));
    }
  });

  it('counts group volume as the sum of bytes of its connections', () => {
    const store = ConnectionStore.getState();

    store.reset();
    store.apply(CONNECTIONS_FIXTURE);

    const { summary, active } = ConnectionStore.getState();
    const volumeByAction = new Map<string, number>();
    const volumeByNetwork = new Map<string, number>();
    const volumeByNode = new Map<string, number>();
    const volumeBySource = new Map<string, number>();

    for (const row of active) {
      const volume = row.download + row.upload;
      const kind = toRouteKind(row.action, row.chain);

      volumeByAction.set(kind, (volumeByAction.get(kind) ?? 0) + volume);
      volumeByNetwork.set(row.network, (volumeByNetwork.get(row.network) ?? 0) + volume);
      volumeBySource.set(row.source, (volumeBySource.get(row.source) ?? 0) + volume);

      const node = row.chain.at(-1);

      if (node !== undefined && kind === ROUTE_KIND.Proxy) {
        volumeByNode.set(node, (volumeByNode.get(node) ?? 0) + volume);
      }
    }

    for (const share of summary.actions) {
      expect(share.volume).toBe(volumeByAction.get(share.key));
    }

    for (const share of summary.networks) {
      expect(share.volume).toBe(volumeByNetwork.get(share.key));
    }

    for (const share of summary.nodes) {
      expect(share.volume).toBe(volumeByNode.get(share.key));
    }

    for (const share of summary.sources) {
      expect(share.volume).toBe(volumeBySource.get(share.key));
    }
  });

  it('keeps only the first groups in the bar summary', () => {
    const store = ConnectionStore.getState();
    const sample = CONNECTIONS_FIXTURE.connections[0];
    const many = Array.from({ length: TOP_LIMIT + 3 }, (_, index) => ({
      ...sample,
      id: `${sample.id}-${String(index)}`,
      source: `192.168.1.${String(index)}`,
    }));

    store.reset();
    store.apply({ ...CONNECTIONS_FIXTURE, connections: many });

    expect(ConnectionStore.getState().summary.sources).toHaveLength(TOP_LIMIT);
  });

  it('resets the summary and history together with the list', () => {
    const store = ConnectionStore.getState();

    store.apply(CONNECTIONS_FIXTURE);
    ConnectionStore.getState().reset();

    expect(ConnectionStore.getState().history).toEqual([]);
    expect(ConnectionStore.getState().historyAt).toBeNull();
    expect(ConnectionStore.getState().summary.actions).toEqual([]);
  });
});

describe('action tone by outbound types', () => {
  const OUTBOUND_TYPES = new Map([
    ['direct', 'shadowsocks'],
    ['proxy', 'urltest'],
    ['us-fallback', 'selector'],
  ]);

  afterEach(() => {
    ConnectionStore.getState().setOutboundTypes(new Map());
    ConnectionStore.getState().reset();
  });

  it('parses a snapshot by the map: tag `direct` of type `shadowsocks` is a proxy', () => {
    const store = ConnectionStore.getState();

    store.reset();
    store.setOutboundTypes(OUTBOUND_TYPES);
    store.apply(CONNECTIONS_FIXTURE);

    const { active } = ConnectionStore.getState();

    expect(active).toHaveLength(CONNECTIONS_FIXTURE.connections.length);
    expect(active.every((row) => row.kind === ROUTE_KIND.Proxy)).toBe(true);
  });

  it('without a map the same snapshot is read by the action string', () => {
    const store = ConnectionStore.getState();

    store.reset();
    store.apply(CONNECTIONS_FIXTURE);

    const direct = ConnectionStore.getState().active.filter((row) => row.action === 'route(direct)');

    expect(direct.length).toBeGreaterThan(0);
    expect(direct.every((row) => row.kind === ROUTE_KIND.Direct)).toBe(true);
  });

  it('a map that arrives after the snapshot recolors the rows already parsed', () => {
    const store = ConnectionStore.getState();

    store.reset();
    store.apply(CONNECTIONS_FIXTURE);

    const before = ConnectionStore.getState();
    const untouched = before.active.filter((row) => row.action !== 'route(direct)');

    store.setOutboundTypes(OUTBOUND_TYPES);

    const after = ConnectionStore.getState();
    const direct = after.active.filter((row) => row.action === 'route(direct)');

    expect(direct.length).toBeGreaterThan(0);
    expect(direct.every((row) => row.kind === ROUTE_KIND.Proxy)).toBe(true);
    for (const row of untouched) {
      expect(after.index.get(row.id)).toBe(row);
    }
    expect(after.summary.actions.find((share) => share.key === ROUTE_KIND.Direct)).toBeUndefined();
  });

  it('a list reset does not lose the map: no need to reread the config', () => {
    const store = ConnectionStore.getState();

    store.setOutboundTypes(OUTBOUND_TYPES);
    ConnectionStore.getState().reset();

    expect(ConnectionStore.getState().outboundTypes).toBe(OUTBOUND_TYPES);
  });
});
