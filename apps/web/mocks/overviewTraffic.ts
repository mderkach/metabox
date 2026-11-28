import { CONNECTIONS_FIXTURE, WALK_CONNECTIONS_FIXTURE } from '@entities/Connection/__tests__/Connection.fixture';
import { OUTBOUND_SYSTEM_FIXTURE, TRAFFIC_STREAM_SAMPLES } from '@entities/Daemon/__tests__/Daemon.fixture';

const MEBIBYTE = 1_048_576;
const DIRECT_MIB = 8;
const IDLE_PROXY_MIB = 18;

export function createOverviewTraffic(state: string) {
  const system = structuredClone(OUTBOUND_SYSTEM_FIXTURE);
  if (state === 'problems') {
    const proxyBytes = IDLE_PROXY_MIB * MEBIBYTE;
    const mediaBytes = system.share.split.proxy - proxyBytes;
    system.share.split.direct = DIRECT_MIB * MEBIBYTE;
    system.share.proxy = system.share.split.proxy + system.share.split.direct;
    system.outbounds = [
      { tag: 'proxy', bytes: proxyBytes, rate: 0, origin: 'computed' },
      { tag: 'media', bytes: mediaBytes, rate: 0, origin: 'observed' },
      { tag: 'direct', bytes: system.share.split.direct, rate: 0, origin: 'observed' },
    ];
    system.servers = [
      { tag: 'sub-eu/eu-reality', bytes: proxyBytes, rate: 0, origin: 'computed' },
      { tag: 'server-a', bytes: mediaBytes, rate: 0, origin: 'observed' },
    ];
  }

  const candidates = structuredClone([...CONNECTIONS_FIXTURE.connections, ...WALK_CONNECTIONS_FIXTURE]);
  const ruleOutbounds = new Set(['direct', state === 'problems' ? 'media' : 'proxy']);
  const snapshot = { ...CONNECTIONS_FIXTURE };
  function setMode(mode: string) {
    snapshot.connections = candidates.filter((row) => {
      const tag = row.chain.at(-1) ?? '';
      if (mode === 'Direct') return tag === 'direct';
      if (mode === 'Global') return tag === 'proxy';
      return ruleOutbounds.has(tag);
    });
  }
  setMode(state === 'direct' ? 'Direct' : 'Rule');

  function advance(frame: number) {
    const sample = TRAFFIC_STREAM_SAMPLES[frame % TRAFFIC_STREAM_SAMPLES.length];
    const count = snapshot.connections.length;
    const down = Math.floor(sample.down / count);
    const up = Math.floor(sample.up / count);
    const rate = down + up;
    for (const outbound of system.outbounds) outbound.rate = 0;
    for (const server of system.servers) server.rate = 0;
    for (const row of snapshot.connections) {
      row.download += down;
      row.upload += up;
      const outbound = system.outbounds.find((entry) => entry.tag === row.chain.at(-1));
      const server = system.servers.find((entry) => entry.tag === row.chain[0]);
      if (outbound !== undefined) outbound.rate += rate;
      if (server !== undefined) server.rate += rate;
    }
    snapshot.download_total += down * count;
    snapshot.upload_total += up * count;
    return { down: down * count, up: up * count };
  }

  return { system, snapshot, advance, setMode };
}
