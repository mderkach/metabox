import {
  CONFIG_SECTION,
  FIELD_KIND,
  NODE_REGISTRY,
  nodeSchemaOf,
  supportsVlessRealityHybridKeyShare,
  type NodeRegistry,
} from '@entities/Config';
import { isRecord } from '@shared/lib/isRecord';

import type { GuidedProfile } from './ConfigNodeForm.guided.types';
import {
  isEmpty,
  NODE_OVERRIDE_ERROR,
  nodeOverrideOf,
  readField,
  UTLS_FINGERPRINTS,
  type NodeOverride,
  type NodeOverrideIssue,
} from './ConfigNodeForm.overrides';
import { V2RAY_PACKET_ENCODINGS, VLESS_GUIDED_TRANSPORTS, VMESS_SECURITIES } from './ConfigNodeForm.validators';

const VMESS_ADVANCED = [
  'packet_encoding',
  'global_padding',
  'authenticated_length',
  'multiplex',
  'tls.alpn',
  'tls.insecure',
  'network',
] as const;

const VLESS_GUIDED_ADVANCED = [
  'packet_encoding',
  'encryption',
  'multiplex',
  'tls.alpn',
  'tls.insecure',
  'network',
] as const;

const VLESS_FLOWS = ['', 'xtls-rprx-vision'] as const;
const VLESS_REALITY_FORBIDDEN_BOOLS = ['tls.ech.enabled', 'tls.disable_sni'] as const;
const VLESS_GUIDED_TRANSPORT_SET: ReadonlySet<string> = new Set(VLESS_GUIDED_TRANSPORTS);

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

/** Omits default `security: "auto"` and `alter_id: 0` so staged VMess JSON matches `vmess://` import. */
export function finalizeVmessInsert(node: Record<string, unknown>): Record<string, unknown> {
  const next = { ...node };

  if (next.security === 'auto' || next.security === '') {
    delete next.security;
  }

  if (next.alter_id === 0) {
    delete next.alter_id;
  }

  return next;
}

function vmessOverride(creating: boolean): NodeOverride {
  return {
    primary: [
      'tag',
      'server',
      'server_port',
      'uuid',
      'security',
      'alter_id',
      'tls.enabled',
      'tls.server_name',
      'tls.utls.enabled',
      'tls.utls.fingerprint',
      'transport',
      ...VMESS_ADVANCED,
    ],
    widgets: {
      security: { kind: FIELD_KIND.Enum, options: [...VMESS_SECURITIES] },
      packet_encoding: { kind: FIELD_KIND.Enum, options: [...V2RAY_PACKET_ENCODINGS] },
      'tls.utls.fingerprint': { kind: FIELD_KIND.Enum, options: UTLS_FINGERPRINTS },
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

      const alterId = readField(node, 'alter_id');

      if (typeof alterId === 'number' && alterId < 0 && (creating || alterId !== readField(before, 'alter_id'))) {
        issues.push({ name: 'alter_id', code: NODE_OVERRIDE_ERROR.VmessAlterId });
      }

      return issues;
    },
  };
}

export const VMESS_PROFILE: GuidedProfile = {
  id: 'vmess',
  section: CONFIG_SECTION.Outbounds,
  registry: NODE_REGISTRY.Outbound,
  type: 'vmess',
  available: nodeSchemaOf(NODE_REGISTRY.Outbound, 'vmess') !== null,
  matches: (registry, node) => registry === NODE_REGISTRY.Outbound && node.type === 'vmess',
  preset: () => ({ type: 'vmess', tag: '' }),
  finalizeInsert: finalizeVmessInsert,
  schema: () => nodeSchemaOf(NODE_REGISTRY.Outbound, 'vmess'),
  groups: [
    {
      label: 'connection',
      fields: ['tag', 'server', 'server_port', 'uuid', 'security', 'alter_id'],
      hostPort: ['server', 'server_port'],
      fullWidth: ['tag', 'uuid', 'security', 'alter_id'],
      note: 'vmessAlterId',
    },
    { label: 'tls', fields: ['tls.enabled', 'tls.server_name', 'tls.utls.enabled', 'tls.utls.fingerprint'] },
    { label: 'transport', fields: ['transport'], custom: 'v2ray-transport' },
  ],
  advanced: VMESS_ADVANCED,
  presetFlags: [],
  helpKey: 'help',
  jumpKey: 'vmessJump',
  advancedHintKey: 'vmessAdvancedHint',
  override: vmessOverride,
};

function isGuidedNonXhttpVless(registry: NodeRegistry, node: Readonly<Record<string, unknown>>): boolean {
  if (registry !== NODE_REGISTRY.Outbound || node.type !== 'vless') return false;

  const transportType = readField(node, 'transport.type');

  if (transportType === undefined) return true;

  return typeof transportType === 'string' && VLESS_GUIDED_TRANSPORT_SET.has(transportType);
}

const baseVlessOverride = nodeOverrideOf(NODE_REGISTRY.Outbound, 'vless');

