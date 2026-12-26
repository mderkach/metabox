import { useIsMutating, useMutation, useQueryClient } from '@tanstack/react-query';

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

export function useStartPanelUpdateOnline({ showError = false }: { showError?: boolean } = {}) {
  const queryClient = useQueryClient();

  return useMutation({
    mutationKey: [...PANEL_UPDATE_MUTATION, 'online'],
    mutationFn: async (options?: { allowWithoutRollback?: boolean }) => {
      const previous = (await queryClient.query(getDaemonStatusOptions())).instance;
      const outcome = await startPanelUpdateOnline(options);
      await waitForNewInstance(queryClient, previous);
      reloadPanelForNewBuild();
      return outcome;
    },
    meta: showError ? { showError: true, errorMessageKey: 'toast.updates.panel.failed' } : { showError: false },
  });
}

export function useStartPanelUpdateUpload() {
  const queryClient = useQueryClient();

  return useMutation({
    mutationKey: [...PANEL_UPDATE_MUTATION, 'upload'],
    mutationFn: async (params: { file: File; previousFile?: File; allowWithoutRollback?: boolean }) => {
      const previous = (await queryClient.query(getDaemonStatusOptions())).instance;
      const outcome = await startPanelUpdateUpload(params);
      await waitForNewInstance(queryClient, previous);
      reloadPanelForNewBuild();
      return outcome;
    },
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
