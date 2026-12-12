import { CONFIG_SECTION, FIELD_KIND, HYSTERIA2_SALAMANDER_SCHEMA, NODE_REGISTRY, nodeSchemaOf } from '@entities/Config';
import { isRecord } from '@shared/lib/isRecord';

import type { GuidedProfile } from './ConfigNodeForm.guided.types';
import {
  isEmpty,
  NODE_OVERRIDE_ERROR,
  readField,
  UTLS_FINGERPRINTS,
  type NodeOverride,
  type NodeOverrideIssue,
} from './ConfigNodeForm.overrides';
import {
  base64ByteLength,
  HYSTERIA2_BBR_PROFILES,
  isValidHysteria2ServerPorts,
  SHADOWSOCKS_METHODS,
  SHADOWSOCKS_PLUGINS,
  shadowsocks2022KeyBytes,
  SS2022_KEY_BYTES_128,
} from './ConfigNodeForm.validators';

function requireOnCreate(node: Readonly<Record<string, unknown>>, names: readonly string[]): NodeOverrideIssue[] {
  const issues: NodeOverrideIssue[] = [];

  for (const name of names) {
    const value = readField(node, name);

    if (value === undefined || (typeof value === 'string' && value.trim() === '')) {
      issues.push({ name, code: NODE_OVERRIDE_ERROR.Required });
    }
  }

  return issues;
}

function isEnabledFlagOrObject(value: unknown): boolean {
  return value === true || (isRecord(value) && value.enabled === true);
}

const SHADOWSOCKS_ADVANCED = ['plugin', 'plugin_opts', 'network', 'udp_over_tcp', 'multiplex'] as const;

function shadowsocksOverride(creating: boolean): NodeOverride {
  return {
    primary: ['tag', 'server', 'server_port', 'method', 'password', ...SHADOWSOCKS_ADVANCED],
    showPrimary: (name, node) =>
      name !== 'password' || readField(node, 'method') !== 'none' || !isEmpty(readField(node, 'password')),
    widgets: {
      method: { kind: FIELD_KIND.Enum, options: [...SHADOWSOCKS_METHODS] },
      plugin: { kind: FIELD_KIND.Enum, options: [...SHADOWSOCKS_PLUGINS] },
    },
    required: creating ? [] : ['server', 'server_port', 'method'],
    refine: (node, before) => {
      const issues: NodeOverrideIssue[] = [];
      const method = readField(node, 'method');
      const password = readField(node, 'password');

      if (creating) {
        issues.push(...requireOnCreate(node, ['tag', 'server', 'server_port', 'method']));
        if (method !== 'none' && isEmpty(password)) {
          issues.push({ name: 'password', code: NODE_OVERRIDE_ERROR.Required });
        }
      } else if (method !== 'none' && isEmpty(password) && !isEmpty(readField(before, 'password'))) {
        issues.push({ name: 'password', code: NODE_OVERRIDE_ERROR.Required });
      }

      const port = readField(node, 'server_port');

      if (port === 0 && (creating || readField(before, 'server_port') !== port)) {
        issues.push({ name: 'server_port', code: NODE_OVERRIDE_ERROR.ServerPort });
      }

      const keyBytes = shadowsocks2022KeyBytes(method);

      if (
        keyBytes !== null &&
        typeof password === 'string' &&
        password !== '' &&
        (creating || password !== readField(before, 'password') || method !== readField(before, 'method'))
      ) {
        const segments = password.split(':');

        if (method === '2022-blake3-chacha20-poly1305' && segments.length > 1) {
          issues.push({ name: 'password', code: NODE_OVERRIDE_ERROR.ShadowsocksNoEih });
        } else if (segments.some((segment) => base64ByteLength(segment) !== keyBytes)) {
          issues.push({
            name: 'password',
            code:
              keyBytes === SS2022_KEY_BYTES_128
                ? NODE_OVERRIDE_ERROR.ShadowsocksKey16
                : NODE_OVERRIDE_ERROR.ShadowsocksKey32,
          });
        }
      }

      const plugin = readField(node, 'plugin');
      const pluginOpts = readField(node, 'plugin_opts');

      if (
        !isEmpty(pluginOpts) &&
        isEmpty(plugin) &&
        (creating || pluginOpts !== readField(before, 'plugin_opts') || plugin !== readField(before, 'plugin'))
      ) {
        issues.push({ name: 'plugin_opts', code: NODE_OVERRIDE_ERROR.ShadowsocksPluginOpts });
      }

      const uot = readField(node, 'udp_over_tcp');
      const mux = readField(node, 'multiplex');

      if (
        isEnabledFlagOrObject(uot) &&
        isEnabledFlagOrObject(mux) &&
        (creating ||
          JSON.stringify(uot) !== JSON.stringify(readField(before, 'udp_over_tcp')) ||
          JSON.stringify(mux) !== JSON.stringify(readField(before, 'multiplex')))
      ) {
        issues.push({ name: 'multiplex', code: NODE_OVERRIDE_ERROR.ShadowsocksMuxUotConflict });
      }

      return issues;
    },
  };
}

