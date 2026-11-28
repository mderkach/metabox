import { runtimeStreamHandler, type RuntimeSample } from '@test/runtimeStream';

import { DAEMON_ENDPOINT, SERVICE_ACTION, SERVICE_STATUS, setClashMode } from '@entities/Daemon';
import {
  MEMORY_SAMPLES,
  SERVICE_FAILED_FIXTURE,
  SERVICE_RUNNING_FIXTURE,
} from '@entities/Daemon/__tests__/Daemon.fixture';
import { DATAPLANE_ENDPOINT } from '@entities/Dataplane';
import { DATAPLANE_FIXTURE } from '@entities/Dataplane/__tests__/Dataplane.fixture';
import { RUNTIME_TOPIC } from '@shared/api';
import { MS_IN_SECOND } from '@shared/lib/time';

import { http, HttpResponse, worker } from './browser';
import { installOverviewLatencies } from './overviewLatency';
import { OVERVIEW_SCENARIOS } from './overviewStates';
import { createOverviewTraffic } from './overviewTraffic';

function installService(state: string) {
  const stopped = { ...SERVICE_RUNNING_FIXTURE, status: SERVICE_STATUS.Stopped, managed: false, uptime: 0 };
  let service = SERVICE_RUNNING_FIXTURE;
  if (state === 'failed') service = SERVICE_FAILED_FIXTURE;
  else if (state === 'stopped') service = stopped;
  let frame = 0;
  const traffic = createOverviewTraffic(state);
  const { singbox: _core, ...stoppedSystem } = traffic.system;

  const activeSamples: RuntimeSample[] = [
    {
      topic: RUNTIME_TOPIC.Traffic,
      data: () => {
        frame += 1;
        return traffic.advance(frame);
      },
    },
    { topic: RUNTIME_TOPIC.Connections, data: () => traffic.snapshot },
    { topic: RUNTIME_TOPIC.Memory, data: () => ({ inuse: MEMORY_SAMPLES[frame % MEMORY_SAMPLES.length], oslimit: 0 }) },
  ];
  const samples: RuntimeSample[] = [];
  function updateService(next: typeof service) {
    service = next;
    const running = next.status === SERVICE_STATUS.Running;
    samples.splice(
      0,
      samples.length,
      { topic: RUNTIME_TOPIC.Service, data: () => service },
      ...(running ? activeSamples : []),
      { topic: RUNTIME_TOPIC.System, data: () => (running ? traffic.system : stoppedSystem) }
    );
  }
  updateService(service);

  function applyService(next: typeof service) {
    updateService(next);
    return HttpResponse.json(service);
  }

  worker.use(
    http.patch(DAEMON_ENDPOINT.clashConfigs(), async ({ request }) => {
      const body: unknown = await request.clone().json();
      if (typeof body === 'object' && body !== null && 'mode' in body && typeof body.mode === 'string') {
        traffic.setMode(body.mode);
      }
    }),
    http.get(DAEMON_ENDPOINT.service(), () => HttpResponse.json(service)),
    http.post(DAEMON_ENDPOINT.serviceAction(SERVICE_ACTION.Start), () => applyService(SERVICE_RUNNING_FIXTURE)),
    http.post(DAEMON_ENDPOINT.serviceAction(SERVICE_ACTION.Restart), () => applyService(SERVICE_RUNNING_FIXTURE)),
    http.post(DAEMON_ENDPOINT.serviceAction(SERVICE_ACTION.Stop), () => applyService(stopped)),
    http.get(DATAPLANE_ENDPOINT.dataplane(), () =>
      HttpResponse.json(
        { ...DATAPLANE_FIXTURE, applied: service.status !== SERVICE_STATUS.Stopped },
        { headers: { ETag: '"dataplane-1"' } }
      )
    ),
    runtimeStreamHandler(samples, MS_IN_SECOND)
  );
}

export async function installOverviewScenario(state: string): Promise<void> {
  if (!Object.hasOwn(OVERVIEW_SCENARIOS, state)) return;

  installOverviewLatencies(state === 'problems');
  installService(state);
  if (state === 'direct') await setClashMode('Direct');
}
