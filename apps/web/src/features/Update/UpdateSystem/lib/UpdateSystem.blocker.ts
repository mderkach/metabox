import { useConfigDirty } from '@entities/Config';
import { isApplyActive, useDaemonStatus } from '@entities/Daemon';

export type UpdateBlockReason = 'dirty' | 'apply_active' | 'core_updating' | 'unsupported' | null;

/**
 * Computes why installation and manual `.apk` upload are currently disabled:
 * unsupported host (`apk` missing), unapplied config draft, an active config
 * or dataplane Apply transaction, or an active core update transaction.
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
  if (data !== undefined) {
    if (isApplyActive(data.transaction?.phase) || isApplyActive(data.dataplaneTransaction?.phase)) {
      return 'apply_active';
    }
    if (isApplyActive(data.coreTransaction?.phase)) {
      return 'core_updating';
    }
  }

  return null;
}
