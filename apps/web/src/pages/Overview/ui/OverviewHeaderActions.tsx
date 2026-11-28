import { memo, type RefObject } from 'react';

import { SERVICE_ACTION, SERVICE_STATUS, toConfirmedStatus, useServiceState } from '@entities/Daemon';
import { useServiceAction, useServiceActionPending } from '@features/Daemon/DaemonControl';
import { DaemonServiceRestart } from '@widgets/Daemon/DaemonService';

import { OverviewModeControl } from './OverviewModeControl';

function OverviewHeaderActionsProto({ modeTriggerRef }: { modeTriggerRef?: RefObject<HTMLButtonElement | null> }) {
  const service = useServiceState();
  const action = useServiceAction();
  const actionPending = useServiceActionPending();

  if (service.data?.managed !== true || toConfirmedStatus(service.data) !== SERVICE_STATUS.Running) return null;

  return (
    <div className='flex min-w-0 flex-wrap items-center gap-2 max-sm:w-full max-sm:[&>button]:w-full'>
      <OverviewModeControl triggerRef={modeTriggerRef} />
      <DaemonServiceRestart
        disabled={actionPending}
        emphasize
        fullLabel
        onConfirm={() => {
          action.mutate(SERVICE_ACTION.Restart);
        }}
      />
    </div>
  );
}

export const OverviewHeaderActions = memo(OverviewHeaderActionsProto);
