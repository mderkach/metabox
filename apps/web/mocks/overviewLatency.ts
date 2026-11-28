import { GROUP_TYPES, LATENCY_CEILING_MS, LATENCY_LEVEL, PROXY_ENDPOINT } from '@entities/Proxy';
import { CLASH_DELAY_FIXTURE, STAND_PROXIES_FIXTURE } from '@entities/Proxy/__tests__/Proxy.fixture';
import { ApiClientInstance } from '@shared/api';
import { MS_IN_HOUR, MS_IN_MINUTE } from '@shared/lib/time';

import { http, HttpResponse, worker } from './browser';

const COMPUTED_NORM = 155;
const HEALTHY_DELAY = 135;
const SLOW_DELAY = 410;
const PEER_DELAY = 425;
const SLOW_CHECKS = 3;
const RECENT_CHECKS = 10;
// The shared probe handler returns a failed request for this fixture server.
const SILENT_SERVER = 'sub-nl/nl-reality';
const DELAY_SUFFIX = '/delay';

function latencyPoint(at: number, delay: number | undefined) {
  return { at: new Date(at).toISOString(), ...(delay === undefined ? {} : { delay_ms: delay }) };
}

function levelOf(recent: ReturnType<typeof latencyPoint>[], norm: number) {
  const current = recent.at(-1);
  if (current === undefined) return LATENCY_LEVEL.NoMeasurement;
  if (current.delay_ms === undefined) return LATENCY_LEVEL.NoAnswer;
  if (current.delay_ms >= LATENCY_CEILING_MS) return LATENCY_LEVEL.AboveCeiling;
  const last = recent.slice(-SLOW_CHECKS);

  return last.length === SLOW_CHECKS && last.every(({ delay_ms: delay }) => delay !== undefined && delay > norm)
    ? LATENCY_LEVEL.AboveNorm
    : LATENCY_LEVEL.WithinNorm;
}

export function installOverviewLatencies(problems: boolean) {
  const { proxies } = STAND_PROXIES_FIXTURE;
  const alternate = proxies.proxy.all?.find((name) => name !== proxies.proxy.now && !proxies[name]?.all);
  const measurements = new Map<string, ReturnType<typeof latencyPoint>[]>();
  const now = Date.now();
  const hour = new Date(Math.floor(now / MS_IN_HOUR) * MS_IN_HOUR - MS_IN_HOUR).toISOString();

  for (const node of Object.values(proxies)) {
    if (GROUP_TYPES.has(node.type) || node.type === 'Direct') continue;

    let delay = HEALTHY_DELAY;
    if (problems && proxies.auto.all?.includes(node.name) === true) {
      delay = node.name === proxies.auto.now ? SLOW_DELAY : PEER_DELAY;
    }
    measurements.set(
      node.name,
      Array.from({ length: SLOW_CHECKS }, (_, i) => {
        const minutesAgo = SLOW_CHECKS - 1 - i;
        const failed = problems && node.name === alternate && minutesAgo === 0;
        return latencyPoint(now - minutesAgo * MS_IN_MINUTE, failed ? undefined : delay);
      })
    );
  }

  worker.use(
    http.get(PROXY_ENDPOINT.latency(), async () => {
      const metadata = await ApiClientInstance.get<Record<string, { norm_ms?: number }>>(PROXY_ENDPOINT.outbounds());
      const servers = Array.from(measurements, ([tag, recent]) => {
        const usual = metadata[tag]?.norm_ms ?? COMPUTED_NORM;
        return {
          tag,
          current: recent.at(-1),
          recent,
          hourly: [{ hour, delay_ms: COMPUTED_NORM }],
          computed_usual_ms: COMPUTED_NORM,
          usual_ms: usual,
          level: levelOf(recent, usual),
          origin: 'computed',
        };
      });

      return HttpResponse.json({ servers });
    }),
    // Let the shared handler send the probe response and update the proxy inventory.
    http.get(PROXY_ENDPOINT.proxyDelay('*'), ({ request }) => {
      const path = new URL(request.url).pathname;
      const tag = decodeURIComponent(path.slice(PROXY_ENDPOINT.proxy('').length, -DELAY_SUFFIX.length));
      const recent = measurements.get(tag);
      if (recent !== undefined) {
        const delay = tag === SILENT_SERVER ? undefined : CLASH_DELAY_FIXTURE.delay;
        measurements.set(tag, [...recent, latencyPoint(Date.now(), delay)].slice(-RECENT_CHECKS));
      }
    })
  );
}
