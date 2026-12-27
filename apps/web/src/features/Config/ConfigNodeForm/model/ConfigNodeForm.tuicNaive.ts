import { CONFIG_SECTION, FIELD_KIND, NODE_REGISTRY, nodeSchemaOf } from '@entities/Config';

import type { GuidedProfile } from './ConfigNodeForm.guided.types';
import {
  isEmpty,
  NODE_OVERRIDE_ERROR,
  readField,
  type NodeOverride,
  type NodeOverrideIssue,
} from './ConfigNodeForm.overrides';
import {
  isValidUuid,
  NAIVE_QUIC_CONGESTION_CONTROLS,
  TUIC_CONGESTION_CONTROLS,
  TUIC_UDP_RELAY_MODES,
} from './ConfigNodeForm.validators';

const TUIC_PRESET_FLAGS: readonly string[] = ['tls.enabled'];

const TUIC_ADVANCED = [
  'udp_over_stream',
  'heartbeat',
  'idle_timeout',
  'network',
  'tls.insecure',
  'tls.certificate',
  'tls.ech',
] as const;

const NAIVE_PRESET_FLAGS: readonly string[] = ['tls.enabled'];

const NAIVE_ADVANCED = [
  'extra_headers',
  'udp_over_tcp',
  'stream_receive_window',
  'quic_session_receive_window',
  'tls.certificate',
  'tls.certificate_path',
  'tls.ech',
] as const;

const NAIVE_UNSUPPORTED_TLS_BOOLS = [
  'tls.disable_sni',
  'tls.insecure',
  'tls.fragment',
  'tls.record_fragment',
  'tls.kernel_tx',
  'tls.kernel_rx',
  'tls.utls.enabled',
  'tls.reality.enabled',
] as const;

const NAIVE_UNSUPPORTED_TLS_VALUES = [
  'tls.alpn',
  'tls.min_version',
  'tls.max_version',
  'tls.cipher_suites',
  'tls.curve_preferences',
  'tls.client_certificate',
  'tls.client_certificate_path',
  'tls.client_key',
  'tls.client_key_path',
] as const;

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

function changedValue(
  node: Readonly<Record<string, unknown>>,
  before: Readonly<Record<string, unknown>>,
  name: string
): boolean {
  return JSON.stringify(readField(node, name)) !== JSON.stringify(readField(before, name));
}

function tuicOverride(creating: boolean): NodeOverride {
  return {
    primary: [
      'tag',
      'server',
      'server_port',
      'uuid',
      'password',
      'tls.server_name',
      'tls.alpn',
      'congestion_control',
      'udp_relay_mode',
      'zero_rtt_handshake',
      ...TUIC_ADVANCED,
      ...(creating ? TUIC_PRESET_FLAGS : []),
    ],
    showPrimary: (name) => !TUIC_PRESET_FLAGS.includes(name),
    widgets: {
      congestion_control: { kind: FIELD_KIND.Enum, options: [...TUIC_CONGESTION_CONTROLS] },
      udp_relay_mode: { kind: FIELD_KIND.Enum, options: [...TUIC_UDP_RELAY_MODES] },
    },
    required: creating ? [] : ['server', 'server_port', 'uuid'],
    refine: (node, before) => {
      const issues: NodeOverrideIssue[] = creating
        ? requireOnCreate(node, ['tag', 'server', 'server_port', 'uuid'])
        : [];
      const port = readField(node, 'server_port');

      if (port === 0 && (creating || port !== readField(before, 'server_port'))) {
        issues.push({ name: 'server_port', code: NODE_OVERRIDE_ERROR.ServerPort });
      }

      const uuid = readField(node, 'uuid');

      if (!isEmpty(uuid) && (creating || uuid !== readField(before, 'uuid')) && !isValidUuid(uuid)) {
        issues.push({ name: 'uuid', code: NODE_OVERRIDE_ERROR.TuicUuid });
      }

      for (const path of ['tls.utls.enabled', 'tls.reality.enabled'] as const) {
        if (readField(node, path) === true && (creating || readField(node, path) !== readField(before, path))) {
          issues.push({ name: path, code: NODE_OVERRIDE_ERROR.TuicTlsUnsupported });
        }
      }

      const udpOverStream = readField(node, 'udp_over_stream');
      const udpRelayMode = readField(node, 'udp_relay_mode');

      if (
        udpOverStream === true &&
        !isEmpty(udpRelayMode) &&
        (creating || changedValue(node, before, 'udp_over_stream') || changedValue(node, before, 'udp_relay_mode'))
      ) {
        issues.push({ name: 'udp_over_stream', code: NODE_OVERRIDE_ERROR.TuicUdpRelayConflict });
      }

      return issues;
    },
  };
}

