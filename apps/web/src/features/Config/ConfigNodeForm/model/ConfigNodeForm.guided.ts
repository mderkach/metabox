import {
  CONFIG_SECTION,
  NODE_REGISTRY,
  VLESS_XHTTP_SCHEMA,
  type GenericSection,
  type NodeRegistry,
} from '@entities/Config';

import type { GuidedProfile, GuidedProfileId } from './ConfigNodeForm.guided.types';
import { MIXED_PROFILE } from './ConfigNodeForm.mixed';
import { DIRECT_PROFILE, HYSTERIA2_PROFILE, SHADOWSOCKS_PROFILE, TROJAN_TLS_PROFILE } from './ConfigNodeForm.outbounds';
import { NAIVE_PROFILE, TUIC_PROFILE } from './ConfigNodeForm.tuicNaive';
import { TUN_PROFILE } from './ConfigNodeForm.tun';
import {
  HAS_VLESS_XHTTP_FORM,
  isVlessRealityXhttp,
  VLESS_XHTTP_ADVANCED,
  vlessRealityXhttpPreset,
  vlessXhttpOverride,
  withVlessXhttpDefaults,
} from './ConfigNodeForm.vlessXhttp';
import { VLESS_GUIDED_PROFILE, VMESS_PROFILE } from './ConfigNodeForm.vmessVless';
import { WIREGUARD_PROFILE } from './ConfigNodeForm.wireguard';

export type { GuidedGroup, GuidedGroupKind, GuidedProfile, GuidedProfileId } from './ConfigNodeForm.guided.types';

const VLESS_XHTTP_PROFILE: GuidedProfile = {
  id: 'vless-reality-xhttp',
  section: CONFIG_SECTION.Outbounds,
  registry: NODE_REGISTRY.Outbound,
  type: 'vless',
  available: HAS_VLESS_XHTTP_FORM,
  transport: 'xhttp',
  matches: isVlessRealityXhttp,
  preset: vlessRealityXhttpPreset,
  finalizeInsert: withVlessXhttpDefaults,
  schema: () => VLESS_XHTTP_SCHEMA,
  groups: [
    {
      label: 'connection',
      fields: ['tag', 'server', 'server_port', 'uuid'],
      hostPort: ['server', 'server_port'],
      fullWidth: ['tag', 'uuid'],
    },
    { label: 'reality', fields: ['tls.server_name', 'tls.reality.public_key', 'tls.reality.short_id'] },
    { label: 'xhttp', fields: ['transport.path'] },
  ],
  advanced: VLESS_XHTTP_ADVANCED,
  presetFlags: ['tls.enabled', 'tls.reality.enabled', 'tls.utls.enabled'],
  helpKey: 'help',
  jumpKey: 'jump',
  advancedHintKey: 'advancedHint',
  override: vlessXhttpOverride,
};

/**
 * All guided manual profiles in display order. More specific predicates
 * (`vless-reality-xhttp`, `trojan-tls`, `hysteria2`) precede general ones.
 */
export const GUIDED_PROFILES: readonly GuidedProfile[] = [
  VLESS_XHTTP_PROFILE,
  VLESS_GUIDED_PROFILE,
  VMESS_PROFILE,
  SHADOWSOCKS_PROFILE,
  TROJAN_TLS_PROFILE,
  HYSTERIA2_PROFILE,
  TUIC_PROFILE,
  NAIVE_PROFILE,
  DIRECT_PROFILE,
  WIREGUARD_PROFILE,
  MIXED_PROFILE,
  TUN_PROFILE,
];

export function guidedProfilesForSection(section: GenericSection): readonly GuidedProfile[] {
  return GUIDED_PROFILES.filter((profile) => profile.section === section && profile.available);
}

export function guidedProfileById(id: GuidedProfileId): GuidedProfile | null {
  return GUIDED_PROFILES.find((profile) => profile.id === id && profile.available) ?? null;
}

export function matchGuidedProfile(
  registry: NodeRegistry,
  node: Readonly<Record<string, unknown>>
): GuidedProfile | null {
  return GUIDED_PROFILES.find((profile) => profile.available && profile.matches(registry, node)) ?? null;
}
