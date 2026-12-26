import { useIsMutating, type QueryClient } from '@tanstack/react-query';
import i18next from 'i18next';

import { isSessionLost } from '@shared/api';
import { SHARED_NS } from '@shared/i18n';
import { MS_IN_MINUTE, MS_IN_SECOND } from '@shared/lib/time';

import { DAEMON_QUERY, getDaemonStatusOptions } from './Daemon.query';

/**
 * How the panel waits for the daemon after a restart: the status is asked once a
 * second, and a daemon that is not back in a minute is left to the unavailability
 * banner.
 */
export const DAEMON_RESTART = {
  Poll: MS_IN_SECOND,
  Timeout: MS_IN_MINUTE,
} as const;

export const DAEMON_RESTART_MUTATION = [...DAEMON_QUERY.all, 'restart'] as const;

async function pause(ms: number): Promise<void> {
  return new Promise((resolve) => {
    setTimeout(resolve, ms);
  });
}

/**
 * Resolves to `true` when the status comes from another daemon process, or
 * `false` if `onSameInstance` signals an early stop while the old process still
 * answers. On timeout the last failure is thrown: an unreachable daemon is
 * shown by the banner, not by a toast.
 */
export async function waitForNewInstance(
  queryClient: QueryClient,
  previous: string | undefined,
  onSameInstance?: () => Promise<boolean>
): Promise<boolean> {
  const deadline = Date.now() + DAEMON_RESTART.Timeout;
  let failure: unknown = new Error(i18next.t('toast.daemon.restart.stalled', { ns: SHARED_NS }));

  while (Date.now() < deadline) {
    await pause(DAEMON_RESTART.Poll);

    try {
      // Written into the status cache: the banner and the screens see the daemon return at once.
      // Without retries: a retried step would stretch the poll beyond its second.
      const status = await queryClient.query({ ...getDaemonStatusOptions(), staleTime: 0, retry: false });

      if (status.instance !== previous) {
        return true;
      }

      if (onSameInstance !== undefined && (await onSameInstance())) {
        return false;
      }

      failure = new Error(i18next.t('toast.daemon.restart.stalled', { ns: SHARED_NS }));
    } catch (error) {
      if (isSessionLost(error)) {
        throw error;
      }

      failure = error;
    }
  }

  throw failure;
}

/** The daemon is being restarted or self-updated from this tab: its silence is expected, not a failure. */
export function useDaemonRestarting(): boolean {
  return useIsMutating({ mutationKey: DAEMON_RESTART_MUTATION }) > 0;
}