export const TUIC_PROFILE: GuidedProfile = {
  id: 'tuic',
  section: CONFIG_SECTION.Outbounds,
  registry: NODE_REGISTRY.Outbound,
  type: 'tuic',
  available: nodeSchemaOf(NODE_REGISTRY.Outbound, 'tuic') !== null,
  matches: (registry, node) => registry === NODE_REGISTRY.Outbound && node.type === 'tuic',
  preset: () => ({ type: 'tuic', tag: '', tls: { enabled: true } }),
  schema: () => nodeSchemaOf(NODE_REGISTRY.Outbound, 'tuic'),
  groups: [
    {
      label: 'connection',
      fields: ['tag', 'server', 'server_port', 'uuid', 'password'],
      hostPort: ['server', 'server_port'],
      fullWidth: ['tag', 'uuid', 'password'],
    },
    { label: 'tls', fields: ['tls.server_name', 'tls.alpn'], note: 'tuicTls' },
    { label: 'tuicQuic', fields: ['congestion_control', 'udp_relay_mode', 'zero_rtt_handshake'] },
  ],
  advanced: TUIC_ADVANCED,
  presetFlags: TUIC_PRESET_FLAGS,
  helpKey: 'help',
  jumpKey: 'tuicJump',
  advancedHintKey: 'tuicAdvancedHint',
  override: tuicOverride,
};

function naiveOverride(creating: boolean): NodeOverride {
  return {
    primary: [
      'tag',
      'server',
      'server_port',
      'username',
      'password',
      'tls.server_name',
      'quic',
      'quic_congestion_control',
      'insecure_concurrency',
      ...NAIVE_ADVANCED,
      ...(creating ? NAIVE_PRESET_FLAGS : []),
    ],
    showPrimary: (name) => !NAIVE_PRESET_FLAGS.includes(name),
    widgets: {
      quic_congestion_control: { kind: FIELD_KIND.Enum, options: [...NAIVE_QUIC_CONGESTION_CONTROLS] },
    },
    required: creating ? [] : ['server', 'server_port'],
    refine: (node, before) => {
      const issues: NodeOverrideIssue[] = creating ? requireOnCreate(node, ['tag', 'server', 'server_port']) : [];
      const port = readField(node, 'server_port');

      if (port === 0 && (creating || port !== readField(before, 'server_port'))) {
        issues.push({ name: 'server_port', code: NODE_OVERRIDE_ERROR.ServerPort });
      }

      const concurrency = readField(node, 'insecure_concurrency');

      if (
        typeof concurrency === 'number' &&
        concurrency < 0 &&
        (creating || concurrency !== readField(before, 'insecure_concurrency'))
      ) {
        issues.push({ name: 'insecure_concurrency', code: NODE_OVERRIDE_ERROR.NaiveConcurrency });
      }

      for (const path of NAIVE_UNSUPPORTED_TLS_BOOLS) {
        if (readField(node, path) === true && (creating || readField(node, path) !== readField(before, path))) {
          issues.push({ name: path, code: NODE_OVERRIDE_ERROR.NaiveTlsUnsupported });
        }
      }

      for (const path of NAIVE_UNSUPPORTED_TLS_VALUES) {
        if (!isEmpty(readField(node, path)) && (creating || changedValue(node, before, path))) {
          issues.push({ name: path, code: NODE_OVERRIDE_ERROR.NaiveTlsUnsupported });
        }
      }

      return issues;
    },
  };
}

export const NAIVE_PROFILE: GuidedProfile = {
  id: 'naive',
  section: CONFIG_SECTION.Outbounds,
  registry: NODE_REGISTRY.Outbound,
  type: 'naive',
  available: nodeSchemaOf(NODE_REGISTRY.Outbound, 'naive') !== null,
  matches: (registry, node) => registry === NODE_REGISTRY.Outbound && node.type === 'naive',
  preset: () => ({ type: 'naive', tag: '', tls: { enabled: true } }),
  schema: () => nodeSchemaOf(NODE_REGISTRY.Outbound, 'naive'),
  groups: [
    {
      label: 'connection',
      fields: ['tag', 'server', 'server_port', 'username', 'password'],
      hostPort: ['server', 'server_port'],
      fullWidth: ['tag', 'username', 'password'],
    },
    { label: 'tls', fields: ['tls.server_name'], note: 'naiveTls' },
    { label: 'naiveTransport', fields: ['quic', 'quic_congestion_control', 'insecure_concurrency'] },
  ],
  advanced: NAIVE_ADVANCED,
  presetFlags: NAIVE_PRESET_FLAGS,
  helpKey: 'help',
  jumpKey: 'naiveJump',
  advancedHintKey: 'naiveAdvancedHint',
  override: naiveOverride,
};
