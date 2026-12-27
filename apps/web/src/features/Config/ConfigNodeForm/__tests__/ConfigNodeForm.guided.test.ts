import { describe, expect, it } from 'vitest';

import { CONFIG_SECTION, diffNode, NODE_REGISTRY } from '@entities/Config';

import { guidedProfilesForSection, matchGuidedProfile } from '../model/ConfigNodeForm.guided';
import { NODE_OVERRIDE_ERROR, overrideIssues } from '../model/ConfigNodeForm.overrides';
import {
  base64ByteLength,
  isValidCidrPrefix,
  isValidHysteria2ServerPorts,
  isValidUuid,
  isValidWireguardKey,
  listenBindScope,
} from '../model/ConfigNodeForm.validators';
import { finalizeVmessInsert } from '../model/ConfigNodeForm.vmessVless';

const KEY_16 = 'AAAAAAAAAAAAAAAAAAAAAA==';
const KEY_32 = 'AAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAA=';

describe('guided profile validators', () => {
  it('checks exact base64 byte lengths and WireGuard 32-byte keys', () => {
    expect(base64ByteLength(KEY_16)).toBe(16);
    expect(base64ByteLength(KEY_32)).toBe(32);
    expect(base64ByteLength('not-base64!')).toBeNull();
    expect(isValidWireguardKey(KEY_32)).toBe(true);
    expect(isValidWireguardKey(KEY_16)).toBe(false);
  });

  it('validates Hysteria2 server_ports single ports and ranges', () => {
    expect(isValidHysteria2ServerPorts('20000:50000')).toBe(true);
    expect(isValidHysteria2ServerPorts(['443', '20000:50000'])).toBe(true);
    expect(isValidHysteria2ServerPorts('50000:20000')).toBe(false);
    expect(isValidHysteria2ServerPorts('0:443')).toBe(false);
    expect(isValidHysteria2ServerPorts('abc')).toBe(false);
  });

  it('validates IPv4 and IPv6 CIDR prefixes', () => {
    expect(isValidCidrPrefix('10.0.0.2/32')).toBe(true);
    expect(isValidCidrPrefix('0.0.0.0/0')).toBe(true);
    expect(isValidCidrPrefix('::/0')).toBe(true);
    expect(isValidCidrPrefix('fd00::2/128')).toBe(true);
    expect(isValidCidrPrefix('10.0.0.2')).toBe(false);
    expect(isValidCidrPrefix('10.0.0.2/33')).toBe(false);
    expect(isValidCidrPrefix('fd00::2/129')).toBe(false);
  });

  it('validates standard UUID strings for TUIC', () => {
    expect(isValidUuid('01234567-89ab-4cde-8123-456789abcdef')).toBe(true);
    expect(isValidUuid('0123456789ab4cde8123456789abcdef')).toBe(true);
    expect(isValidUuid('not-a-uuid')).toBe(false);
    expect(isValidUuid('')).toBe(false);
  });

  it('classifies listen bind scope for mixed inbound guidance', () => {
    expect(listenBindScope('127.0.0.1')).toBe('loopback');
    expect(listenBindScope('::1')).toBe('loopback');
    expect(listenBindScope('0.0.0.0')).toBe('network');
    expect(listenBindScope('192.168.1.1')).toBe('network');
    expect(listenBindScope('')).toBe('unset');
  });
});

