import type { ParseKeys, TFunction } from 'i18next';
import { get, useFormContext, useFormState, type FieldError as FormFieldError } from 'react-hook-form';

import { SHARED_NS } from '@shared/i18n';
import { isRecord } from '@shared/lib/isRecord';

import type { CONFIG_NODE_FORM_NS } from '../i18n/ConfigNodeForm.namespace.generated';
import { NODE_OVERRIDE_ERROR, SUBSCRIPTION_TAG_CONFLICT, type ConfigNodeFormModel } from '../model';
import { RAW_PARSE_ERROR } from './ConfigNodeForm.context';

function isFieldError(value: unknown): value is FormFieldError {
  return isRecord(value) && typeof value.type === 'string';
}

/**
 * Remark code into text. The generated schema carries no failure codes, so the
 * translation goes by the Zod remark code that the resolver puts into `type`;
 * override checks put their own code there.
 */
const ERROR_KEY: Readonly<Record<string, ParseKeys<typeof CONFIG_NODE_FORM_NS> | undefined>> = {
  tagTaken: 'error.tagTaken',
  invalid_format: 'error.duration',
  too_small: 'error.tooSmall',
  too_big: 'error.tooBig',
  invalid_type: 'error.type',
  [SUBSCRIPTION_TAG_CONFLICT]: 'error.subscriptionTagConflict',
  [NODE_OVERRIDE_ERROR.Required]: 'error.required',
  [NODE_OVERRIDE_ERROR.RealityPublicKey]: 'error.realityPublicKey',
  [NODE_OVERRIDE_ERROR.RealityShortId]: 'error.realityShortId',
  [NODE_OVERRIDE_ERROR.ServerPort]: 'error.serverPort',
  [NODE_OVERRIDE_ERROR.XhttpPadding]: 'error.xhttpPadding',
  [NODE_OVERRIDE_ERROR.XhttpDownloadConflict]: 'error.xhttpDownloadConflict',
  [NODE_OVERRIDE_ERROR.ShadowsocksKey16]: 'error.shadowsocksKey16',
  [NODE_OVERRIDE_ERROR.ShadowsocksKey32]: 'error.shadowsocksKey32',
  [NODE_OVERRIDE_ERROR.ShadowsocksNoEih]: 'error.shadowsocksNoEih',
  [NODE_OVERRIDE_ERROR.ShadowsocksPluginOpts]: 'error.shadowsocksPluginOpts',
  [NODE_OVERRIDE_ERROR.ShadowsocksMuxUotConflict]: 'error.shadowsocksMuxUotConflict',
  [NODE_OVERRIDE_ERROR.Hysteria2PortConflict]: 'error.hysteria2PortConflict',
  [NODE_OVERRIDE_ERROR.Hysteria2PortRequired]: 'error.hysteria2PortRequired',
  [NODE_OVERRIDE_ERROR.Hysteria2ServerPorts]: 'error.hysteria2ServerPorts',
  [NODE_OVERRIDE_ERROR.DirectDetourUnsupported]: 'error.directDetourUnsupported',
  [NODE_OVERRIDE_ERROR.WireguardKey]: 'error.wireguardKey',
  [NODE_OVERRIDE_ERROR.WireguardCidr]: 'error.wireguardCidr',
  [NODE_OVERRIDE_ERROR.WireguardDetourConflict]: 'error.wireguardDetourConflict',
  [NODE_OVERRIDE_ERROR.ListenPort]: 'error.listenPort',
  [NODE_OVERRIDE_ERROR.TunCidr]: 'error.tunCidr',
  [NODE_OVERRIDE_ERROR.TunAutoRedirectRequiresAutoRoute]: 'error.tunAutoRedirectRequiresAutoRoute',
  [NODE_OVERRIDE_ERROR.TunInterfaceFilterConflict]: 'error.tunInterfaceFilterConflict',
  [NODE_OVERRIDE_ERROR.TunMacFilterConflict]: 'error.tunMacFilterConflict',
  [NODE_OVERRIDE_ERROR.TuicUuid]: 'error.tuicUuid',
  [NODE_OVERRIDE_ERROR.TuicTlsUnsupported]: 'error.tuicTlsUnsupported',
  [NODE_OVERRIDE_ERROR.TuicUdpRelayConflict]: 'error.tuicUdpRelayConflict',
  [NODE_OVERRIDE_ERROR.NaiveTlsUnsupported]: 'error.naiveTlsUnsupported',
  [NODE_OVERRIDE_ERROR.NaiveConcurrency]: 'error.naiveConcurrency',
  [NODE_OVERRIDE_ERROR.VmessAlterId]: 'error.vmessAlterId',
  [NODE_OVERRIDE_ERROR.VlessFlowTransportConflict]: 'error.vlessFlowTransportConflict',
  [NODE_OVERRIDE_ERROR.VlessFlowMultiplexConflict]: 'error.vlessFlowMultiplexConflict',
  [NODE_OVERRIDE_ERROR.VlessFlowRequiresTls]: 'error.vlessFlowRequiresTls',
  [NODE_OVERRIDE_ERROR.VlessRealityRequiresUtls]: 'error.vlessRealityRequiresUtls',
  [NODE_OVERRIDE_ERROR.VlessRealityTlsConflict]: 'error.vlessRealityTlsConflict',
};

export function errorText(t: TFunction<typeof CONFIG_NODE_FORM_NS>, error: FormFieldError | undefined): string | null {
  if (error === undefined) {
    return null;
  }

  if (error.type === RAW_PARSE_ERROR) {
    return t('error.parse', { reason: error.message ?? '' });
  }

  const key = ERROR_KEY[error.type];

  return key === undefined ? t('validation.schema', { ns: SHARED_NS }) : t(key);
}

export function useNodeFieldError(name: string): FormFieldError | undefined {
  const { control } = useFormContext<ConfigNodeFormModel>();
  const { errors } = useFormState({ control, name, exact: true });
  const candidate: unknown = get(errors, name);

  return isFieldError(candidate) ? candidate : undefined;
}

/**
 * Whether a remark sits on one of the fields or inside them. A collapsed block holding one stays
 * open: an invalid field stops every write of the form, and hidden it would stop them silently.
 */
export function useHasError(names: readonly string[]): boolean {
  const { control } = useFormContext<ConfigNodeFormModel>();
  const { errors } = useFormState({ control, name: [...names] });

  return names.some((name) => get(errors, name) !== undefined);
}