export const SHADOWSOCKS_PROFILE: GuidedProfile = {
  id: 'shadowsocks',
  section: CONFIG_SECTION.Outbounds,
  registry: NODE_REGISTRY.Outbound,
  type: 'shadowsocks',
  available: nodeSchemaOf(NODE_REGISTRY.Outbound, 'shadowsocks') !== null,
  matches: (registry, node) => registry === NODE_REGISTRY.Outbound && node.type === 'shadowsocks',
  preset: () => ({ type: 'shadowsocks', tag: '' }),
  schema: () => nodeSchemaOf(NODE_REGISTRY.Outbound, 'shadowsocks'),
  groups: [
    {
      label: 'connection',
      fields: ['tag', 'server', 'server_port'],
      hostPort: ['server', 'server_port'],
      fullWidth: ['tag'],
    },
    { label: 'encryption', fields: ['method', 'password'], note: 'shadowsocksEncryption' },
  ],
  advanced: SHADOWSOCKS_ADVANCED,
  presetFlags: [],
  helpKey: 'help',
  jumpKey: 'shadowsocksJump',
  advancedHintKey: 'shadowsocksAdvancedHint',
  override: shadowsocksOverride,
};

const TROJAN_ADVANCED = [
  'transport',
  'tls.utls.fingerprint',
  'tls.alpn',
  'tls.insecure',
  'multiplex',
  'network',
] as const;

const TROJAN_PRESET_FLAGS: readonly string[] = ['tls.enabled'];

function trojanTlsOverride(creating: boolean): NodeOverride {
  return {
    primary: [
      'tag',
      'server',
      'server_port',
      'password',
      'tls.server_name',
      ...TROJAN_ADVANCED,
      ...(creating ? TROJAN_PRESET_FLAGS : []),
    ],
    showPrimary: (name) => !TROJAN_PRESET_FLAGS.includes(name),
    widgets: {
      'tls.utls.fingerprint': { kind: FIELD_KIND.Enum, options: UTLS_FINGERPRINTS },
    },
    required: creating ? [] : ['server', 'server_port', 'password'],
    refine: (node, before) => {
      const issues: NodeOverrideIssue[] = creating
        ? requireOnCreate(node, ['tag', 'server', 'server_port', 'password'])
        : [];
      const port = readField(node, 'server_port');

      if (port === 0 && (creating || readField(before, 'server_port') !== port)) {
        issues.push({ name: 'server_port', code: NODE_OVERRIDE_ERROR.ServerPort });
      }

      return issues;
    },
  };
}

