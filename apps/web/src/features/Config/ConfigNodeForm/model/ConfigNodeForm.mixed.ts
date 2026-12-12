import { CONFIG_SECTION, NODE_REGISTRY, nodeSchemaOf } from '@entities/Config';

import type { GuidedProfile } from './ConfigNodeForm.guided.types';
import {
  isEmpty,
  NODE_OVERRIDE_ERROR,
  readField,
  type NodeOverride,
  type NodeOverrideIssue,
} from './ConfigNodeForm.overrides';

const MIXED_ADVANCED = [
  'bind_interface',
  'sniff',
  'sniff_override_destination',
  'domain_resolver',
  'set_system_proxy',
  'tls',
] as const;

function mixedOverride(creating: boolean): NodeOverride {
  return {
    primary: ['tag', 'listen', 'listen_port', 'users', ...MIXED_ADVANCED],
    required: creating ? [] : ['listen_port'],
    refine: (node, before) => {
      const issues: NodeOverrideIssue[] = [];

      if (creating) {
        for (const name of ['tag', 'listen_port'] as const) {
          const value = readField(node, name);

          if (isEmpty(value) || (typeof value === 'string' && value.trim() === '')) {
            issues.push({ name, code: NODE_OVERRIDE_ERROR.Required });
          }
        }
      }

      const port = readField(node, 'listen_port');

      if (port === 0 && (creating || port !== readField(before, 'listen_port'))) {
        issues.push({ name: 'listen_port', code: NODE_OVERRIDE_ERROR.ListenPort });
      }

      return issues;
    },
  };
}

export const MIXED_PROFILE: GuidedProfile = {
  id: 'mixed',
  section: CONFIG_SECTION.Inbounds,
  registry: NODE_REGISTRY.Inbound,
  type: 'mixed',
  available: nodeSchemaOf(NODE_REGISTRY.Inbound, 'mixed') !== null,
  matches: (registry, node) => registry === NODE_REGISTRY.Inbound && node.type === 'mixed',
  preset: () => ({ type: 'mixed', tag: '', listen: '127.0.0.1' }),
  schema: () => nodeSchemaOf(NODE_REGISTRY.Inbound, 'mixed'),
  groups: [
    {
      label: 'listener',
      fields: ['tag', 'listen', 'listen_port'],
      hostPort: ['listen', 'listen_port'],
      fullWidth: ['tag'],
    },
    { label: 'clientAuth', fields: ['users'], custom: 'mixed-users' },
  ],
  advanced: MIXED_ADVANCED,
  presetFlags: [],
  helpKey: 'mixedHelp',
  jumpKey: 'mixedJump',
  advancedHintKey: 'mixedAdvancedHint',
  override: mixedOverride,
};
