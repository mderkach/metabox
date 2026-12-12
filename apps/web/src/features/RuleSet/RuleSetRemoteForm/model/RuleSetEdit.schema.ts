import { z } from 'zod';

import { defaultFormatOf } from '@entities/RuleSet';
import { isRecord } from '@shared/lib/isRecord';

import { CUSTOM_PROVIDER, RULE_SET_ADD_ERROR } from './RuleSetAdd.constants';
import {
  makeRuleSetRemoteFormSchema,
  resolveHttpClientValue,
  RuleSetRemoteFormSchema,
  type RuleSetRemoteFormModel,
} from './RuleSetRemoteForm.schema';

/**
 * What the edit form of an existing set edits: the add form fields, but the
 * address may be empty: the address field is shared with node forms and when
 * cleared holds `null`, not an empty string.
 */
export const RuleSetEditSchema = RuleSetRemoteFormSchema.extend({
  /** Address core downloads the set from; `null` means the field is cleared */
  url: z.string().nullable(),
  detour: z.string(),
});

export type RuleSetEditModel = z.infer<typeof RuleSetEditSchema>;

export type RuleSetEditOutput = RuleSetRemoteFormModel & { detour: string };

export function makeRuleSetEditSchema(
  takenTags: readonly string[],
  outbounds: readonly string[],
  defaults: RuleSetEditModel,
  options: { httpClients?: readonly string[]; hasDownloadDetour?: boolean } = {}
) {
  const remote = makeRuleSetRemoteFormSchema(
    takenTags.filter((tag) => tag !== defaults.tag),
    {
      outbounds,
      httpClients: options.httpClients,
      defaultHttpClient: defaults.httpClient,
      hasDownloadDetour: options.hasDownloadDetour,
    }
  );
  const detour = z.object({ detour: z.string() }).superRefine(({ detour: value }, ctx) => {
    const tag = value.trim();

    if (value !== defaults.detour && tag !== '' && outbounds.length > 0 && !outbounds.includes(tag)) {
      ctx.addIssue({ code: 'custom', path: ['detour'], message: RULE_SET_ADD_ERROR.DetourUnknown });
    }
  });

  return RuleSetEditSchema.transform((data) => ({ ...data, url: data.url ?? '' })).pipe(z.intersection(remote, detour));
}

function readText(node: Readonly<Record<string, unknown>>, key: string): string {
  const value = node[key];

  return typeof value === 'string' ? value : '';
}

function readHttpClient(node: Readonly<Record<string, unknown>>): string {
  const value = node['http_client'];

  if (typeof value === 'string') {
    return value;
  }

  return isRecord(value) && typeof value['detour'] === 'string' ? value['detour'] : '';
}

/** True when `http_client` is an inline object carrying options beyond `detour`. */
export function hasInlineHttpClientOptions(node: Readonly<Record<string, unknown>>): boolean {
  const value = node['http_client'];

  return isRecord(value) && Object.keys(value).some((key) => key !== 'detour');
}

/**
 * The form opens on the node as is. The provider and category are not chosen by
 * the edit form: the address is edited as a whole.
 */
export function ruleSetEditDefaults(node: Readonly<Record<string, unknown>>): RuleSetEditModel {
  return {
    providerId: CUSTOM_PROVIDER,
    kind: '',
    mirrorId: '',
    category: '',
    url: readText(node, 'url'),
    tag: readText(node, 'tag'),
    format: readText(node, 'format'),
    updateInterval: readText(node, 'update_interval'),
    httpClient: readHttpClient(node),
    initialPath: readText(node, 'initial_path'),
    detour: readText(node, 'download_detour'),
  };
}

/**
 * Node after the edit: form fields over the source node. Untouched `format`
 * values are preserved verbatim; switching the URL to `.srs`/`.json` clears
 * stale inferred format, while explicit overrides remain editable.
 */
export function toRuleSetEditNode(
  node: Readonly<Record<string, unknown>>,
  data: RuleSetEditOutput,
  httpClients: readonly string[] = [],
  initial?: { url?: string; format?: string }
): Record<string, unknown> {
  const currentUrl = initial?.url ?? readText(node, 'url');
  const currentFormat = initial?.format ?? readText(node, 'format');
  const currentHttpClient = readHttpClient(node);
  const url = data.url.trim();
  const derived = defaultFormatOf(url);

  let format: string;

  if (url === currentUrl && data.format === currentFormat) {
    format = readText(node, 'format');
  } else if (url !== currentUrl && data.format === currentFormat && derived !== '') {
    format = '';
  } else {
    format = derived === '' || data.format !== derived ? data.format : '';
  }

  const next: Record<string, unknown> = {
    ...node,
    tag: data.tag.trim(),
    url,
    format,
    update_interval: data.updateInterval.trim(),
    initial_path: data.initialPath.trim(),
    // A write from the mounted form can finish after the key was removed in the draft.
    ...(Object.hasOwn(node, 'download_detour') &&
      data.detour !== readText(node, 'download_detour') && { download_detour: data.detour.trim() }),
  };

  if (data.httpClient !== currentHttpClient) {
    const resolved = resolveHttpClientValue(data.httpClient, node['http_client'], httpClients);

    if (resolved === undefined) {
      delete next['http_client'];
    } else {
      next['http_client'] = resolved;
    }
  }

  return next;
}
