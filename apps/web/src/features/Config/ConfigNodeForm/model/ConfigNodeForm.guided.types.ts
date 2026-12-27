import type { z } from 'zod';

import type { GenericSection, NodeRegistry } from '@entities/Config';

import type { NodeOverride } from './ConfigNodeForm.overrides';

export type GuidedProfileId =
  | 'vless-reality-xhttp'
  | 'shadowsocks'
  | 'trojan-tls'
  | 'hysteria2'
  | 'direct'
  | 'wireguard'
  | 'mixed'
  | 'tun';

export type GuidedGroupKind = 'wireguard-peer' | 'mixed-users' | 'hysteria2-obfs';

export interface GuidedGroup {
  readonly label:
    | 'connection'
    | 'reality'
    | 'xhttp'
    | 'encryption'
    | 'tls'
    | 'obfuscation'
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
  readonly note?: 'shadowsocksEncryption' | 'trojanTls' | 'directOutbound' | 'tunInterface' | 'tunRouting';
}

export interface GuidedProfile {
  readonly id: GuidedProfileId;
  readonly section: GenericSection;
  readonly registry: NodeRegistry;
  readonly type: string;
  readonly available: boolean;
  readonly transport?: 'xhttp';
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
    | 'shadowsocksJump'
    | 'trojanJump'
    | 'hysteria2Jump'
    | 'directJump'
    | 'wireguardJump'
    | 'mixedJump'
    | 'tunJump';
  readonly advancedHintKey:
    | 'advancedHint'
    | 'shadowsocksAdvancedHint'
    | 'trojanAdvancedHint'
    | 'hysteria2AdvancedHint'
    | 'directAdvancedHint'
    | 'wireguardAdvancedHint'
    | 'mixedAdvancedHint'
    | 'tunAdvancedHint';
  readonly override: (creating: boolean) => NodeOverride;
}
