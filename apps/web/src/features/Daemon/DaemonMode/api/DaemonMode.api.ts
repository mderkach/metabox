import { useIsMutating, useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import i18next from 'i18next';
import { toast } from 'sonner';

import { getConfigOptions } from '@entities/Config';
import { DAEMON_QUERY, getClashConfigsOptions, setClashMode } from '@entities/Daemon';
import { SHARED_NS } from '@shared/i18n';
import { MS_IN_SECOND } from '@shared/lib/time';

import { DaemonModeStore } from '../model';

const CLASH_MODE_MUTATION = [...DAEMON_QUERY.all, 'clash-mode'] as const;
const MODE_UNDO_SECONDS = 10;
export const MODE_UNDO_MS = MODE_UNDO_SECONDS * MS_IN_SECOND;
const MODE_UNDO_TOAST_ID = 'clash-mode-undo';

export interface SetClashModeInput {
  mode: string;
  undo?: { previousMode: string; modeLabel: string };
}

export function useClashModePending(): boolean {
  return useIsMutating({ mutationKey: CLASH_MODE_MUTATION }) > 0;
}

/**
 * Applied config text for mode visibility and labels. Shares the `config` query cache
 * without triggering error toasts on screens that did not ask for the config.
 */
export function useAppliedConfigText(enabled = true): string | undefined {
  const config = useQuery({
    ...getConfigOptions(),
    enabled,
    meta: { showError: false },
  });

  return config.data?.text;
}

/**
 * Routing mode change. The update is optimistic, as for node switching: the
 * config is not written, and waiting for the response would read as a hung
 * switch. Rereading after the response is required: sing-box silently skips a
 * mode it does not know.
 */
export function useSetClashMode() {
  const queryClient = useQueryClient();
  const { queryKey } = getClashConfigsOptions();

  const mutation = useMutation({
    mutationKey: CLASH_MODE_MUTATION,
    mutationFn: async (input: string | SetClashModeInput) =>
      setClashMode(typeof input === 'string' ? input : input.mode),
    meta: { showError: true, errorMessageKey: 'toast.clashMode.failed' },
    onMutate: async (input) => {
      const mode = typeof input === 'string' ? input : input.mode;
      await queryClient.cancelQueries({ queryKey });

      const previous = queryClient.getQueryData(queryKey);

      if (previous !== undefined) {
        queryClient.setQueryData(queryKey, { ...previous, mode });
      }

      return { previous };
    },
    onError: (_error, _input, context) => {
      if (context?.previous !== undefined) {
        queryClient.setQueryData(queryKey, context.previous);
      }
    },
    onSuccess: (_data, input) => {
      const nextMode = typeof input === 'string' ? input : input.mode;
      DaemonModeStore.getState().markSwitched(nextMode);

      if (typeof input !== 'string' && input.undo !== undefined) {
        const { previousMode, modeLabel } = input.undo;
        toast.success(i18next.t('toast.clashMode.switched', { ns: SHARED_NS, mode: modeLabel }), {
          id: MODE_UNDO_TOAST_ID,
          duration: MODE_UNDO_MS,
          action: {
            label: i18next.t('clashMode.undo', { ns: SHARED_NS }),
            onClick: () => {
              toast.dismiss(MODE_UNDO_TOAST_ID);
              mutation.mutate({ mode: previousMode });
            },
          },
        });
      } else {
        toast.dismiss(MODE_UNDO_TOAST_ID);
      }
    },
    onSettled: async () => queryClient.invalidateQueries({ queryKey }),
  });

  return mutation;
}
