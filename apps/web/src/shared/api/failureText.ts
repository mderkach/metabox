import i18next, { type ParseKeys } from 'i18next';

import { SHARED_NS } from '../i18n';
import { formatBytes } from '../lib/format';
import { ApiError } from './ApiError';
import {
  CACHE_WRITER_KIND,
  CacheTagConflictDetailsSchema,
  CoreDependencyDetailsSchema,
  ERROR_CODE,
  InsufficientSpaceDetailsSchema,
  SPACE_RESOURCE,
} from './daemon.generated';

/**
 * Daemon failure code. The set is declared in its `internal/contract` and arrives
 * here as a list in the contract schema, so the table below must cover it
 * entirely: a new code in the daemon is a compile error in the panel, not
 * untranslated text on screen.
 */
export type ApiFailureCode = (typeof ERROR_CODE)[number];

type CacheWriterKind = (typeof CACHE_WRITER_KIND)[number];
type SpaceResource = (typeof SPACE_RESOURCE)[number];

const CACHE_WRITER_KEY: Readonly<Record<CacheWriterKind, ParseKeys<typeof SHARED_NS>>> = {
  provider: 'failure.cache_writer.provider',
  rule_set: 'failure.cache_writer.rule_set',
  warp_endpoint: 'failure.cache_writer.warp_endpoint',
  masque_outbound: 'failure.cache_writer.masque_outbound',
};

const SPACE_RESOURCE_KEY: Readonly<Record<SpaceResource, ParseKeys<typeof SHARED_NS>>> = {
  memory: 'failure.space_resource.memory',
  tmp: 'failure.space_resource.tmp',
  storage: 'failure.space_resource.storage',
};

const FAILURE_KEY: Readonly<Record<ApiFailureCode, ParseKeys<typeof SHARED_NS>>> = {
  not_found: 'failure.not_found',
  origin_mismatch: 'failure.origin_mismatch',
  upgrade_unsupported: 'failure.upgrade_unsupported',
  config_missing: 'failure.config_missing',
  version_missing: 'failure.version_missing',
  connection_missing: 'failure.connection_missing',
  runtime_unavailable: 'failure.runtime_unavailable',
  unknown_transaction: 'failure.unknown_transaction',
  apply_in_progress: 'failure.apply_in_progress',
  nothing_to_confirm: 'failure.nothing_to_confirm',
  config_modified: 'failure.config_modified',
  config_too_large: 'failure.config_too_large',
  config_not_object: 'failure.config_not_object',
  config_not_json: 'failure.config_not_json',
  diagnostic_bundle_not_config: 'failure.diagnostic_bundle_not_config',
  cache_tag_conflict: 'failure.cache_tag_conflict',
  device_invalid: 'failure.device_invalid',
  outbound_invalid: 'failure.outbound_invalid',
  dataplane_invalid: 'failure.dataplane_invalid',
  dataplane_unavailable: 'failure.dataplane_unavailable',
  dataplane_modified: 'failure.dataplane_modified',
  log_unavailable: 'failure.log_unavailable',
  log_query_invalid: 'failure.log_query_invalid',
  diag_query_invalid: 'failure.diag_query_invalid',
  trace_in_progress: 'failure.trace_in_progress',
  log_stream_limit: 'failure.log_stream_limit',
  event_stream_limit: 'failure.event_stream_limit',
  log_clear_forbidden: 'failure.log_clear_forbidden',
  list_invalid: 'failure.list_invalid',
  workdir_mismatch: 'failure.workdir_mismatch',
  unauthorized: 'failure.unauthorized',
  password_wrong: 'failure.password_wrong',
  password_invalid: 'failure.password_invalid',
  login_locked: 'failure.login_locked',
  auth_disabled: 'failure.auth_disabled',
  logout_not_saved: 'failure.logout_not_saved',
  session_not_found: 'failure.session_not_found',
  session_current: 'failure.session_current',
  check_failed: 'failure.check_failed',
  update_settings_invalid: 'failure.update_settings_invalid',
  insufficient_space: 'failure.insufficient_space',
  package_verification_failed: 'failure.package_verification_failed',
  core_dependency_unsatisfied: 'failure.core_dependency_unsatisfied',
  rollback_package_unavailable: 'failure.rollback_package_unavailable',
  update_unsupported: 'failure.update_unsupported',
  update_source_unavailable: 'failure.update_source_unavailable',
  internal: 'failure.internal',
};

