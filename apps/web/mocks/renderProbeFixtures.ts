import { http, HttpResponse } from 'msw';
import type { SetupWorker } from 'msw/browser';

import {
  STAND_CONFIG_FIXTURE,
  STAND_PROCESS_RULES,
  WALK_FIRST_RULE_INDEX,
} from '@entities/Config/__tests__/Config.fixture';
import { configHandlers, STAND_CONFIG_ETAG, standConfigHandler } from '@entities/Config/__tests__/Config.handlers';
import {
  advanceConnectionsSnapshot,
  CONNECTIONS_FIXTURE,
  WALK_CONNECTIONS_FIXTURE,
} from '@entities/Connection/__tests__/Connection.fixture';
import { connectionHandlers } from '@entities/Connection/__tests__/Connection.handlers';
import { DAEMON_ENDPOINT } from '@entities/Daemon';
import {
  MEMORY_SAMPLES,
  OUTBOUND_SYSTEM_FIXTURE,
  SERVICE_RUNNING_FIXTURE,
  TRAFFIC_HISTORY_FIXTURE,
  TRAFFIC_STREAM_SAMPLES,
} from '@entities/Daemon/__tests__/Daemon.fixture';
import { createStatefulDaemonHandlers } from '@entities/Daemon/__tests__/Daemon.handlers';
import { createDataplaneMock } from '@entities/Dataplane/__tests__/Dataplane.handlers';
import { STAND_DEVICES_FIXTURE } from '@entities/Device/__tests__/Device.fixture';
import { createDeviceHandlers } from '@entities/Device/__tests__/Device.handlers';
import {
  createMockServiceProbeReport,
  createMockServiceReport,
  DIAG_REPORT_FIXTURE,
} from '@entities/Diag/__tests__/Diag.fixture';
import { createDiagHandlers } from '@entities/Diag/__tests__/Diag.handlers';
import { createLogHandlers } from '@entities/Log/__tests__/Log.handlers';
import { createMcpHandlers } from '@entities/Mcp/__tests__/Mcp.handlers';
import { STAND_PROVIDERS_FIXTURE, STAND_PROXIES_FIXTURE } from '@entities/Proxy/__tests__/Proxy.fixture';
import { createStatefulProxyHandlers } from '@entities/Proxy/__tests__/Proxy.handlers';
import { withAppliedRuleReference } from '@entities/Route/__tests__/Route.fixture';
import {
  createRouteExplanationHandler,
  createRouteHandlers,
  createRuleHitsHandler,
} from '@entities/Route/__tests__/Route.handlers';
import { ruleSetHandlers } from '@entities/RuleSet/__tests__/RuleSet.handlers';
import { RUNTIME_TOPIC, type RuntimeTopic } from '@shared/api';
import { MS_IN_SECOND } from '@shared/lib/time';

interface MockCachedRuleSetEntry {
  tag: string;
  state: 'cached' | 'memory_only' | 'not_downloaded' | 'unreadable' | 'cache_unavailable';
  other_address: boolean;
  checked_at?: number;
  size?: number;
}

const STREAM_INTERVAL_MS = MS_IN_SECOND;
const CACHED_RULE_SETS_PATH = '/api/rule-sets/cached';
const FIXED_CHECKED_AT_SECONDS = 1_789_068_331;
const GEMINI_CACHE_BYTES = 1328;
const SPOTIFY_CACHE_BYTES = 11_904;
const UNUSED_LAB_NORM_MS = 180;

interface StreamTopicSample {
  readonly topic: RuntimeTopic;
  readonly data: () => unknown;
}

function createControllableRuntimeStream(
  samples: readonly StreamTopicSample[],
  controls: { isPaused: () => boolean; onBatchEmitted: () => void }
) {
  return http.get(DAEMON_ENDPOINT.events(), () => {
    const encoder = new TextEncoder();
    let timer: ReturnType<typeof setInterval> | null = null;

    const stream = new ReadableStream({
      start(controller) {
        let seq = 0;

        function push(initial: boolean): void {
          if (!initial && controls.isPaused()) {
            return;
          }
          for (const sample of samples) {
            seq += 1;
            const envelope = { topic: sample.topic, seq, data: sample.data() };
            controller.enqueue(encoder.encode(`event: ${sample.topic}\ndata: ${JSON.stringify(envelope)}\n\n`));
          }
          controls.onBatchEmitted();
        }

        push(true);
        timer = setInterval(() => {
          push(false);
        }, STREAM_INTERVAL_MS);
      },
      cancel() {
        if (timer !== null) {
          clearInterval(timer);
        }
      },
    });

    return new HttpResponse(stream, {
      headers: { 'Content-Type': 'text/event-stream', 'Cache-Control': 'no-store' },
    });
  });
}

/**
 * Replaces wall-clock timestamps and shared stream counters in the mock stand with
 * per-context deterministic fixtures and explicit pause/resume stream controls.
 */
