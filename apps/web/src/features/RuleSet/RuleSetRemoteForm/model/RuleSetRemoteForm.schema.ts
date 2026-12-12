import { z } from 'zod';

import {
  buildRuleSetURL,
  defaultFormatOf,
  parseDuration,
  RULE_SET_LIST_KIND,
  RULE_SET_TYPE,
  suggestTag,
  type RuleSetCatalog,
  type RuleSetList,
} from '@entities/RuleSet';
import { isRecord } from '@shared/lib/isRecord';

import { CUSTOM_PROVIDER, HTTP_SCHEME, RULE_SET_ADD_ERROR } from './RuleSetAdd.constants';

/**
 * Fields shared by the remote rule set forms.
 *
 * Source, mirror and category are a way to build the address, while the address
 * itself goes into the config: the panel can recognize the provider from it and
 * back (`describeURL`), so there is no need to store the choice next to the
 * address.
 */
export const RuleSetRemoteFormSchema = z.object({
  /** Provider from the catalog; `custom` means the address is typed by hand */
  providerId: z.string(),
  /** List kind at the provider: domains or addresses */
  kind: z.string(),
  /** Provider mirror: the main address is not always reachable */
  mirrorId: z.string(),
  /** Category name at the provider */
  category: z.string(),
  /** Address core downloads the set from */
  url: z.string(),
  /** Set name: rules refer to it by it */
  tag: z.string(),
  /** File format; empty means core derives it from the address extension */
  format: z.string(),
  /** How often to redownload; empty means core takes a day */
  updateInterval: z.string(),
  /** Outbound tag or named http_clients tag used to download this set */
  httpClient: z.string(),
  /** Optional local file loaded on startup before the first download */
  initialPath: z.string(),
});

export type RuleSetRemoteFormModel = z.infer<typeof RuleSetRemoteFormSchema>;

/**
 * The form opens on the first catalog provider and its domain list, not on an
 * empty blank: "own address" is the fallback path, and offering it first means
 * starting with the hardest. An empty catalog leaves only it.
 */
export function ruleSetAddDefaults(catalog: RuleSetCatalog): RuleSetRemoteFormModel {
  const provider = catalog.providers.at(0);
  const list = provider?.lists.find((item) => item.kind === RULE_SET_LIST_KIND.Geosite) ?? provider?.lists.at(0);

  return {
    providerId: provider?.id ?? CUSTOM_PROVIDER,
    kind: list?.kind ?? RULE_SET_LIST_KIND.Geosite,
    mirrorId: list?.mirrors.at(0)?.id ?? '',
    category: '',
    url: '',
    tag: '',
    format: '',
    updateInterval: '',
    httpClient: '',
    initialPath: '',
  };
}

/** Set address for the selected category; without a list or category, empty. */
export function composeRuleSetURL(list: RuleSetList | null, mirrorId: string, category: string): string {
  if (list === null || category.trim() === '') {
    return '';
  }

  return buildRuleSetURL(list, mirrorId, category.trim());
}

export function composeRuleSetTag(list: RuleSetList | null, category: string): string {
  return list === null ? '' : suggestTag(list, category.trim());
}

/** The node that will go into `route.rule_set`. */
export interface RuleSetAddPatch {
  type: string;
  tag: string;
  url: string;
  format?: string;
  update_interval?: string;
  http_client?: string | { detour: string };
  initial_path?: string;
}

export interface RuleSetRemoteValidationOptions {
  outbounds?: readonly string[];
  httpClients?: readonly string[];
  defaultHttpClient?: string;
  hasDownloadDetour?: boolean;
}

/**
 * Resolves `http_client` for writing: a named client tag stays a string, an
 * outbound tag writes `{ detour }` (preserving sibling inline keys if present),
 * and clearing removes only `detour` when sibling keys exist.
 */
