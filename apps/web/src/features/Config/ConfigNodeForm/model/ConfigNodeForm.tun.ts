import { CONFIG_SECTION, FIELD_KIND, NODE_REGISTRY, nodeSchemaOf } from '@entities/Config';

import type { GuidedProfile } from './ConfigNodeForm.guided.types';
import {
  isEmpty,
  NODE_OVERRIDE_ERROR,
  readField,
  type NodeOverride,
  type NodeOverrideIssue,
} from './ConfigNodeForm.overrides';
import { isValidCidrList, TUN_DNS_MODES, TUN_STACKS } from './ConfigNodeForm.validators';

const TUN_ADVANCED = [
  'dns_mode',
  'dns_address',
  'netns',
  'route_address',
  'route_exclude_address',
  'route_address_set',
  'route_exclude_address_set',
  'include_interface',
  'exclude_interface',
  'include_mac_address',
  'exclude_mac_address',
  'exclude_mptcp',
  'udp_timeout',
  'udp_mapping',
  'udp_filtering',
  'udp_nat_max',
] as const;

function changedValue(
  node: Readonly<Record<string, unknown>>,
  before: Readonly<Record<string, unknown>>,
  name: string
): boolean {
  return JSON.stringify(readField(node, name)) !== JSON.stringify(readField(before, name));
}

function tunOverride(creating: boolean): NodeOverride {
  return {
    primary: [
      'tag',
      'address',
      'interface_name',
      'mtu',
      'stack',
      'auto_route',
      'strict_route',
      'auto_redirect',
      ...TUN_ADVANCED,
    ],
    widgets: {
      stack: { kind: FIELD_KIND.Enum, options: [...TUN_STACKS] },
      dns_mode: { kind: FIELD_KIND.Enum, options: [...TUN_DNS_MODES] },
    },
    required: creating ? [] : ['address'],
    refine: (node, before) => {
      const issues: NodeOverrideIssue[] = [];

      if (creating) {
        for (const name of ['tag', 'address'] as const) {
          const value = readField(node, name);

          if (isEmpty(value) || (typeof value === 'string' && value.trim() === '')) {
            issues.push({ name, code: NODE_OVERRIDE_ERROR.Required });
          }
        }
      }

      const address = readField(node, 'address');

      if (!isEmpty(address) && (creating || changedValue(node, before, 'address')) && !isValidCidrList(address)) {
        issues.push({ name: 'address', code: NODE_OVERRIDE_ERROR.TunCidr });
      }

      const autoRoute = readField(node, 'auto_route');
      const autoRedirect = readField(node, 'auto_redirect');

      if (
        autoRedirect === true &&
        autoRoute !== true &&
        (creating ||
          autoRedirect !== readField(before, 'auto_redirect') ||
          autoRoute !== readField(before, 'auto_route'))
      ) {
        issues.push({ name: 'auto_redirect', code: NODE_OVERRIDE_ERROR.TunAutoRedirectRequiresAutoRoute });
      }

      const includeInterface = readField(node, 'include_interface');
      const excludeInterface = readField(node, 'exclude_interface');

      if (
        !isEmpty(includeInterface) &&
        !isEmpty(excludeInterface) &&
        (creating || changedValue(node, before, 'include_interface') || changedValue(node, before, 'exclude_interface'))
      ) {
        issues.push({ name: 'exclude_interface', code: NODE_OVERRIDE_ERROR.TunInterfaceFilterConflict });
      }

      const includeMac = readField(node, 'include_mac_address');
      const excludeMac = readField(node, 'exclude_mac_address');

      if (
        !isEmpty(includeMac) &&
        !isEmpty(excludeMac) &&
        (creating ||
          changedValue(node, before, 'include_mac_address') ||
          changedValue(node, before, 'exclude_mac_address'))
      ) {
        issues.push({ name: 'exclude_mac_address', code: NODE_OVERRIDE_ERROR.TunMacFilterConflict });
      }

      return issues;
    },
  };
}

export const TUN_PROFILE: GuidedProfile = {
  id: 'tun',
  section: CONFIG_SECTION.Inbounds,
  registry: NODE_REGISTRY.Inbound,
  type: 'tun',
  available: nodeSchemaOf(NODE_REGISTRY.Inbound, 'tun') !== null,
  matches: (registry, node) => registry === NODE_REGISTRY.Inbound && node.type === 'tun',
  preset: () => ({ type: 'tun', tag: '' }),
  schema: () => nodeSchemaOf(NODE_REGISTRY.Inbound, 'tun'),
  calloutKey: 'tunInterception',
  groups: [
    {
      label: 'tunInterface',
      fields: ['tag', 'address', 'interface_name', 'mtu', 'stack'],
      note: 'tunInterface',
    },
    {
      label: 'tunRouting',
      fields: ['auto_route', 'strict_route', 'auto_redirect'],
      note: 'tunRouting',
    },
  ],
  advanced: TUN_ADVANCED,
  presetFlags: [],
  helpKey: 'tunHelp',
  jumpKey: 'tunJump',
  advancedHintKey: 'tunAdvancedHint',
  override: tunOverride,
};