function isKnownCode(code: string | null): code is ApiFailureCode {
  return code !== null && code in FAILURE_KEY;
}

function isCacheWriterKind(value: string): value is CacheWriterKind {
  return value in CACHE_WRITER_KEY;
}

function isSpaceResource(value: string): value is SpaceResource {
  return value in SPACE_RESOURCE_KEY;
}

function formatCacheTagConflict(details: unknown): string | null {
  const parsed = CacheTagConflictDetailsSchema.safeParse(details);
  if (!parsed.success || parsed.data.tag === '') {
    return null;
  }

  const first = isCacheWriterKind(parsed.data.first)
    ? i18next.t(CACHE_WRITER_KEY[parsed.data.first], { ns: SHARED_NS })
    : parsed.data.first;
  const second = isCacheWriterKind(parsed.data.second)
    ? i18next.t(CACHE_WRITER_KEY[parsed.data.second], { ns: SHARED_NS })
    : parsed.data.second;

  return i18next.t('failure.cache_tag_conflict_detail', {
    ns: SHARED_NS,
    tag: parsed.data.tag,
    first,
    second,
  });
}

function formatInsufficientSpace(details: unknown): string | null {
  const parsed = InsufficientSpaceDetailsSchema.safeParse(details);
  if (!parsed.success || !isSpaceResource(parsed.data.resource)) {
    return null;
  }

  return i18next.t('failure.insufficient_space_detail', {
    ns: SHARED_NS,
    resource: i18next.t(SPACE_RESOURCE_KEY[parsed.data.resource], { ns: SHARED_NS }),
    needed: formatBytes(parsed.data.needed_bytes),
    neededBytes: parsed.data.needed_bytes.toLocaleString(i18next.language),
    available: formatBytes(parsed.data.available_bytes),
    availableBytes: parsed.data.available_bytes.toLocaleString(i18next.language),
  });
}

function formatCoreDependency(details: unknown): string | null {
  const parsed = CoreDependencyDetailsSchema.safeParse(details);
  if (
    !parsed.success ||
    parsed.data.required_version === '' ||
    parsed.data.installed_version === undefined ||
    parsed.data.installed_version === ''
  ) {
    return null;
  }

  return i18next.t('failure.core_dependency_unsatisfied_detail', {
    ns: SHARED_NS,
    required: parsed.data.required_version,
    installed: parsed.data.installed_version,
  });
}

/**
 * Failure reason in the user's words or `null` when the code was not known to the
 * daemon. An unfamiliar code is a new kind of failure: the panel has no translation for it,
 * and it must not lie with a generic phrase.
 */
export function failureText(error: unknown): string | null {
  if (!(error instanceof ApiError) || !isKnownCode(error.code)) {
    return null;
  }

  if (error.code === 'cache_tag_conflict') {
    const detailed = formatCacheTagConflict(error.details);
    if (detailed !== null) {
      return detailed;
    }
  }

  if (error.code === 'insufficient_space') {
    const detailed = formatInsufficientSpace(error.details);
    if (detailed !== null) {
      return detailed;
    }
  }

  if (error.code === 'core_dependency_unsatisfied') {
    const detailed = formatCoreDependency(error.details);
    if (detailed !== null) {
      return detailed;
    }
  }

  return i18next.t(FAILURE_KEY[error.code], { ns: SHARED_NS });
}