export const TROJAN_TLS_PROFILE: GuidedProfile = {
  id: 'trojan-tls',
  section: CONFIG_SECTION.Outbounds,
  registry: NODE_REGISTRY.Outbound,
  type: 'trojan',
  available: nodeSchemaOf(NODE_REGISTRY.Outbound, 'trojan') !== null,
  matches: (registry, node) =>
    registry === NODE_REGISTRY.Outbound &&
    node.type === 'trojan' &&
    readField(node, 'tls.enabled') === true &&
    readField(node, 'tls.reality.enabled') !== true,
  preset: () => ({ type: 'trojan', tag: '', tls: { enabled: true } }),
  schema: () => nodeSchemaOf(NODE_REGISTRY.Outbound, 'trojan'),
  groups: [
    {
      label: 'connection',
      fields: ['tag', 'server', 'server_port', 'password'],
      hostPort: ['server', 'server_port'],
      fullWidth: ['tag', 'password'],
    },
    { label: 'tls', fields: ['tls.server_name'], note: 'trojanTls' },
  ],
  advanced: TROJAN_ADVANCED,
  presetFlags: TROJAN_PRESET_FLAGS,
  helpKey: 'help',
  jumpKey: 'trojanJump',
  advancedHintKey: 'trojanAdvancedHint',
  override: trojanTlsOverride,
};

const HYSTERIA2_ADVANCED = [
  'up_mbps',
  'down_mbps',
  'hop_interval',
  'hop_interval_max',
  'bbr_profile',
  'tls.insecure',
  'network',
] as const;

const HYSTERIA2_PRESET_FLAGS: readonly string[] = ['tls.enabled'];

function hysteria2Override(creating: boolean): NodeOverride {
  return {
    primary: [
      'tag',
      'server',
      'server_port',
      'server_ports',
      'password',
      'tls.server_name',
      'tls.alpn',
      'obfs.type',
      'obfs.password',
      ...HYSTERIA2_ADVANCED,
      ...(creating ? HYSTERIA2_PRESET_FLAGS : []),
    ],
    showPrimary: (name) => !HYSTERIA2_PRESET_FLAGS.includes(name),
    widgets: {
      bbr_profile: { kind: FIELD_KIND.Enum, options: [...HYSTERIA2_BBR_PROFILES] },
    },
    required: creating ? [] : ['server', 'password'],
    refine: (node, before) => {
      const issues: NodeOverrideIssue[] = creating ? requireOnCreate(node, ['tag', 'server', 'password']) : [];
      const port = readField(node, 'server_port');
      const ports = readField(node, 'server_ports');
      const hasPort = !isEmpty(port);
      const hasPorts = !isEmpty(ports);
      const portChanged = port !== readField(before, 'server_port');
      const portsChanged = JSON.stringify(ports) !== JSON.stringify(readField(before, 'server_ports'));

      if (hasPort && hasPorts && (creating || portChanged || portsChanged)) {
        issues.push({ name: 'server_ports', code: NODE_OVERRIDE_ERROR.Hysteria2PortConflict });
      } else if (
        !hasPort &&
        !hasPorts &&
        (creating || !isEmpty(readField(before, 'server_port')) || !isEmpty(readField(before, 'server_ports')))
      ) {
        issues.push({ name: 'server_port', code: NODE_OVERRIDE_ERROR.Hysteria2PortRequired });
      }

      if (port === 0 && (creating || portChanged)) {
        issues.push({ name: 'server_port', code: NODE_OVERRIDE_ERROR.ServerPort });
      }

      if (hasPorts && (creating || portsChanged) && !isValidHysteria2ServerPorts(ports)) {
        issues.push({ name: 'server_ports', code: NODE_OVERRIDE_ERROR.Hysteria2ServerPorts });
      }

      const obfsType = readField(node, 'obfs.type');
      const obfsPassword = readField(node, 'obfs.password');

      if (
        obfsType === 'salamander' &&
        isEmpty(obfsPassword) &&
        (creating || obfsType !== readField(before, 'obfs.type') || obfsPassword !== readField(before, 'obfs.password'))
      ) {
        issues.push({ name: 'obfs.password', code: NODE_OVERRIDE_ERROR.Required });
      }

      return issues;
    },
  };
}

