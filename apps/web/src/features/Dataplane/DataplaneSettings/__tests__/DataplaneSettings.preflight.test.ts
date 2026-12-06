import { describe, expect, it } from 'vitest';

import { planManagedStarter } from '@entities/Config';
import { toDataplane, type DataplaneModel } from '@entities/Dataplane';
import { DATAPLANE_FIXTURE } from '@entities/Dataplane/__tests__/Dataplane.fixture';

import { settingsEnableIssues } from '../model/DataplaneSettings.preflight';

const MODEL: DataplaneModel = toDataplane({ body: DATAPLANE_FIXTURE, etag: null }).model;
const CORE = {
  inbounds: [
    { type: 'redirect', tag: 'custom-tcp', listen: '0.0.0.0', listen_port: MODEL.redirectPort },
    { type: 'tproxy', tag: 'custom-udp', listen: '0.0.0.0', listen_port: MODEL.tproxyPort, network: 'udp' },
    { type: 'direct', tag: 'custom-dns', listen: '127.0.0.1', listen_port: MODEL.dnsPort, network: 'udp' },
  ],
  route: { default_mark: MODEL.selfMark, rules: [{ inbound: ['custom-dns'], action: 'hijack-dns' }] },
};

describe('settingsEnableIssues', () => {
  it('accepts manually configured listeners and preserves unrelated core options', () => {
    const text = JSON.stringify({ ...CORE, outbounds: [{ type: 'direct' }], log: { level: 'warn' } });
    expect(settingsEnableIssues(text, MODEL)).toEqual([]);
  });

  it('accepts the existing first setup core contract', () => {
    const text = planManagedStarter(
      JSON.stringify({
        outbounds: [
          {
            type: 'vless',
            tag: 'exit',
            server: '192.0.2.1',
            server_port: 443,
            uuid: '00000000-0000-4000-8000-000000000001',
          },
        ],
      }),
      '1.1.1.1',
      MODEL
    );
    expect(text).not.toBeNull();
    expect(settingsEnableIssues(text ?? '', MODEL)).toEqual([]);
  });

  it('reports expected and observed listener ports and bypass mark', () => {
    expect(
      settingsEnableIssues(JSON.stringify(CORE), {
        ...MODEL,
        redirectPort: 6001,
        tproxyPort: 6002,
        dnsPort: 6003,
        selfMark: 200,
      })
    ).toEqual([
      { kind: 'redirect', expected: 6001, observed: [MODEL.redirectPort] },
      { kind: 'tproxy', expected: 6002, observed: [MODEL.tproxyPort] },
      { kind: 'dns', expected: 6003, observed: [MODEL.dnsPort] },
      { kind: 'bypass', expected: 200, observed: [MODEL.selfMark] },
    ]);
  });

  it('requires UDP DNS even when router DNS redirection is disabled', () => {
    const inbounds = CORE.inbounds.map((inbound) =>
      inbound.type === 'direct' ? { ...inbound, network: 'tcp' } : inbound
    );
    expect(settingsEnableIssues(JSON.stringify({ ...CORE, inbounds }), { ...MODEL, dnsHijack: false })).toEqual([
      { kind: 'dns', expected: MODEL.dnsPort, observed: [MODEL.dnsPort] },
    ]);
  });

  it('does not accept a DNS port without a DNS hijack rule', () => {
    expect(settingsEnableIssues(JSON.stringify({ ...CORE, route: { ...CORE.route, rules: [] } }), MODEL)).toEqual([
      { kind: 'dns', expected: MODEL.dnsPort, observed: [MODEL.dnsPort] },
    ]);
  });

  it('accepts the default loopback address for a DNS listener', () => {
    const inbounds = CORE.inbounds.map((inbound) =>
      inbound.type === 'direct' ? { ...inbound, listen: undefined } : inbound
    );
    expect(settingsEnableIssues(JSON.stringify({ ...CORE, inbounds }), MODEL)).toEqual([]);
  });

  it('does not accept zero as an interception port', () => {
    const inbounds = CORE.inbounds.map((inbound) => ({ ...inbound, listen_port: 0 }));
    const model = { ...MODEL, redirectPort: 0, tproxyPort: 0, dnsPort: 0 };
    expect(settingsEnableIssues(JSON.stringify({ ...CORE, inbounds }), model).map((issue) => issue.kind)).toEqual([
      'redirect',
      'tproxy',
      'dns',
    ]);
  });

  it('accepts an unrestricted DNS protocol hijack and dual-network listeners', () => {
    const inbounds = CORE.inbounds.map((inbound) => ({ ...inbound, network: undefined }));
    const route = { ...CORE.route, rules: [{ protocol: 'dns', action: 'hijack-dns' }] };
    expect(settingsEnableIssues(JSON.stringify({ inbounds, route }), MODEL)).toEqual([]);
  });

  it('rejects loopback-only traffic listeners and TCP-only tproxy', () => {
    const inbounds = CORE.inbounds.map((inbound) =>
      inbound.type === 'redirect' ? { ...inbound, listen: '127.0.0.1' } : { ...inbound, network: 'tcp' }
    );
    expect(settingsEnableIssues(JSON.stringify({ ...CORE, inbounds }), MODEL).map((issue) => issue.kind)).toEqual([
      'redirect',
      'tproxy',
      'dns',
    ]);
  });

  it('requires sources only in Selected mode', () => {
    const model = { ...MODEL, sourceIp: [], sourceMac: [] };
    expect(settingsEnableIssues(JSON.stringify(CORE), model)).toEqual([{ kind: 'sources' }]);
    expect(settingsEnableIssues(JSON.stringify(CORE), { ...model, aclMode: 'all' })).toEqual([]);
  });

  it.each(['{', 'null', '{"inbounds": [], "inbounds": []}'])(
    'rejects an unreadable or ambiguous saved config: %s',
    (text) => {
      expect(settingsEnableIssues(text, MODEL)).toEqual([{ kind: 'config' }]);
    }
  );

  it('reads JSONC comments and trailing commas', () => {
    const text = JSON.stringify(CORE).replace('"inbounds":', '/* saved config */ "inbounds":').replace(/}$/, ',}');
    expect(settingsEnableIssues(text, MODEL)).toEqual([]);
  });
});