function vlessGuidedOverride(creating: boolean): NodeOverride {
  const hybrid = supportsVlessRealityHybridKeyShare();

  return {
    primary: [
      'tag',
      'server',
      'server_port',
      'uuid',
      'flow',
      'tls.enabled',
      'tls.server_name',
      'tls.utls.enabled',
      'tls.utls.fingerprint',
      'tls.reality.enabled',
      'tls.reality.public_key',
      'tls.reality.short_id',
      ...(hybrid ? ['tls.reality.support_x25519mlkem768'] : []),
      'transport',
      ...VLESS_GUIDED_ADVANCED,
    ],
    widgets: {
      flow: { kind: FIELD_KIND.Enum, options: [...VLESS_FLOWS] },
      packet_encoding: { kind: FIELD_KIND.Enum, options: [...V2RAY_PACKET_ENCODINGS] },
      'tls.utls.fingerprint': { kind: FIELD_KIND.Enum, options: UTLS_FINGERPRINTS },
    },
    required: creating ? [] : ['server', 'server_port', 'uuid'],
    refine: (node, before) => {
      const inherited = baseVlessOverride?.refine?.(node, before) ?? [];
      const issues: NodeOverrideIssue[] = [...inherited];

      if (creating) {
        issues.push(...requireOnCreate(node, ['tag', 'server', 'server_port', 'uuid']));
      }

      const port = readField(node, 'server_port');

      if (port === 0 && (creating || port !== readField(before, 'server_port'))) {
        issues.push({ name: 'server_port', code: NODE_OVERRIDE_ERROR.ServerPort });
      }

      const tlsEnabled = readField(node, 'tls.enabled') === true;
      const realityEnabled = tlsEnabled && readField(node, 'tls.reality.enabled') === true;

      if (realityEnabled) {
        if (creating) {
          issues.push(...requireOnCreate(node, ['tls.server_name', 'tls.reality.public_key']));
        }

        if (readField(node, 'tls.utls.enabled') !== true) {
          issues.push({ name: 'tls.utls.enabled', code: NODE_OVERRIDE_ERROR.VlessRealityRequiresUtls });
        }

        for (const path of VLESS_REALITY_FORBIDDEN_BOOLS) {
          if (readField(node, path) === true && (creating || readField(node, path) !== readField(before, path))) {
            issues.push({ name: path, code: NODE_OVERRIDE_ERROR.VlessRealityTlsConflict });
          }
        }

        if (
          !isEmpty(readField(node, 'tls.spoof')) &&
          (creating || readField(node, 'tls.spoof') !== readField(before, 'tls.spoof'))
        ) {
          issues.push({ name: 'tls.spoof', code: NODE_OVERRIDE_ERROR.VlessRealityTlsConflict });
        }
      }

      const flow = readField(node, 'flow');
      const hasFlow = typeof flow === 'string' && flow.trim() !== '';
      const transport = readField(node, 'transport');
      const hasTransport = isRecord(transport) && typeof transport.type === 'string' && transport.type !== '';
      const multiplex = readField(node, 'multiplex');
      const encryption = readField(node, 'encryption');

      if (hasFlow && hasTransport) {
        issues.push({ name: 'flow', code: NODE_OVERRIDE_ERROR.VlessFlowTransportConflict });
      }

      if (hasFlow && isEnabledFlagOrObject(multiplex)) {
        issues.push({ name: 'flow', code: NODE_OVERRIDE_ERROR.VlessFlowMultiplexConflict });
      }

      if (hasFlow && !tlsEnabled && isEmpty(encryption)) {
        issues.push({ name: 'flow', code: NODE_OVERRIDE_ERROR.VlessFlowRequiresTls });
      }

      return issues;
    },
  };
}

export const VLESS_GUIDED_PROFILE: GuidedProfile = {
  id: 'vless',
  section: CONFIG_SECTION.Outbounds,
  registry: NODE_REGISTRY.Outbound,
  type: 'vless',
  available: nodeSchemaOf(NODE_REGISTRY.Outbound, 'vless') !== null,
  matches: isGuidedNonXhttpVless,
  preset: () => ({
    type: 'vless',
    tag: '',
    flow: 'xtls-rprx-vision',
    tls: {
      enabled: true,
      utls: { enabled: true, fingerprint: 'chrome' },
      reality: { enabled: true },
    },
  }),
  schema: () => nodeSchemaOf(NODE_REGISTRY.Outbound, 'vless'),
  groups: [
    {
      label: 'connection',
      fields: ['tag', 'server', 'server_port', 'uuid', 'flow'],
      hostPort: ['server', 'server_port'],
      fullWidth: ['tag', 'uuid', 'flow'],
    },
    { label: 'vlessSecurity', fields: [], custom: 'vless-security' },
    { label: 'transport', fields: ['transport'], custom: 'v2ray-transport' },
  ],
  advanced: VLESS_GUIDED_ADVANCED,
  presetFlags: [],
  helpKey: 'help',
  jumpKey: 'vlessJump',
  advancedHintKey: 'vlessAdvancedHint',
  override: vlessGuidedOverride,
};
