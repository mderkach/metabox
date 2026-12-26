import { useEffect } from 'react';

import { APPLY_PHASE, isApplyActive, useDaemonStatus, type ApplyTransaction } from '@entities/Daemon';
import { UpdateChainSelectors, UpdateChainStore, useCoreUpdateTransaction } from '@entities/Update';

import { useConfirmCoreUpdate, useStartPanelUpdateOnline } from '../api/UpdateSystem.api';

export interface CoreUpdateFlowState {
  transaction: ApplyTransaction | null;
  isConfirming: boolean;
  chainedPanel: boolean;
  confirm: () => void;
}

/**
 * Tracks the active core Apply transaction from `GET /api/status` (surviving
 * reloads) and automatically chains `POST /api/updates/panel` right after the
 * user confirms the core when a panel upgrade requires that core.
 */
export function useCoreUpdateFlow(): CoreUpdateFlowState {
  const status = useDaemonStatus();
  const statusTx = status.data?.coreTransaction ?? null;
  const txQuery = useCoreUpdateTransaction(statusTx?.id ?? null);
  const transaction = txQuery.data ?? statusTx;
  const confirmMutation = useConfirmCoreUpdate();
  const panelUpdate = useStartPanelUpdateOnline({ showError: true });
  const chainedPanel = UpdateChainSelectors.use.chainPanelAfterCore();

  useEffect(
    function clearChainOnCoreFailure() {
      if (
        transaction !== null &&
        (transaction.phase === APPLY_PHASE.RolledBack || transaction.phase === APPLY_PHASE.Failed)
      ) {
        UpdateChainStore.getState().setChainPanelAfterCore(false);
      }
    },
    [transaction]
  );

  const confirm = () => {
    if (transaction === null || !isApplyActive(transaction.phase)) return;

    confirmMutation.mutate(transaction.id, {
      onSuccess: (confirmed) => {
        if (confirmed.phase === APPLY_PHASE.Confirmed && UpdateChainStore.getState().chainPanelAfterCore) {
          UpdateChainStore.getState().setChainPanelAfterCore(false);
          panelUpdate.mutate({});
        }
      },
    });
  };

  return {
    transaction,
    isConfirming: confirmMutation.isPending,
    chainedPanel,
    confirm,
  };
}
