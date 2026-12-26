import { useIsMutating, useMutation, useQueryClient } from '@tanstack/react-query';

import {
  DAEMON_QUERY,
  DAEMON_RESTART,
  DAEMON_RESTART_MUTATION,
  dismissRecovery,
  getDaemonStatusOptions,
  getServiceStateOptions,
  restartDaemon,
  runServiceAction,
  useDaemonRestarting,
  waitForNewInstance,
} from '@entities/Daemon';

export { DAEMON_RESTART, useDaemonRestarting };

export function useDismissRecovery() {
  const queryClient = useQueryClient();

  return useMutation({
    mutationFn: dismissRecovery,
    onSuccess: async () => queryClient.invalidateQueries({ queryKey: DAEMON_QUERY.status(), exact: true }),
  });
}

const SERVICE_ACTION_MUTATION = [...DAEMON_QUERY.service(), 'action'] as const;

export function useServiceActionPending(): boolean {
  return useIsMutating({ mutationKey: SERVICE_ACTION_MUTATION }) > 0;
}

/** The response carries the new service state: there is no need to reread it with a separate query. */
export function useServiceAction() {
  const queryClient = useQueryClient();

  return useMutation({
    mutationKey: SERVICE_ACTION_MUTATION,
    mutationFn: runServiceAction,
    meta: { showError: true, errorMessageKey: 'toast.service.action.failed' },
    onSuccess: (state) => {
      queryClient.setQueryData(getServiceStateOptions().queryKey, state);
    },
    onSettled: async () => queryClient.invalidateQueries({ queryKey: DAEMON_QUERY.all }),
  });
}

/**
 * Restarts the daemon and resolves once a new process answers. The mutation stays
 * pending for the whole wait: `useDaemonRestarting` reads exactly that. After the
 * return every query is refetched: the daemon lost what it kept in memory.
 */
export function useDaemonRestart() {
  const queryClient = useQueryClient();

  return useMutation({
    mutationKey: [...DAEMON_RESTART_MUTATION, 'manual'],
    mutationFn: async () => {
      // Without a known process the first answer of the old one would pass for the new one.
      const previous = (await queryClient.query(getDaemonStatusOptions())).instance;

      await restartDaemon();
      await waitForNewInstance(queryClient, previous);
    },
    meta: {
      showError: true,
      errorMessageKey: 'toast.daemon.restart.failed',
      showSuccess: true,
      successMessageKey: 'toast.daemon.restart.done',
    },
    onSuccess: async () => queryClient.invalidateQueries(),
  });
}
