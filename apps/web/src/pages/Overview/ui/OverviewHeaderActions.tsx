import { memo } from 'react';

import { useConfig } from '@entities/Config';
import { SERVICE_ACTION, SERVICE_STATUS, toConfirmedStatus, useClashConfigs, useServiceState } from '@entities/Daemon';
import { useServiceAction, useServiceActionPending } from '@features/Daemon/DaemonControl';
import { DaemonModeSwitch, hasClashModeRules } from '@features/Daemon/DaemonMode';
import { DaemonServiceRestart } from '@widgets/Daemon/DaemonService';

function OverviewHeaderActionsProto() {
  const service = useServiceState();
  const clash = useClashConfigs();
  const config = useConfig();
  const action = useServiceAction();
  const actionPending = useServiceActionPending();

  const status = service.data === undefined ? null : toConfirmedStatus(service.data);
  const canRestart = service.data?.managed === true && status === SERVICE_STATUS.Running;
  const hasModeSwitch =
    (status === null || status === SERVICE_STATUS.Running) &&
    (clash.data?.modeList.length ?? 0) > 1 &&
    config.data !== undefined &&
    hasClashModeRules(config.data.text);

  if (!canRestart && !hasModeSwitch) return null;

  return (
    <div className='flex min-w-0 flex-wrap items-center gap-2 max-sm:grid max-sm:w-full max-sm:[&>button]:min-h-11 max-sm:[&>button]:w-full'>
      {hasModeSwitch && <DaemonModeSwitch inHeader />}
      {canRestart && (
        <DaemonServiceRestart
          size='default'
          disabled={actionPending}
          emphasize
          fullLabel
          onConfirm={() => {
            action.mutate(SERVICE_ACTION.Restart);
          }}
        />
      )}
    </div>
  );
}

export const OverviewHeaderActions = memo(OverviewHeaderActionsProto);