export function installRenderProbeFixtures(worker: SetupWorker): void {
  let paused = false;
  let emitted = 0;
  let memorySample = 0;
  let connectionsFrame = 0;
  let trafficSample = 0;

  function streamSampleAt(offset: number) {
    const count = TRAFFIC_STREAM_SAMPLES.length;
    return TRAFFIC_STREAM_SAMPLES[(((trafficSample + offset) % count) + count) % count];
  }

  const snapshot = {
    ...CONNECTIONS_FIXTURE,
    connections: CONNECTIONS_FIXTURE.connections.map((row) => ({
      ...row,
      chain: [...row.chain],
    })),
  };

  const walkRouteHandlers = WALK_CONNECTIONS_FIXTURE.map(({ id, chain }, offset) => {
    const { index, conditions, action } = STAND_PROCESS_RULES[WALK_FIRST_RULE_INDEX + offset];

    return createRouteExplanationHandler(
      withAppliedRuleReference(
        {
          connection_id: id,
          match: { origin: 'observed', kind: 'rule', index, conditions, action },
          chain: { origin: 'observed', nodes: chain },
          rules: STAND_PROCESS_RULES,
        },
        index,
        STAND_CONFIG_ETAG
      )
    );
  });

  const dataplane = createDataplaneMock();
  const cacheByTag: Record<string, Partial<Omit<MockCachedRuleSetEntry, 'tag'>>> = {
    gemini: { state: 'cached', checked_at: FIXED_CHECKED_AT_SECONDS, size: GEMINI_CACHE_BYTES },
    openai: { state: 'memory_only' },
    anthropic: { state: 'unreadable' },
    spotify: {
      state: 'cached',
      checked_at: FIXED_CHECKED_AT_SECONDS,
      size: SPOTIFY_CACHE_BYTES,
      other_address: true,
    },
    stripe: { state: 'cache_unavailable' },
  };
  const cachedRuleSets: MockCachedRuleSetEntry[] = [];
  for (const { type, tag } of STAND_CONFIG_FIXTURE.route?.rule_set ?? []) {
    if (type !== 'remote' || typeof tag !== 'string') {
      continue;
    }
    cachedRuleSets.push({
      tag,
      state: 'not_downloaded',
      other_address: false,
      ...cacheByTag[tag],
    });
  }

  worker.use(
    standConfigHandler,
    ...configHandlers,
    http.get(DAEMON_ENDPOINT.history(), () =>
      HttpResponse.json({
        ...TRAFFIC_HISTORY_FIXTURE,
        connections: TRAFFIC_HISTORY_FIXTURE.connections.map(
          () => snapshot.connections.length + WALK_CONNECTIONS_FIXTURE.length
        ),
        recent: TRAFFIC_HISTORY_FIXTURE.recent.map((_, index, all) => streamSampleAt(index - all.length + 1)),
      })
    ),
    ...createStatefulDaemonHandlers(() => dataplane.status()),
    ...dataplane.handlers,
    ...createStatefulProxyHandlers(STAND_PROXIES_FIXTURE, STAND_PROVIDERS_FIXTURE, {
      'old-lab': { label: 'Lab', norm_ms: UNUSED_LAB_NORM_MS, unused: true },
    }),
    ...createDeviceHandlers(STAND_DEVICES_FIXTURE),
    ...createLogHandlers(),
    ...createDiagHandlers(
      DIAG_REPORT_FIXTURE,
      (url) => createMockServiceReport(url, { config: STAND_CONFIG_FIXTURE, etag: STAND_CONFIG_ETAG }),
      (body) => createMockServiceProbeReport(body, { config: STAND_CONFIG_FIXTURE, etag: STAND_CONFIG_ETAG })
    ),
    ...createMcpHandlers(),
    ...connectionHandlers,
    ...walkRouteHandlers,
    ...createRouteHandlers(snapshot.connections),
    ...ruleSetHandlers,
    http.get(CACHED_RULE_SETS_PATH, () => HttpResponse.json(cachedRuleSets)),
    createRuleHitsHandler(STAND_CONFIG_FIXTURE.route?.rules ?? []),
    createControllableRuntimeStream(
      [
        { topic: RUNTIME_TOPIC.Service, data: () => SERVICE_RUNNING_FIXTURE },
        {
          topic: RUNTIME_TOPIC.Connections,
          data: () => {
            connectionsFrame += 1;
            const frame = advanceConnectionsSnapshot(snapshot, connectionsFrame);
            return { ...frame, connections: [...WALK_CONNECTIONS_FIXTURE, ...frame.connections] };
          },
        },
        {
          topic: RUNTIME_TOPIC.Traffic,
          data: () => {
            trafficSample += 1;
            return streamSampleAt(0);
          },
        },
        { topic: RUNTIME_TOPIC.System, data: () => OUTBOUND_SYSTEM_FIXTURE },
        {
          topic: RUNTIME_TOPIC.Memory,
          data: () => {
            memorySample += 1;
            return { inuse: MEMORY_SAMPLES[memorySample % MEMORY_SAMPLES.length], oslimit: 0 };
          },
        },
      ],
      {
        isPaused: () => paused,
        onBatchEmitted: () => {
          emitted += 1;
        },
      }
    )
  );

  window.__metaboxMockStream = {
    pause() {
      paused = true;
    },
    resume() {
      paused = false;
    },
    isPaused() {
      return paused;
    },
    emittedBatches() {
      return emitted;
    },
  };
}
