import { http, HttpResponse } from 'msw';

import { createAccessHandlers } from '@entities/Access/__tests__/Access.handlers';
import { createAuthHandlers, OTHER_SESSIONS_FIXTURE } from '@entities/Auth/__tests__/Auth.handlers';
import {
  STAND_CONFIG_FIXTURE,
  STAND_PROCESS_RULES,
  WALK_FIRST_RULE_INDEX,
} from '@entities/Config/__tests__/Config.fixture';
import { configHandlers, STAND_CONFIG_ETAG, standConfigHandler } from '@entities/Config/__tests__/Config.handlers';
import {
  advanceConnectionsSnapshot,
  CONNECTIONS_FIXTURE,
  makeConnectionsSnapshot,
  WALK_CONNECTIONS_FIXTURE,
} from '@entities/Connection/__tests__/Connection.fixture';
import { connectionHandlers } from '@entities/Connection/__tests__/Connection.handlers';
import { DAEMON_ENDPOINT } from '@entities/Daemon';
import {
  DAEMON_STATUS_FIXTURE,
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
  DIAG_REPORT_FIXTURE,
  createMockServiceProbeReport,
  createMockServiceReport,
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
import { RUNTIME_TOPIC } from '@shared/api';
import { UpdatesSettingsSchema, type CachedRuleSetWire, type UpdatesWire } from '@shared/api/daemon.generated';
import { SCHEMA_FORK_VERSION } from '@shared/api/generated';
import { MS_IN_SECOND } from '@shared/lib/time';

import { runtimeStreamHandler } from './runtimeStream';

/** Stream step on the device — measured 2026-09-10: one sample per second. */
const STREAM_INTERVAL = MS_IN_SECOND;
const CACHED_RULE_SETS_PATH = '/api/rule-sets/cached';
const UPDATES_PATH = '/api/updates';
const UPDATES_SETTINGS_PATH = '/api/updates/settings';
const UPDATES_CHECK_PATH = '/api/updates/check';
const MOCK_LATEST_METABOX = '0.2.0-rc.1';
const MOCK_CORE_SHA256 = '493c942e9429431df8aae2ed7df589bf3ab285f32f49d49453ee133dbd842f38';

function createMockUpdatesHandlers() {
  const installedCore = DAEMON_STATUS_FIXTURE.core.version ?? SCHEMA_FORK_VERSION;
  let state: UpdatesWire = {
    enabled: false,
    route: { mode: 'direct' },
    channel: 'testing',
    feed_configured: true,
    package_manager_available: true,
    installed_metabox: DAEMON_STATUS_FIXTURE.version,
    installed_core: installedCore,
    pinned_core: SCHEMA_FORK_VERSION,
  };

  const applyCheck = (): UpdatesWire => {
    const now = Math.floor(Date.now() / MS_IN_SECOND);
    state = {
      ...state,
      checked_at: now,
      metabox: {
        latest: MOCK_LATEST_METABOX,
        source: 'feed',
        notes: '### Release notes\n- Release check and shared outbound request routing.',
      },
      core: {
        latest: SCHEMA_FORK_VERSION,
        sha256: { 'aarch64_cortex-a53': MOCK_CORE_SHA256 },
      },
      last_error_at: undefined,
      last_error_code: undefined,
      last_error: undefined,
    };

    return state;
  };

  return [
    http.get(UPDATES_PATH, () => HttpResponse.json(state)),
    http.put(UPDATES_SETTINGS_PATH, async ({ request }) => {
      let raw: unknown;
      try {
        raw = await request.json();
      } catch {
        return HttpResponse.json(
          { code: 'update_settings_invalid', message: 'update settings body not parsed' },
          { status: 400 }
        );
      }

      const parsed = UpdatesSettingsSchema.strict().safeParse(raw);
      if (!parsed.success) {
        return HttpResponse.json(
          { code: 'update_settings_invalid', message: 'update settings rejected' },
          { status: 400 }
        );
      }

      const { enabled, route } = parsed.data;
      const tag = route.outbound?.trim() ?? '';
      const validDirect = route.mode === 'direct' && tag === '';
      const validOutbound = route.mode === 'outbound' && tag.length > 0;
      if (!validDirect && !validOutbound) {
        return HttpResponse.json(
          { code: 'update_settings_invalid', message: 'update settings rejected' },
          { status: 400 }
        );
      }

      state = {
        ...state,
        enabled,
        route: route.mode === 'direct' ? { mode: 'direct' } : { mode: 'outbound', outbound: tag },
      };
      if (enabled && state.checked_at === undefined) {
        return HttpResponse.json(applyCheck());
      }

      return HttpResponse.json(state);
    }),
    http.post(UPDATES_CHECK_PATH, () => HttpResponse.json(applyCheck())),
  ];
}

let memorySample = 0;
let connectionsFrame = 0;
let trafficSample = 0;

/** The stream traffic sample `offset` steps from the last one sent; the minute is cycled. */
function streamSampleAt(offset: number) {
  const count = TRAFFIC_STREAM_SAMPLES.length;

  return TRAFFIC_STREAM_SAMPLES[(((trafficSample + offset) % count) + count) % count];
}

/**
 * Mock assembly for dev mode. The handlers and fixtures themselves live in the `__tests__`
 * of their slices, next to the code they replace. They are taken by a direct
 * path, not through the slice Public API: in a barrel they would pull msw into prod.
 *
 * The single runtime stream is assembled right here: it is one for all topics, and fixtures of different
 * slices put data into it. The daemon and proxy are connected
 * as stateful variants — node selection and the confirmation window must persist
 * until the page reloads, otherwise manual checking looks like breakage.
 */
export function createMissingHandlers(connections = 0) {
  const walkConnections = connections > 0 ? [] : WALK_CONNECTIONS_FIXTURE;
  const walkRouteHandlers = walkConnections.map(({ id, chain }, offset) => {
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

  // The snapshot is assembled once and then changes in place: inflating five
  // thousand rows on every tick would measure the generator, not the panel. A copy
  // is mandatory: `CONNECTIONS_FIXTURE` itself shares the connection array with the samples
  // the frames are built from, and an in-place edit would spoil the reference.
  const snapshot =
    connections > 0
      ? makeConnectionsSnapshot(connections, { vary: true })
      : {
          ...CONNECTIONS_FIXTURE,
          connections: CONNECTIONS_FIXTURE.connections.map((row) => ({
            ...row,
            chain: [...row.chain],
          })),
        };

  const dataplane = createDataplaneMock();
  const checkedAt = Math.floor(Date.now() / MS_IN_SECOND);
  const cacheByTag: Record<string, Partial<Omit<CachedRuleSetWire, 'tag'>>> = {
    gemini: { state: 'cached', checked_at: checkedAt, size: 1328 },
    openai: { state: 'memory_only' },
    anthropic: { state: 'unreadable' },
    spotify: {
      state: 'cached',
      checked_at: checkedAt,
      size: 11904,
      other_address: true,
    },
    stripe: { state: 'cache_unavailable' },
  };
  const cachedRuleSets: CachedRuleSetWire[] = [];
  for (const { type, tag } of STAND_CONFIG_FIXTURE.route?.rule_set ?? []) {
    if (type !== 'remote' || typeof tag !== 'string') continue;

    cachedRuleSets.push({
      tag,
      state: 'not_downloaded',
      other_address: false,
      ...cacheByTag[tag],
    });
  }

  return [
    ...createAccessHandlers(),
    ...createMockUpdatesHandlers(),
    ...createAuthHandlers({ others: OTHER_SESSIONS_FIXTURE }),
    ...createMcpHandlers(),
    standConfigHandler,
    ...configHandlers,
    // The daemon minute of open connections matches the live snapshot: with the
    // test fixture's 150 the chart would drop where the stream takes over.
    // The daemon minute of traffic is the last minute of the same stream, as on the
    // device: it moves with every poll, and a chart refilled after a stream break
    // continues what the stream sent.
    http.get(DAEMON_ENDPOINT.history(), () =>
      HttpResponse.json({
        ...TRAFFIC_HISTORY_FIXTURE,
        connections: TRAFFIC_HISTORY_FIXTURE.connections.map(
          () => snapshot.connections.length + walkConnections.length
        ),
        recent: TRAFFIC_HISTORY_FIXTURE.recent.map((_, index, all) => streamSampleAt(index - all.length + 1)),
      })
    ),
    ...createStatefulDaemonHandlers(dataplane.status),
    ...dataplane.handlers,
    ...createStatefulProxyHandlers(STAND_PROXIES_FIXTURE, STAND_PROVIDERS_FIXTURE, {
      'old-lab': { label: 'Lab', norm_ms: 180, unused: true },
    }),
    ...createDeviceHandlers(STAND_DEVICES_FIXTURE),
    ...createLogHandlers(),
    ...createDiagHandlers(
      DIAG_REPORT_FIXTURE,
      (url) => createMockServiceReport(url, { config: STAND_CONFIG_FIXTURE, etag: STAND_CONFIG_ETAG }),
      (body) => createMockServiceProbeReport(body, { config: STAND_CONFIG_FIXTURE, etag: STAND_CONFIG_ETAG })
    ),
    ...connectionHandlers,
    ...walkRouteHandlers,
    ...createRouteHandlers(connections > 0 ? CONNECTIONS_FIXTURE.connections : snapshot.connections),
    ...ruleSetHandlers,
    http.get(CACHED_RULE_SETS_PATH, () => HttpResponse.json(cachedRuleSets)),
    createRuleHitsHandler(STAND_CONFIG_FIXTURE.route?.rules ?? []),
    runtimeStreamHandler(
      [
        { topic: RUNTIME_TOPIC.Service, data: () => SERVICE_RUNNING_FIXTURE },
        {
          topic: RUNTIME_TOPIC.Connections,
          data: () => {
            connectionsFrame += 1;

            const frame = advanceConnectionsSnapshot(snapshot, connectionsFrame);

            return walkConnections.length === 0
              ? frame
              : { ...frame, connections: [...walkConnections, ...frame.connections] };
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
      STREAM_INTERVAL
    ),
  ];
}
