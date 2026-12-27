import type { z } from 'zod';

import type { GenericSection, NodeRegistry } from '@entities/Config';

import type { NodeOverride } from './ConfigNodeForm.overrides';

export type GuidedProfileId =
  | 'vless-reality-xhttp'
  | 'vless'
  | 'vmess'
  | 'shadowsocks'
  | 'trojan-tls'
  | 'hysteria2'
  | 'tuic'
  | 'naive'
  | 'direct'
  | 'wireguard'
  | 'mixed'
  | 'tun';

export type GuidedGroupKind =
  | 'wireguard-peer'
  | 'mixed-users'
  | 'hysteria2-obfs'
  | 'v2ray-transport'
  | 'vless-security';

export interface GuidedGroup {
  readonly label:
    | 'connection'
    | 'reality'
    | 'xhttp'
    | 'vlessSecurity'
    | 'transport'
    | 'encryption'
    | 'tls'
    | 'obfuscation'
    | 'tuicQuic'
    | 'naiveTransport'
    | 'outbound'
    | 'localInterface'
    | 'primaryPeer'
    | 'listener'
    | 'clientAuth'
    | 'tunInterface'
    | 'tunRouting';
  readonly fields: readonly string[];
  readonly hostPort?: readonly [host: string, port: string];
  readonly fullWidth?: readonly string[];
  readonly custom?: GuidedGroupKind;
  readonly note?:
    | 'shadowsocksEncryption'
    | 'trojanTls'
    | 'tuicTls'
    | 'naiveTls'
    | 'vmessAlterId'
    | 'directOutbound'
    | 'tunInterface'
    | 'tunRouting';
}

export interface GuidedProfile {
  readonly id: GuidedProfileId;
  readonly section: GenericSection;
  readonly registry: NodeRegistry;
  readonly type: string;
  readonly available: boolean;
  readonly transport?: string;
  readonly calloutKey?: 'tunInterception';
  readonly matches: (registry: NodeRegistry, node: Readonly<Record<string, unknown>>) => boolean;
  readonly preset: () => Record<string, unknown>;
  readonly finalizeInsert?: (node: Record<string, unknown>) => Record<string, unknown>;
  readonly schema: () => z.core.$ZodType | null;
  readonly groups: readonly GuidedGroup[];
  readonly advanced: readonly string[];
  readonly presetFlags: readonly string[];
  readonly helpKey: 'help' | 'directHelp' | 'wireguardHelp' | 'mixedHelp' | 'tunHelp';
  readonly jumpKey:
    | 'jump'
    | 'vlessJump'
    | 'vmessJump'
    | 'shadowsocksJump'
    | 'trojanJump'
    | 'hysteria2Jump'
    | 'tuicJump'
    | 'naiveJump'
    | 'directJump'
    | 'wireguardJump'
    | 'mixedJump'
    | 'tunJump';
  readonly advancedHintKey:
    | 'advancedHint'
    | 'vlessAdvancedHint'
    | 'vmessAdvancedHint'
    | 'shadowsocksAdvancedHint'
    | 'trojanAdvancedHint'
    | 'hysteria2AdvancedHint'
    | 'tuicAdvancedHint'
    | 'naiveAdvancedHint'
    | 'directAdvancedHint'
    | 'wireguardAdvancedHint'
    | 'mixedAdvancedHint'
    | 'tunAdvancedHint';
  readonly override: (creating: boolean) => NodeOverride;
}