export function resolveHttpClientValue(value: string, existing: unknown, httpClients: readonly string[]): unknown {
  const trimmed = value.trim();

  if (trimmed === '') {
    if (!isRecord(existing)) {
      return undefined;
    }

    const rest = Object.fromEntries(Object.entries(existing).filter(([key]) => key !== 'detour'));

    return Object.keys(rest).length > 0 ? rest : undefined;
  }

  if (httpClients.includes(trimmed)) {
    return trimmed;
  }

  return isRecord(existing) ? { ...existing, detour: trimmed } : { detour: trimmed };
}

/**
 * The set name must be available in the document.
 *
 * `format` is required only when the address does not let it be derived: a
 * field equal to the derived value is dropped by core on save anyway, and in
 * the diff it would look like a user edit.
 */
export function makeRuleSetRemoteFormSchema(
  takenTags: readonly string[],
  options: RuleSetRemoteValidationOptions = {}
) {
  const taken = new Set(takenTags);
  const outbounds = options.outbounds ?? [];
  const httpClients = options.httpClients ?? [];
  const knownTargets = new Set([...outbounds, ...httpClients]);

  return RuleSetRemoteFormSchema.superRefine((data, ctx) => {
    const url = data.url.trim();

    if (url === '') {
      ctx.addIssue({ code: 'custom', path: ['url'], message: RULE_SET_ADD_ERROR.UrlRequired });
    } else if (!HTTP_SCHEME.test(url)) {
      ctx.addIssue({ code: 'custom', path: ['url'], message: RULE_SET_ADD_ERROR.UrlScheme });
    }

    const tag = data.tag.trim();

    if (tag === '') {
      ctx.addIssue({ code: 'custom', path: ['tag'], message: RULE_SET_ADD_ERROR.TagRequired });
    } else if (taken.has(tag)) {
      ctx.addIssue({ code: 'custom', path: ['tag'], message: RULE_SET_ADD_ERROR.TagTaken });
    }

    if (url !== '' && defaultFormatOf(url) === '' && data.format === '') {
      ctx.addIssue({ code: 'custom', path: ['format'], message: RULE_SET_ADD_ERROR.FormatRequired });
    }

    const interval = data.updateInterval.trim();

    if (interval !== '' && parseDuration(interval) === null) {
      ctx.addIssue({ code: 'custom', path: ['updateInterval'], message: RULE_SET_ADD_ERROR.IntervalFormat });
    }

    const client = data.httpClient.trim();

    if (client !== '' && options.hasDownloadDetour === true) {
      ctx.addIssue({ code: 'custom', path: ['httpClient'], message: RULE_SET_ADD_ERROR.HttpClientConflict });
    } else if (
      client !== '' &&
      data.httpClient !== (options.defaultHttpClient ?? '') &&
      knownTargets.size > 0 &&
      !knownTargets.has(client)
    ) {
      ctx.addIssue({ code: 'custom', path: ['httpClient'], message: RULE_SET_ADD_ERROR.HttpClientUnknown });
    }
  });
}

export function toRuleSetPatch(data: RuleSetRemoteFormModel, httpClients: readonly string[] = []): RuleSetAddPatch {
  const url = data.url.trim();
  const interval = data.updateInterval.trim();
  const initialPath = data.initialPath.trim();
  const client = data.httpClient.trim();
  // The format is written only when it cannot be derived from the address:
  // otherwise it is the default value that core drops itself.
  const format = defaultFormatOf(url) === '' ? data.format : '';
  let httpClient: string | { detour: string } | undefined;

  if (client !== '') {
    httpClient = httpClients.includes(client) ? client : { detour: client };
  }

  return {
    type: RULE_SET_TYPE.Remote,
    tag: data.tag.trim(),
    url,
    ...(format !== '' && { format }),
    ...(interval !== '' && { update_interval: interval }),
    ...(httpClient !== undefined && { http_client: httpClient }),
    ...(initialPath !== '' && { initial_path: initialPath }),
  };
}