describe('multi-section guided profile registry', () => {
  it('lists guided profiles per section', () => {
    expect(guidedProfilesForSection(CONFIG_SECTION.Outbounds).map((p) => p.id)).toEqual([
      'vless-reality-xhttp',
      'vless',
      'vmess',
      'shadowsocks',
      'trojan-tls',
      'hysteria2',
      'tuic',
      'naive',
      'direct',
    ]);
    expect(guidedProfilesForSection(CONFIG_SECTION.Endpoints).map((p) => p.id)).toEqual(['wireguard']);
    expect(guidedProfilesForSection(CONFIG_SECTION.Inbounds).map((p) => p.id)).toEqual(['mixed', 'tun']);
  });

  it('matches only eligible variants and keeps non-matching variants on the generic editor', () => {
    expect(matchGuidedProfile(NODE_REGISTRY.Outbound, { type: 'shadowsocks' })?.id).toBe('shadowsocks');
    expect(matchGuidedProfile(NODE_REGISTRY.Outbound, { type: 'trojan', tls: { enabled: true } })?.id).toBe(
      'trojan-tls'
    );
    expect(matchGuidedProfile(NODE_REGISTRY.Outbound, { type: 'trojan' })).toBeNull();
    expect(
      matchGuidedProfile(NODE_REGISTRY.Outbound, {
        type: 'trojan',
        tls: { enabled: true, reality: { enabled: true } },
      })
    ).toBeNull();
    expect(matchGuidedProfile(NODE_REGISTRY.Outbound, { type: 'hysteria2', tls: { enabled: true } })?.id).toBe(
      'hysteria2'
    );
    expect(
      matchGuidedProfile(NODE_REGISTRY.Outbound, {
        type: 'hysteria2',
        tls: { enabled: true },
        obfs: { type: 'gecko' },
      })
    ).toBeNull();
    expect(
      matchGuidedProfile(NODE_REGISTRY.Outbound, { type: 'hysteria2', tls: { enabled: true }, realm: 'r1' })
    ).toBeNull();
    expect(matchGuidedProfile(NODE_REGISTRY.Outbound, { type: 'direct' })?.id).toBe('direct');
    expect(matchGuidedProfile(NODE_REGISTRY.Outbound, { type: 'vmess' })?.id).toBe('vmess');
    expect(
      matchGuidedProfile(NODE_REGISTRY.Outbound, {
        type: 'vless',
        flow: 'xtls-rprx-vision',
        tls: { enabled: true, reality: { enabled: true } },
      })?.id
    ).toBe('vless');
    expect(
      matchGuidedProfile(NODE_REGISTRY.Outbound, {
        type: 'vless',
        tls: { enabled: true },
        transport: { type: 'ws', path: '/ws' },
      })?.id
    ).toBe('vless');
    expect(
      matchGuidedProfile(NODE_REGISTRY.Outbound, {
        type: 'vless',
        tls: { enabled: true, reality: { enabled: true } },
        transport: { type: 'xhttp', path: '/x' },
      })?.id
    ).toBe('vless-reality-xhttp');
    expect(
      matchGuidedProfile(NODE_REGISTRY.Outbound, {
        type: 'vless',
        transport: { type: 'quic' },
      })
    ).toBeNull();
    expect(matchGuidedProfile(NODE_REGISTRY.Outbound, { type: 'tuic', tls: { enabled: true } })?.id).toBe('tuic');
    expect(matchGuidedProfile(NODE_REGISTRY.Outbound, { type: 'naive', tls: { enabled: true } })?.id).toBe('naive');
    expect(matchGuidedProfile(NODE_REGISTRY.Endpoint, { type: 'wireguard' })?.id).toBe('wireguard');
    expect(matchGuidedProfile(NODE_REGISTRY.Inbound, { type: 'mixed' })?.id).toBe('mixed');
    expect(matchGuidedProfile(NODE_REGISTRY.Inbound, { type: 'tun' })?.id).toBe('tun');
  });
});

