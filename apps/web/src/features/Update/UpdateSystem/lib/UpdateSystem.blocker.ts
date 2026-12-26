import { useConfigDirty } from '@entities/Config';
import { isApplyActive, useDaemonStatus } from '@entities/Daemon';

export type UpdateBlockReason = 'dirty' | 'apply_active' | 'unsupported' | null;

/**
 * Computes why installation and manual `.apk` upload are currently disabled:
 * unsupported host (`apk` missing), unapplied config draft, or an active Apply
 * transaction (config, dataplane, or core).
 */
export function useUpdateBlocker(packageManagerAvailable: boolean): UpdateBlockReason {
  const dirty = useConfigDirty();
  const status = useDaemonStatus();

  if (!packageManagerAvailable) {
    return 'unsupported';
  }
  if (dirty) {
    return 'dirty';
  }
  const data = status.data;
  if (
    data !== undefined &&
    (isApplyActive(data.transaction?.phase) ||
      isApplyActive(data.dataplaneTransaction?.phase) ||
      isApplyActive(data.coreTransaction?.phase))
  ) {
    return 'apply_active';
  }

  return null;
}
