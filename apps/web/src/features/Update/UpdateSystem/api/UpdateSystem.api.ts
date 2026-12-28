import { useIsMutating, useMutation, useQueryClient, type QueryClient } from '@tanstack/react-query';
import i18next from 'i18next';

import { DAEMON_QUERY, DAEMON_RESTART_MUTATION, getDaemonStatusOptions, waitForNewInstance } from '@entities/Daemon';
import {
  UPDATE_QUERY,
  confirmCoreUpdate,
  deletePanelUpdateNotice,
  getUpdatesOptions,
  runUpdatesCheck,
  saveUpdateSettings,
  startCoreUpdate,
  startPanelUpdateOnline,
  startPanelUpdateUpload,
  useSaveCoreUpdateTransaction,
} from '@entities/Update';
import { SHARED_NS } from '@shared/i18n';

import { reloadPanelForNewBuild } from '../lib/UpdateSystem.reload';

const PANEL_UPDATE_MUTATION = [...DAEMON_RESTART_MUTATION, 'panel'] as const;

export function usePanelUpdating(): boolean {
  return useIsMutating({ mutationKey: PANEL_UPDATE_MUTATION }) > 0;
}

export function useSaveUpdateSettings() {
  const queryClient = useQueryClient();

  return useMutation({
    mutationFn: saveUpdateSettings,
    meta: { showError: true, errorMessageKey: 'toast.updates.settings.failed' },
    onSuccess: (next) => {
      queryClient.setQueryData(getUpdatesOptions().queryKey, next);
    },
  });
}

export function useCheckUpdates() {
  const queryClient = useQueryClient();

  return useMutation({
    mutationFn: runUpdatesCheck,
    meta: { showError: true, errorMessageKey: 'toast.updates.check.failed' },
    onSuccess: (next) => {
      queryClient.setQueryData(getUpdatesOptions().queryKey, next);
    },
  });
}

export function useStartCoreUpdate() {
  const onTransaction = useSaveCoreUpdateTransaction();

  return useMutation({
    mutationFn: startCoreUpdate,
    meta: { showError: false },
    onSuccess: onTransaction,
  });
}

export function useConfirmCoreUpdate() {
  const queryClient = useQueryClient();
  const onTransaction = useSaveCoreUpdateTransaction();

  return useMutation({
    mutationFn: confirmCoreUpdate,
    meta: { showError: true, showSuccess: true, successMessageKey: 'toast.updates.core.confirmed' },
    onSuccess: (tx) => {
      onTransaction(tx);
      void queryClient.invalidateQueries({ queryKey: UPDATE_QUERY.state() });
      void queryClient.invalidateQueries({ queryKey: DAEMON_QUERY.status() });
    },
  });
}

async function runPanelUpdate<T>(queryClient: QueryClient, start: () => Promise<T>): Promise<T> {
  const previous = (await queryClient.query(getDaemonStatusOptions())).instance;
  const outcome = await start();
  const early: { error: Error | null } = { error: null };

  const restarted = await waitForNewInstance(queryClient, previous, async () => {
    const updates = await queryClient.query({
      ...getUpdatesOptions(),
      staleTime: 0,
      retry: false,
      meta: { showError: false },
    });
    const selfUpdate = updates.self_update;
    if (selfUpdate === undefined || selfUpdate.phase === 'applying') {
      return false;
    }
    if (selfUpdate.phase !== 'confirmed') {
      early.error = new Error(
        selfUpdate.reason !== undefined && selfUpdate.reason !== ''
          ? selfUpdate.reason
          : i18next.t('toast.updates.panel.failed', { ns: SHARED_NS })
      );
    }
    return true;
  });

  if (restarted) {
    reloadPanelForNewBuild();
    return outcome;
  }
  if (early.error !== null) {
    throw early.error;
  }
  return outcome;
}

export function useStartPanelUpdateOnline({ showError = false }: { showError?: boolean } = {}) {
  const queryClient = useQueryClient();

  return useMutation({
    mutationKey: [...PANEL_UPDATE_MUTATION, 'online'],
    mutationFn: async (options?: { allowWithoutRollback?: boolean }) =>
      runPanelUpdate(queryClient, async () => startPanelUpdateOnline(options)),
    meta: showError ? { showError: true, errorMessageKey: 'toast.updates.panel.failed' } : { showError: false },
  });
}

export function useStartPanelUpdateUpload() {
  const queryClient = useQueryClient();

  return useMutation({
    mutationKey: [...PANEL_UPDATE_MUTATION, 'upload'],
    mutationFn: async (params: { file: File; previousFile?: File; allowWithoutRollback?: boolean }) =>
      runPanelUpdate(queryClient, async () => startPanelUpdateUpload(params)),
    meta: { showError: false },
  });
}

export function useDismissPanelUpdateNotice() {
  const queryClient = useQueryClient();

  return useMutation({
    mutationFn: deletePanelUpdateNotice,
    meta: { showError: true, errorMessageKey: 'toast.updates.dismiss.failed' },
    onSuccess: () => {
      void queryClient.invalidateQueries({ queryKey: UPDATE_QUERY.state() });
    },
  });
}