describe('guided profile refinements', () => {
  it('validates Shadowsocks 2022 keys, EIH, SIP003 plugin_opts, and uot/multiplex conflicts', () => {
    const profile = matchGuidedProfile(NODE_REGISTRY.Outbound, { type: 'shadowsocks' });
    const override = profile?.override(true) ?? null;

    expect(
      overrideIssues(
        override,
        {
          type: 'shadowsocks',
          tag: 'ss',
          server: 'ex.com',
          server_port: 8388,
          method: '2022-blake3-aes-128-gcm',
          password: 'plain',
        },
        {}
      )
    ).toContainEqual({ name: 'password', code: NODE_OVERRIDE_ERROR.ShadowsocksKey16 });

    expect(
      overrideIssues(
        override,
        {
          type: 'shadowsocks',
          tag: 'ss',
          server: 'ex.com',
          server_port: 8388,
          method: '2022-blake3-chacha20-poly1305',
          password: `${KEY_32}:${KEY_32}`,
        },
        {}
      )
    ).toContainEqual({ name: 'password', code: NODE_OVERRIDE_ERROR.ShadowsocksNoEih });

    expect(
      overrideIssues(
        override,
        {
          type: 'shadowsocks',
          tag: 'ss',
          server: 'ex.com',
          server_port: 8388,
          method: 'aes-256-gcm',
          password: 'secret',
          plugin_opts: 'obfs=http',
          udp_over_tcp: true,
          multiplex: { enabled: true },
        },
        {}
      )
    ).toEqual(
      expect.arrayContaining([
        { name: 'plugin_opts', code: NODE_OVERRIDE_ERROR.ShadowsocksPluginOpts },
        { name: 'multiplex', code: NODE_OVERRIDE_ERROR.ShadowsocksMuxUotConflict },
      ])
    );

    expect(
      overrideIssues(
        override,
        { type: 'shadowsocks', tag: 'ss', server: 'ex.com', server_port: 8388, method: 'none' },
        {}
      )
    ).toEqual([]);
  });

  it('validates Hysteria2 port-hopping conflict and Salamander obfs password', () => {
    const profile = matchGuidedProfile(NODE_REGISTRY.Outbound, { type: 'hysteria2', tls: { enabled: true } });
    const override = profile?.override(true) ?? null;

    expect(
      overrideIssues(
        override,
        {
          type: 'hysteria2',
          tag: 'hy2',
          server: 'ex.com',
          server_port: 443,
          server_ports: '20000:50000',
          password: 'pw',
          tls: { enabled: true },
          obfs: { type: 'salamander' },
        },
        {}
      )
    ).toEqual(
      expect.arrayContaining([
        { name: 'server_ports', code: NODE_OVERRIDE_ERROR.Hysteria2PortConflict },
        { name: 'obfs.password', code: NODE_OVERRIDE_ERROR.Required },
      ])
    );
  });

  it('rejects detour on a direct outbound', () => {
    const profile = matchGuidedProfile(NODE_REGISTRY.Outbound, { type: 'direct' });
    const override = profile?.override(true) ?? null;

    expect(overrideIssues(override, { type: 'direct', tag: 'direct' }, {})).toEqual([]);
    expect(overrideIssues(override, { type: 'direct', tag: 'direct', detour: 'proxy' }, {})).toContainEqual({
      name: 'detour',
      code: NODE_OVERRIDE_ERROR.DirectDetourUnsupported,
    });
  });

  it('validates WireGuard keys, CIDRs, and listen_port/detour conflict', () => {
    const profile = matchGuidedProfile(NODE_REGISTRY.Endpoint, { type: 'wireguard' });
    const override = profile?.override(true) ?? null;

    expect(
      overrideIssues(
        override,
        {
          type: 'wireguard',
          tag: 'wg',
          address: '10.0.0.2',
          private_key: 'bad',
          listen_port: 51820,
          detour: 'proxy',
          peers: [{ address: '1.2.3.4', port: 51820, public_key: KEY_32, allowed_ips: '0.0.0.0/0' }],
        },
        {}
      )
    ).toEqual(
      expect.arrayContaining([
        { name: 'private_key', code: NODE_OVERRIDE_ERROR.WireguardKey },
        { name: 'address', code: NODE_OVERRIDE_ERROR.WireguardCidr },
        { name: 'listen_port', code: NODE_OVERRIDE_ERROR.WireguardDetourConflict },
      ])
    );
  });

  it('patches WireGuard peers[0] via leaf JSONPath without touching peers[1..]', () => {
    const before = {
      type: 'wireguard',
      tag: 'wg',
      peers: [
        { address: '198.51.100.1', port: 51820, public_key: KEY_32, allowed_ips: ['0.0.0.0/0'] },
        { address: '198.51.100.2', port: 51821, public_key: KEY_32, allowed_ips: ['10.0.0.0/8'] },
      ],
    };
    const after = {
      ...before,
      peers: [{ ...before.peers[0], port: 51822 }, before.peers[1]],
    };

    expect(diffNode(['endpoints', 0], before, after)).toEqual([
      { path: ['endpoints', 0, 'peers', 0, 'port'], value: 51822 },
    ]);
  });

  it('validates TUN CIDR addresses, auto_redirect dependency, and mutually exclusive interface/MAC filters', () => {
    const profile = matchGuidedProfile(NODE_REGISTRY.Inbound, { type: 'tun' });
    const override = profile?.override(true) ?? null;

    expect(
      overrideIssues(
        override,
        {
          type: 'tun',
          tag: 'tun-in',
          address: 'not-a-cidr',
          auto_redirect: true,
          include_interface: ['br-lan'],
          exclude_interface: ['wan'],
          include_mac_address: ['aa:bb:cc:dd:ee:ff'],
          exclude_mac_address: ['11:22:33:44:55:66'],
        },
        {}
      )
    ).toEqual(
      expect.arrayContaining([
        { name: 'address', code: NODE_OVERRIDE_ERROR.TunCidr },
        { name: 'auto_redirect', code: NODE_OVERRIDE_ERROR.TunAutoRedirectRequiresAutoRoute },
        { name: 'exclude_interface', code: NODE_OVERRIDE_ERROR.TunInterfaceFilterConflict },
        { name: 'exclude_mac_address', code: NODE_OVERRIDE_ERROR.TunMacFilterConflict },
      ])
    );

    expect(
      overrideIssues(
        override,
        {
          type: 'tun',
          tag: 'tun-in',
          address: ['172.19.0.1/30', 'fdfe:dcba:9876::1/126'],
          stack: 'mixed',
          auto_route: true,
          auto_redirect: true,
          include_interface: ['br-lan'],
        },
        {}
      )
    ).toEqual([]);
  });

  it('validates TUIC UUID, unsupported uTLS/REALITY, and UDP relay conflicts', () => {
    const profile = matchGuidedProfile(NODE_REGISTRY.Outbound, { type: 'tuic', tls: { enabled: true } });
    const override = profile?.override(true) ?? null;

    expect(
      overrideIssues(
        override,
        {
          type: 'tuic',
          tag: 'tuic-main',
          server: 'tuic.example.com',
          server_port: 443,
          uuid: 'not-a-uuid',
          udp_relay_mode: 'quic',
          udp_over_stream: true,
          tls: { enabled: true, utls: { enabled: true }, reality: { enabled: true } },
        },
        {}
      )
    ).toEqual(
      expect.arrayContaining([
        { name: 'uuid', code: NODE_OVERRIDE_ERROR.TuicUuid },
        { name: 'tls.utls.enabled', code: NODE_OVERRIDE_ERROR.TuicTlsUnsupported },
        { name: 'tls.reality.enabled', code: NODE_OVERRIDE_ERROR.TuicTlsUnsupported },
        { name: 'udp_over_stream', code: NODE_OVERRIDE_ERROR.TuicUdpRelayConflict },
      ])
    );

    expect(
      overrideIssues(
        override,
        {
          type: 'tuic',
          tag: 'tuic-main',
          server: 'tuic.example.com',
          server_port: 443,
          uuid: '01234567-89ab-4cde-8123-456789abcdef',
          password: 'secret',
          congestion_control: 'bbr',
          tls: { enabled: true, server_name: 'tuic.example.com', alpn: ['h3'] },
        },
        {}
      )
    ).toEqual([]);
  });

  it('validates Naive Cronet TLS restrictions and negative concurrency', () => {
    const profile = matchGuidedProfile(NODE_REGISTRY.Outbound, { type: 'naive', tls: { enabled: true } });
    const override = profile?.override(true) ?? null;

    expect(
      overrideIssues(
        override,
        {
          type: 'naive',
          tag: 'naive-main',
          server: 'naive.example.com',
          server_port: 443,
          insecure_concurrency: -1,
          tls: {
            enabled: true,
            insecure: true,
            alpn: ['h2'],
            utls: { enabled: true },
            reality: { enabled: true },
          },
        },
        {}
      )
    ).toEqual(
      expect.arrayContaining([
        { name: 'insecure_concurrency', code: NODE_OVERRIDE_ERROR.NaiveConcurrency },
        { name: 'tls.insecure', code: NODE_OVERRIDE_ERROR.NaiveTlsUnsupported },
        { name: 'tls.alpn', code: NODE_OVERRIDE_ERROR.NaiveTlsUnsupported },
        { name: 'tls.utls.enabled', code: NODE_OVERRIDE_ERROR.NaiveTlsUnsupported },
        { name: 'tls.reality.enabled', code: NODE_OVERRIDE_ERROR.NaiveTlsUnsupported },
      ])
    );

    expect(
      overrideIssues(
        override,
        {
          type: 'naive',
          tag: 'naive-main',
          server: 'naive.example.com',
          server_port: 443,
          username: 'alice',
          password: 'secret',
          quic: true,
          quic_congestion_control: 'bbr',
          tls: { enabled: true, server_name: 'naive.example.com' },
        },
        {}
      )
    ).toEqual([]);
  });

  it('omits default VMess security=auto and alter_id=0 on insert to match vmess:// import', () => {
    expect(
      finalizeVmessInsert({
        type: 'vmess',
        tag: 'vmess-ws',
        server: 'vmess.example.com',
        server_port: 443,
        uuid: '01234567-89ab-4cde-8123-456789abcdef',
        security: 'auto',
        alter_id: 0,
        tls: { enabled: true, server_name: 'vmess.example.com' },
        transport: { type: 'ws', path: '/ws', headers: { Host: 'cdn.example.com' } },
      })
    ).toEqual({
      type: 'vmess',
      tag: 'vmess-ws',
      server: 'vmess.example.com',
      server_port: 443,
      uuid: '01234567-89ab-4cde-8123-456789abcdef',
      tls: { enabled: true, server_name: 'vmess.example.com' },
      transport: { type: 'ws', path: '/ws', headers: { Host: 'cdn.example.com' } },
    });

    expect(finalizeVmessInsert({ type: 'vmess', tag: 'legacy', security: 'aes-128-gcm', alter_id: 64 })).toEqual({
      type: 'vmess',
      tag: 'legacy',
      security: 'aes-128-gcm',
      alter_id: 64,
    });
  });

  it('rejects VLESS Vision flow combined with framing transport, multiplex, or missing TLS', () => {
    const profile = matchGuidedProfile(NODE_REGISTRY.Outbound, { type: 'vless' });
    const override = profile?.override(true) ?? null;

    expect(
      overrideIssues(
        override,
        {
          type: 'vless',
          tag: 'vless-bad',
          server: 'vless.example.com',
          server_port: 443,
          uuid: '01234567-89ab-4cde-8123-456789abcdef',
          flow: 'xtls-rprx-vision',
          tls: { enabled: true, server_name: 'vless.example.com' },
          transport: { type: 'ws', path: '/ws' },
          multiplex: { enabled: true },
        },
        {}
      )
    ).toEqual(
      expect.arrayContaining([
        { name: 'flow', code: NODE_OVERRIDE_ERROR.VlessFlowTransportConflict },
        { name: 'flow', code: NODE_OVERRIDE_ERROR.VlessFlowMultiplexConflict },
      ])
    );

    expect(
      overrideIssues(
        override,
        {
          type: 'vless',
          tag: 'vless-plain',
          server: 'vless.example.com',
          server_port: 443,
          uuid: '01234567-89ab-4cde-8123-456789abcdef',
          flow: 'xtls-rprx-vision',
        },
        {}
      )
    ).toContainEqual({ name: 'flow', code: NODE_OVERRIDE_ERROR.VlessFlowRequiresTls });

    expect(
      overrideIssues(
        override,
        {
          type: 'vless',
          tag: 'vless-ok',
          server: 'vless.example.com',
          server_port: 443,
          uuid: '01234567-89ab-4cde-8123-456789abcdef',
          flow: 'xtls-rprx-vision',
          tls: {
            enabled: true,
            server_name: 'www.example.com',
            utls: { enabled: true, fingerprint: 'chrome' },
            reality: { enabled: true, public_key: 'AAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAA' },
          },
        },
        {}
      )
    ).toEqual([]);
  });
});
