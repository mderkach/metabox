import i18next, { type TFunction } from 'i18next';

import { parseInsufficientSpaceDetail, type SpaceResource } from '@entities/Update';
import { ApiError, failureText } from '@shared/api';
import { SHARED_NS } from '@shared/i18n';
import { formatBytes } from '@shared/lib/format';

import type { UPDATE_SYSTEM_NS } from '../i18n/UpdateSystem.namespace.generated';

const SPACE_RESOURCE_KEY: Readonly<Record<SpaceResource, `failure.space_resource.${SpaceResource}`>> = {
  memory: 'failure.space_resource.memory',
  tmp: 'failure.space_resource.tmp',
  storage: 'failure.space_resource.storage',
};

export function isRollbackPackageUnavailableError(error: unknown): boolean {
  return error instanceof ApiError && error.code === 'rollback_package_unavailable';
}

/**
 * Formats an update installation error with exact byte and MiB counts for
 * `insufficient_space`, falling back to `failureText` and the daemon message.
 */
export function formatUpdateInstallError(error: unknown, t: TFunction<typeof UPDATE_SYSTEM_NS>): string {
  if (error instanceof ApiError && error.code === 'insufficient_space') {
    const detail = parseInsufficientSpaceDetail(error.details);
    if (detail !== null) {
      return t('errors.insufficientSpace', {
        resource: t(SPACE_RESOURCE_KEY[detail.resource], { ns: SHARED_NS }),
        needed: formatBytes(detail.neededBytes),
        neededBytes: detail.neededBytes.toLocaleString(i18next.language),
        available: formatBytes(detail.availableBytes),
        availableBytes: detail.availableBytes.toLocaleString(i18next.language),
      });
    }
  }

  if (isRollbackPackageUnavailableError(error)) {
    return t('errors.rollbackUnavailable');
  }

  const translated = failureText(error);
  if (translated !== null) {
    return translated;
  }

  if (error instanceof Error && error.message !== '') {
    return error.message;
  }

  return t('failure.internal', { ns: SHARED_NS });
}
