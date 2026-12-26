import { queryOptions, useQuery, useQueryClient } from '@tanstack/react-query';

import {
  ApplyTransactionSchema,
  getDaemonStatusOptions,
  isApplyActive,
  toApplyTransaction,
  type ApplyTransactionWire,
} from '@entities/Daemon/@x/update';
import { CACHE_TIME, POLL_INTERVAL, decodeResponse } from '@shared/api';

import { toUpdatesState } from '../model/Update.adapter';
import {
  deletePanelUpdateNotice,
  getCoreUpdateState,
  getUpdates,
  postCoreUpdate,
  postCoreUpdateConfirm,
  postPanelUpdateOnline,
  postPanelUpdateUpload,
  postUpdatesCheck,
  putUpdateSettings,
} from './Update.api';
import { UPDATE_ENDPOINT } from './Update.endpoints';
import {
  PanelUpdateSchema,
  UpdatesSchema,
  type PanelUpdateWire,
  type UpdatesSettingsWire,
  type UpdatesWire,
} from './Update.schema';

export const UPDATE_QUERY = {
  all: ['updates'] as const,
  state: () => [...UPDATE_QUERY.all, 'state'] as const,
  coreApply: (id: string) => [...UPDATE_QUERY.all, 'core', id] as const,
} as const;

export function getUpdatesOptions() {
  return queryOptions({
    queryKey: UPDATE_QUERY.state(),
    queryFn: async function fetchUpdates(context) {
      return decodeResponse(UpdatesSchema, await getUpdates(context), 'updates');
    },
    staleTime: CACHE_TIME.Minute,
    gcTime: CACHE_TIME.Hour,
    meta: { showError: true, errorMessageKey: 'source.updates' },
  });
}

export function useUpdates({ enabled = true, showError = true }: { enabled?: boolean; showError?: boolean } = {}) {
  return useQuery({
    ...getUpdatesOptions(),
    enabled,
    ...(showError ? {} : { meta: { showError: false } }),
    select: toUpdatesState,
  });
}

export function getCoreUpdateApplyStateOptions(id: string) {
  return queryOptions({
    queryKey: UPDATE_QUERY.coreApply(id),
    queryFn: async function fetchCoreUpdateApplyState({ signal }) {
      return decodeResponse(ApplyTransactionSchema, await getCoreUpdateState(id, { signal }), 'core update apply');
    },
    staleTime: 0,
    gcTime: CACHE_TIME.Minute,
    refetchInterval: (query) => (isApplyActive(query.state.data?.phase) ? POLL_INTERVAL.Apply : false),
    meta: { showError: false },
  });
}

export function useCoreUpdateTransaction(id: string | null) {
  return useQuery({
    ...getCoreUpdateApplyStateOptions(id ?? ''),
    enabled: id !== null,
    select: toApplyTransaction,
  });
}

/**
 * Mirrors the core update transaction into its polling query, `GET /api/status`
 * (so the confirmation window survives reloads) and `GET /api/updates`.
 */
export function useSaveCoreUpdateTransaction() {
  const queryClient = useQueryClient();

  return (transaction: ApplyTransactionWire) => {
    queryClient.setQueryData(getCoreUpdateApplyStateOptions(transaction.id).queryKey, transaction);

    queryClient.setQueryData(getDaemonStatusOptions().queryKey, (status) =>
      status === undefined
        ? status
        : {
            ...status,
            core_transaction: transaction,
            core_transaction_href: UPDATE_ENDPOINT.coreState(transaction.id),
          }
    );

    queryClient.setQueryData(getUpdatesOptions().queryKey, (updates) =>
      updates === undefined
        ? updates
        : {
            ...updates,
            core_transaction: transaction,
            core_transaction_href: UPDATE_ENDPOINT.coreState(transaction.id),
          }
    );
  };
}

export async function saveUpdateSettings(settings: UpdatesSettingsWire): Promise<UpdatesWire> {
  return decodeResponse(UpdatesSchema, await putUpdateSettings(settings), 'updates');
}

export async function runUpdatesCheck(): Promise<UpdatesWire> {
  return decodeResponse(UpdatesSchema, await postUpdatesCheck(), 'updates');
}

export async function startCoreUpdate(): Promise<ApplyTransactionWire> {
  return decodeResponse(ApplyTransactionSchema, await postCoreUpdate(), 'core update apply');
}

export async function confirmCoreUpdate(id: string): Promise<ApplyTransactionWire> {
  return decodeResponse(ApplyTransactionSchema, await postCoreUpdateConfirm(id), 'core update apply');
}

export async function startPanelUpdateOnline(options?: { allowWithoutRollback?: boolean }): Promise<PanelUpdateWire> {
  return decodeResponse(PanelUpdateSchema, await postPanelUpdateOnline(options), 'panel update');
}

export async function startPanelUpdateUpload(params: {
  file: File;
  previousFile?: File;
  allowWithoutRollback?: boolean;
}): Promise<PanelUpdateWire> {
  return decodeResponse(PanelUpdateSchema, await postPanelUpdateUpload(params), 'panel update');
}

export { deletePanelUpdateNotice };