export const HYSTERIA2_PROFILE: GuidedProfile = {
  id: 'hysteria2',
  section: CONFIG_SECTION.Outbounds,
  registry: NODE_REGISTRY.Outbound,
  type: 'hysteria2',
  available: true,
  matches: (registry, node) => {
    const obfsType = readField(node, 'obfs.type');

    return (
      registry === NODE_REGISTRY.Outbound &&
      node.type === 'hysteria2' &&
      readField(node, 'tls.enabled') === true &&
      node.realm === undefined &&
      (obfsType === undefined || obfsType === 'salamander')
    );
  },
  preset: () => ({ type: 'hysteria2', tag: '', tls: { enabled: true } }),
  schema: () => HYSTERIA2_SALAMANDER_SCHEMA,
  groups: [
    {
      label: 'connection',
      fields: ['tag', 'server', 'server_port', 'server_ports', 'password'],
      hostPort: ['server', 'server_port'],
      fullWidth: ['tag', 'server_ports', 'password'],
    },
    { label: 'tls', fields: ['tls.server_name', 'tls.alpn'] },
    { label: 'obfuscation', fields: ['obfs.type', 'obfs.password'], custom: 'hysteria2-obfs' },
  ],
  advanced: HYSTERIA2_ADVANCED,
  presetFlags: HYSTERIA2_PRESET_FLAGS,
  helpKey: 'help',
  jumpKey: 'hysteria2Jump',
  advancedHintKey: 'hysteria2AdvancedHint',
  override: hysteria2Override,
};

const DIRECT_ADVANCED = [
  'bind_interface',
  'inet4_bind_address',
  'inet6_bind_address',
  'routing_mark',
  'domain_resolver',
  'connect_timeout',
  'network_strategy',
  'network_type',
  'fallback_network_type',
  'fallback_delay',
  'tcp_fast_open',
  'tcp_multi_path',
  'disable_tcp_keep_alive',
  'tcp_keep_alive',
  'tcp_keep_alive_interval',
  'udp_fragment',
  'reuse_addr',
  'netns',
  'protect_path',
] as const;

function directOverride(creating: boolean): NodeOverride {
  return {
    primary: ['tag', 'detour', ...DIRECT_ADVANCED],
    // Omit unsupported `detour` unless already present in a legacy config so it stays out of Advanced settings.
    showPrimary: (name, node) => name !== 'detour' || !isEmpty(readField(node, 'detour')),
    refine: (node, before) => {
      const issues: NodeOverrideIssue[] = creating ? requireOnCreate(node, ['tag']) : [];
      const detour = readField(node, 'detour');

      if (!isEmpty(detour) && (creating || detour !== readField(before, 'detour'))) {
        issues.push({ name: 'detour', code: NODE_OVERRIDE_ERROR.DirectDetourUnsupported });
      }

      return issues;
    },
  };
}

export const DIRECT_PROFILE: GuidedProfile = {
  id: 'direct',
  section: CONFIG_SECTION.Outbounds,
  registry: NODE_REGISTRY.Outbound,
  type: 'direct',
  available: nodeSchemaOf(NODE_REGISTRY.Outbound, 'direct') !== null,
  matches: (registry, node) => registry === NODE_REGISTRY.Outbound && node.type === 'direct',
  preset: () => ({ type: 'direct', tag: '' }),
  schema: () => nodeSchemaOf(NODE_REGISTRY.Outbound, 'direct'),
  groups: [{ label: 'outbound', fields: ['tag', 'detour'], note: 'directOutbound' }],
  advanced: DIRECT_ADVANCED,
  presetFlags: [],
  helpKey: 'directHelp',
  jumpKey: 'directJump',
  advancedHintKey: 'directAdvancedHint',
  override: directOverride,
};
