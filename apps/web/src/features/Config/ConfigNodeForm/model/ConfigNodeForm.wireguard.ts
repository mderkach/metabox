import { CONFIG_SECTION, FIELD_KIND, NODE_REGISTRY, nodeSchemaOf, type FieldPlan } from '@entities/Config';

import type { GuidedProfile } from './ConfigNodeForm.guided.types';
import {
  isEmpty,
  NODE_OVERRIDE_ERROR,
  readField,
  type NodeOverride,
  type NodeOverrideIssue,
} from './ConfigNodeForm.overrides';
import { isValidCidrList, isValidWireguardKey } from './ConfigNodeForm.validators';

export const WIREGUARD_PEER_FIELDS: readonly FieldPlan[] = [
  { key: 'peers.0.address', path: ['peers', '0', 'address'], kind: FIELD_KIND.String },
  { key: 'peers.0.port', path: ['peers', '0', 'port'], kind: FIELD_KIND.Int },
  { key: 'peers.0.public_key', path: ['peers', '0', 'public_key'], kind: FIELD_KIND.String },
  { key: 'peers.0.allowed_ips', path: ['peers', '0', 'allowed_ips'], kind: FIELD_KIND.List, listable: true },
  { key: 'peers.0.pre_shared_key', path: ['peers', '0', 'pre_shared_key'], kind: FIELD_KIND.String },
];

export const WIREGUARD_KEEPALIVE_FIELD: FieldPlan = {
  key: 'peers.0.persistent_keepalive_interval',
  path: ['peers', '0', 'persistent_keepalive_interval'],
  kind: FIELD_KIND.Int,
};

const WIREGUARD_ADVANCED = ['listen_port', 'system', 'name', 'udp_timeout', 'workers', 'amnezia', 'peers'] as const;

const WIREGUARD_CREATE_REQUIRED = [
  'tag',
  'address',
  'private_key',
  'peers.0.address',
  'peers.0.port',
  'peers.0.public_key',
  'peers.0.allowed_ips',
] as const;

function wireguardOverride(creating: boolean): NodeOverride {
  return {
    primary: ['tag', 'address', 'private_key', 'mtu', ...WIREGUARD_ADVANCED],
    required: creating
      ? []
      : ['address', 'private_key', 'peers.0.address', 'peers.0.port', 'peers.0.public_key', 'peers.0.allowed_ips'],
    refine: (node, before) => {
      const issues: NodeOverrideIssue[] = [];

      if (creating) {
        for (const name of WIREGUARD_CREATE_REQUIRED) {
          const value = readField(node, name);

          if (isEmpty(value) || (typeof value === 'string' && value.trim() === '')) {
            issues.push({ name, code: NODE_OVERRIDE_ERROR.Required });
          }
        }
      }

      for (const name of ['private_key', 'peers.0.public_key', 'peers.0.pre_shared_key'] as const) {
        const value = readField(node, name);
        const changed = value !== readField(before, name);

        if (!isEmpty(value) && (creating || changed) && !isValidWireguardKey(value)) {
          issues.push({ name, code: NODE_OVERRIDE_ERROR.WireguardKey });
        }
      }

      for (const name of ['address', 'peers.0.allowed_ips'] as const) {
        const value = readField(node, name);
        const changed = JSON.stringify(value) !== JSON.stringify(readField(before, name));

        if (!isEmpty(value) && (creating || changed) && !isValidCidrList(value)) {
          issues.push({ name, code: NODE_OVERRIDE_ERROR.WireguardCidr });
        }
      }

      const peerPort = readField(node, 'peers.0.port');

      if (peerPort === 0 && (creating || peerPort !== readField(before, 'peers.0.port'))) {
        issues.push({ name: 'peers.0.port', code: NODE_OVERRIDE_ERROR.ServerPort });
      }

      const listenPort = readField(node, 'listen_port');
      const detour = readField(node, 'detour');

      if (
        !isEmpty(listenPort) &&
        !isEmpty(detour) &&
        (creating || listenPort !== readField(before, 'listen_port') || detour !== readField(before, 'detour'))
      ) {
        issues.push({ name: 'listen_port', code: NODE_OVERRIDE_ERROR.WireguardDetourConflict });
      }

      return issues;
    },
  };
}

export const WIREGUARD_PROFILE: GuidedProfile = {
  id: 'wireguard',
  section: CONFIG_SECTION.Endpoints,
  registry: NODE_REGISTRY.Endpoint,
  type: 'wireguard',
  available: nodeSchemaOf(NODE_REGISTRY.Endpoint, 'wireguard') !== null,
  matches: (registry, node) => registry === NODE_REGISTRY.Endpoint && node.type === 'wireguard',
  preset: () => ({ type: 'wireguard', tag: '', peers: [{}] }),
  schema: () => nodeSchemaOf(NODE_REGISTRY.Endpoint, 'wireguard'),
  groups: [
    { label: 'localInterface', fields: ['tag', 'address', 'private_key', 'mtu'] },
    { label: 'primaryPeer', fields: [], custom: 'wireguard-peer' },
  ],
  advanced: WIREGUARD_ADVANCED,
  presetFlags: [],
  helpKey: 'wireguardHelp',
  jumpKey: 'wireguardJump',
  advancedHintKey: 'wireguardAdvancedHint',
  override: wireguardOverride,
};
