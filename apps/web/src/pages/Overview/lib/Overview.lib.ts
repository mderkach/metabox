import type { LinkProps } from '@tanstack/react-router';
import { useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react';
import { useTranslation } from 'react-i18next';

import {
  ConnectionState,
  ConnectionStore,
  HISTORY_WINDOW_POINTS,
  useConnectionCounts,
  type ConnectionRow,
  type ConnectionTotals,
} from '@entities/Connection';
import {
  RuntimeState,
  TRAFFIC_WINDOW_POINTS,
  RuntimeStore,
  SERVICE_STATUS,
  toConfirmedStatus,
  useDaemonReachable,
  useServiceState,
  useTrafficHistory,
  useTrafficNow,
  type SystemStat,
  type TrafficSample,
  type UplinkRate,
} from '@entities/Daemon';
import { LATENCY_LEVEL, type ProxyRuntime, type ServerLatencies } from '@entities/Proxy';
import { useDaemonRestarting } from '@features/Daemon/DaemonControl';
import { SHARED_NS } from '@shared/i18n';
import { MS_IN_SECOND } from '@shared/lib/time';

import { OVERVIEW_NS } from '../i18n/Overview.namespace.generated';
import type { OverviewLinks } from '../model/Overview.links';

/**
 * How many seconds without a frame count as a drop. The stream runs once a second, but
 * a collapsed tab delivers frames in bursts — the threshold has a margin.
 */
const STALE_SECONDS = 8;
const STALE_AFTER = STALE_SECONDS * MS_IN_SECOND;
const MIN_CHART_SAMPLES = 2;

/** How often freshness is rechecked: without a tick nobody would notice a frozen stream. */
const TICK_SECONDS = 3;
const FRESHNESS_TICK = TICK_SECONDS * MS_IN_SECOND;

/** Why core data is missing: the service is confirmed stopped, or the core sends nothing past the drop threshold. */
export const CORE_GAP = {
  Stopped: 'stopped',
  Silent: 'silent',
} as const;

export type CoreGap = (typeof CORE_GAP)[keyof typeof CORE_GAP];

export interface OverviewRuntime {
  traffic: TrafficSample[];
  now: TrafficSample;
  peakDown: number;
  peakUp: number;
  memory: number;
  totals: ConnectionTotals;
  /** Device readings; `null` means no snapshot has arrived yet. */
  system: SystemStat | null;
  uplink: UplinkRate;
  /** The Connections list snapshot once it belongs to the current core run and is fresh. */
  connections: readonly ConnectionRow[] | null;
  /** Number of open connections over a minute. */
  history: number[];
  /** When the last `history` point was received: the chart time is counted from it. */
  historyAt: number | null;
  /** Peak of open connections over the visible minute. */
  historyPeak: number;
  counts: { active: number; closed: number };
  /** Runtime frames are arriving right now. */
  live: boolean;
  /** No frame of the current core run has arrived yet: the screen shows waiting, not zeros. */
  awaiting: boolean;
  /** Device snapshots are arriving right now: the daemon sends them even without sing-box. */
  daemonLive: boolean;
  reachable: boolean;
  /** The drop threshold has passed since the screen opened or the core started, and there is still no first traffic frame. */
  overdue: boolean;
  /** When the last traffic frame of the current core run arrived, epoch milliseconds. */
  sampledAt: number | null;
  /** When the last traffic point was received: the chart time is counted from it. */
  trafficAt: number | null;
  trafficChartAvailable: boolean;
  /** No connection snapshot yet: counters show loading, not zero. */
  connectionsAwaiting: boolean;
  /** Traffic from the core will not arrive or is not current: its blocks say why instead of loading or showing old numbers. */
  coreGap: CoreGap | null;
  /** The same for the connection snapshot, which the core sends apart from traffic. */
  connectionsGap: CoreGap | 'offline' | null;
  /** The core was started from a confirmed stop and its first frame has not arrived yet. */
  starting: boolean;
  /** The daemon confirmed that the core service is not running. */
  stopped: boolean;
  startedAt: number | null;
}

function toCoreGap(stopped: boolean, silent: boolean): CoreGap | null {
  if (stopped) {
    return CORE_GAP.Stopped;
  }

  return silent ? CORE_GAP.Silent : null;
}

/** A frame from before the last start describes the previous run, not the current one. */
function sinceStart(at: number | null, startedAt: number | null): number | null {
  return at !== null && (startedAt === null || at >= startedAt) ? at : null;
}

function isFresh(at: number | null, checkedAt: number): boolean {
  return at !== null && Math.max(checkedAt, at) - at < STALE_AFTER;
}

/**
 * Overview screen data from two runtime streams. Built by a hook rather than
 * per-site selectors: there are about ten panels on the screen, and each one's own subscription
 * would spread their renders across different frames of the same snapshot.
 */
export function useOverviewRuntime(): OverviewRuntime {
  const traffic = RuntimeState.use.traffic();
  const now = useTrafficNow();
  const memory = RuntimeState.use.memoryNow();
  const sampledAt = RuntimeState.use.sampledAt();
  const trafficAt = RuntimeState.use.trafficAt();
  const system = RuntimeState.use.system();
  const systemAt = RuntimeState.use.systemAt();
  const uplink = RuntimeState.use.uplink();
  const totals = ConnectionState.use.totals();
  const active = ConnectionState.use.active();
  const history = ConnectionState.use.history();
  const historyAt = ConnectionState.use.historyAt();
  const counts = useConnectionCounts();
  const connectionsAt = ConnectionState.use.sampledAt();
  const service = useServiceState();
  const reachable = useDaemonReachable();
  const trafficHistory = useTrafficHistory();
  const recent = trafficHistory.data?.recent;
  const connectionCounts = trafficHistory.data?.connections;

  // The minute charts open with what the daemon accumulated, not empty: the panel
  // is not always open, and the stream knows only what happened while the tab was open.
  useEffect(
    function seedMinuteCharts() {
      if (recent !== undefined) {
        RuntimeStore.getState().seedTraffic(recent);
      }

      if (connectionCounts !== undefined) {
        ConnectionStore.getState().seedHistory(connectionCounts);
      }
    },
    [recent, connectionCounts]
  );

  // A stream drop does not report itself: frames just stop arriving, and
  // without its own tick the screen would stay forever in the last "live" state.
  const [checkedAt, setCheckedAt] = useState(() => Date.now());
  const [openedAt] = useState(() => Date.now());

  useEffect(function watchFreshness() {
    const timer = setInterval(function checkFreshness() {
      setCheckedAt(Date.now());
    }, FRESHNESS_TICK);

    return function stopFreshness() {
      clearInterval(timer);
    };
  }, []);

  // The buffer is longer than the window by the points past the left edge: the minute peak counts only the visible ones.
  const peaks = useMemo(() => {
    const visible = traffic.slice(-TRAFFIC_WINDOW_POINTS);

    return {
      down: visible.reduce((max, sample) => Math.max(max, sample.down), 0),
      up: visible.reduce((max, sample) => Math.max(max, sample.up), 0),
    };
  }, [traffic]);
  const historyPeak = useMemo(() => Math.max(0, ...history.slice(-HISTORY_WINDOW_POINTS)), [history]);
  const status = service.data === undefined ? null : toConfirmedStatus(service.data);
  const lastStatus = useRef(status);
  const [startedAt, setStartedAt] = useState<number | null>(null);

  // Before paint: otherwise the first render after a start would show the previous run's frames as current.
  useLayoutEffect(
    function markStart() {
      if (status === null) {
        return;
      }

      // Only a confirmed stop followed by a confirmed run is a start: the first read and an unread state are not.
      if (status === SERVICE_STATUS.Running && lastStatus.current !== null && lastStatus.current !== status) {
        setStartedAt(Date.now());
      }

      lastStatus.current = status;
    },
    [status]
  );

  const frameAt = sinceStart(sampledAt, startedAt);
  const snapshotAt = sinceStart(connectionsAt, startedAt);
  const waitedForFirstFrame = checkedAt - (startedAt ?? openedAt) >= STALE_AFTER;
  const overdue = frameAt === null && waitedForFirstFrame;
  // With the daemon unreachable its last service state is not current either: the verdict ignores it too.
  const stopped = reachable && status !== null && status !== SERVICE_STATUS.Running;
  const daemonLive = isFresh(systemAt, checkedAt);
  const live = isFresh(frameAt, checkedAt);
  // Silence after frames is the core's only while the daemon still sends its own snapshots;
  // otherwise the link to the daemon is lost, and the screen keeps the last numbers.
  const coreGap = toCoreGap(stopped, overdue || (frameAt !== null && !live && daemonLive));
  const snapshotMissing = snapshotAt === null ? waitedForFirstFrame : !isFresh(snapshotAt, checkedAt);
  const connectionLinkLost = !reachable || (snapshotMissing && frameAt !== null && !live && !daemonLive && !stopped);
  const connectionsGap = connectionLinkLost ? 'offline' : toCoreGap(stopped, snapshotMissing);

  return {
    traffic,
    now,
    peakDown: peaks.down,
    peakUp: peaks.up,
    memory: coreGap === null ? memory : 0,
    totals,
    system,
    uplink,
    connections: connectionsGap === null && snapshotAt !== null ? active : null,
    history,
    historyAt,
    historyPeak,
    counts,
    live,
    awaiting: frameAt === null,
    daemonLive,
    reachable,
    overdue,
    sampledAt: frameAt,
    trafficAt,
    trafficChartAvailable:
      reachable &&
      status === SERVICE_STATUS.Running &&
      coreGap === null &&
      isFresh(sinceStart(trafficAt, startedAt), checkedAt) &&
      traffic.length >= MIN_CHART_SAMPLES &&
      traffic.some((point) => point.up > 0 || point.down > 0),
    connectionsAwaiting: snapshotAt === null,
    coreGap,
    connectionsGap,
    starting: startedAt !== null && frameAt === null && !overdue,
    stopped,
    startedAt,
  };
}

/** Above this the board already throttles. */
export const HOT_CELSIUS = 85;
const WARM_CELSIUS = 70;

export const VERDICT_TONE = {
  Ok: 'ok',
  /** The panel is waiting for data or reconnecting: this says nothing about the router itself. */
  Idle: 'idle',
  Warn: 'warn',
  Bad: 'bad',
} as const;

export type VerdictTone = (typeof VERDICT_TONE)[keyof typeof VERDICT_TONE];

export interface Verdict {
  tone: VerdictTone;
  title: string;
  hint: string;
  /** Where to go to investigate; `null` means nowhere to investigate or no need to. */
  action: { to: LinkProps['to']; label: string } | null;
}

/**
 * The answer to the question the screen is opened for: is everything fine. Assembled
 * from signals the screen already shows — it has no source of its own.
 *
 * Order matters: first what makes the other numbers unreliable. A lost
 * panel-to-daemon link gets a neutral tone: the router may be working
 * fine meanwhile. Alarm only for what the daemon confirmed: the service is stopped or
 * the daemon sends device snapshots but there is no traffic from sing-box.
 */
export function useOverviewVerdict(
  runtime: Pick<OverviewRuntime, 'system' | 'live' | 'awaiting' | 'daemonLive' | 'reachable' | 'overdue' | 'starting'>,
  latencies: ServerLatencies | undefined,
  proxies: ProxyRuntime | undefined,
  links: Pick<OverviewLinks, 'logs' | 'proxies'>,
  hasAttention: boolean
): Verdict {
  const { t } = useTranslation(OVERVIEW_NS);
  const service = useServiceState();
  const logs = { to: links.logs, label: t('verdict.action.logs') } as const;

  if (!runtime.reachable) {
    return { tone: VERDICT_TONE.Idle, title: t('verdict.offline'), hint: t('verdict.offlineHint'), action: null };
  }

  const status = service.data === undefined ? null : toConfirmedStatus(service.data);

  if (status !== null && status !== SERVICE_STATUS.Running) {
    return { tone: VERDICT_TONE.Bad, title: t('verdict.stopped'), hint: t('verdict.stoppedHint'), action: logs };
  }

  if (!runtime.live) {
    if (runtime.awaiting && !runtime.overdue) {
      const hint = runtime.starting ? t('verdict.startingHint') : t('verdict.waitingHint');

      return { tone: VERDICT_TONE.Idle, title: t('verdict.waiting'), hint, action: null };
    }

    return runtime.daemonLive
      ? { tone: VERDICT_TONE.Bad, title: t('verdict.silent'), hint: t('verdict.silentHint'), action: logs }
      : { tone: VERDICT_TONE.Idle, title: t('verdict.offline'), hint: t('verdict.offlineHint'), action: null };
  }

  const failed = (proxies?.groups ?? []).some(
    (group) => group.now !== null && latencies?.get(group.now)?.level === LATENCY_LEVEL.NoAnswer
  );

  if (failed && !hasAttention) {
    return {
      tone: VERDICT_TONE.Warn,
      title: t('verdict.nodeDown'),
      hint: t('verdict.nodeDownHint'),
      action: { to: links.proxies, label: t('verdict.action.proxies') },
    };
  }

  const system = runtime.system;
  const hottest = system === null ? 0 : system.thermal.reduce((max, zone) => Math.max(max, zone.celsius), 0);
  const celsius = Math.round(hottest);

  if (hottest >= HOT_CELSIUS) {
    return {
      tone: VERDICT_TONE.Bad,
      title: t('verdict.hot', { celsius }),
      hint: t('verdict.hotHint', { limit: HOT_CELSIUS }),
      action: null,
    };
  }

  if (hottest >= WARM_CELSIUS) {
    return {
      tone: VERDICT_TONE.Warn,
      title: t('verdict.warm', { celsius }),
      hint: t('verdict.warmHint', { limit: HOT_CELSIUS }),
      action: null,
    };
  }

  const foreign = status === SERVICE_STATUS.Running && service.data?.managed === false;

  if (hasAttention && !foreign) return { tone: VERDICT_TONE.Ok, title: t('verdict.running'), hint: '', action: null };

  return {
    tone: VERDICT_TONE.Ok,
    title: t(foreign ? 'verdict.foreign' : 'verdict.ok'),
    hint: t(foreign ? 'verdict.foreignHint' : 'verdict.okHint'),
    action: null,
  };
}

/**
 * The panel daemon mark in the process card. A restart started from this tab is
 * expected silence, not a failure.
 */
export function useDaemonMark(answers: boolean): { tone: string; label: string } {
  const { t } = useTranslation(OVERVIEW_NS);
  const restarting = useDaemonRestarting();

  if (restarting) {
    return { tone: 'bg-signal-warn', label: t('process.daemonRestarting') };
  }

  return answers
    ? { tone: 'bg-signal-ok', label: t('process.daemonUp') }
    : { tone: 'bg-signal-bad', label: t('daemon.silent', { ns: SHARED_NS }) };
}
