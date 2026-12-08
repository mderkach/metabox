import { ChevronDown, Power, RotateCw } from 'lucide-react';
import { memo, useRef, useState } from 'react';
import { useTranslation } from 'react-i18next';

import { useConfig } from '@entities/Config';
import { SERVICE_ACTION, SERVICE_STATUS, toConfirmedStatus, useClashConfigs, useServiceState } from '@entities/Daemon';
import {
  DAEMON_CONTROL_NS,
  useDaemonRestart,
  useDaemonRestarting,
  useServiceAction,
  useServiceActionPending,
} from '@features/Daemon/DaemonControl';
import { DaemonModeSwitch, hasClashModeRules } from '@features/Daemon/DaemonMode';
import { SHARED_NS } from '@shared/i18n';
import {
  Button,
  ConfirmDialog,
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from '@shared/ui';
import { DAEMON_SERVICE_NS } from '@widgets/Daemon/DaemonService';

import { OVERVIEW_NS } from '../i18n/Overview.namespace.generated';

type ControlDialog = 'restartCore' | 'stopCore' | 'restartPanel' | null;

function OverviewHeaderActionsProto() {
  const { t } = useTranslation(OVERVIEW_NS);
  const service = useServiceState();
  const clash = useClashConfigs();
  const config = useConfig();
  const serviceAction = useServiceAction();
  const actionPending = useServiceActionPending();
  const daemonRestart = useDaemonRestart();
  const daemonRestarting = useDaemonRestarting();
  const menuTrigger = useRef<HTMLButtonElement>(null);
  const [dialog, setDialog] = useState<ControlDialog>(null);

  const status = service.data === undefined ? null : toConfirmedStatus(service.data);
  const canControlCore = service.data?.managed === true && status === SERVICE_STATUS.Running;
  const hasModeSwitch =
    (status === null || status === SERVICE_STATUS.Running) &&
    (clash.data?.modeList.length ?? 0) > 1 &&
    config.data !== undefined &&
    hasClashModeRules(config.data.text);

  return (
    <div className='flex min-w-0 flex-wrap items-center gap-2'>
      {hasModeSwitch && <DaemonModeSwitch inHeader />}

      <DropdownMenu>
        <DropdownMenuTrigger
          render={
            <Button
              ref={menuTrigger}
              type='button'
              variant='outline'
              size='default'
              disabled={actionPending || daemonRestarting}
              className='shrink-0'
            />
          }
        >
          {t('control.menu')}
          <ChevronDown data-icon='inline-end' aria-hidden='true' />
        </DropdownMenuTrigger>
        <DropdownMenuContent align='end' className='w-auto min-w-48'>
          {canControlCore && (
            <>
              <DropdownMenuItem
                disabled={actionPending}
                onClick={() => {
                  setDialog('restartCore');
                }}
              >
                <RotateCw aria-hidden='true' />
                {t('restart.confirm', { ns: DAEMON_SERVICE_NS })}
              </DropdownMenuItem>
              <DropdownMenuItem
                variant='destructive'
                disabled={actionPending}
                onClick={() => {
                  setDialog('stopCore');
                }}
              >
                <Power aria-hidden='true' />
                {t('stop.confirm', { ns: DAEMON_SERVICE_NS })}
              </DropdownMenuItem>
              <DropdownMenuSeparator />
            </>
          )}
          <DropdownMenuItem
            disabled={daemonRestarting}
            onClick={() => {
              setDialog('restartPanel');
            }}
          >
            <RotateCw aria-hidden='true' />
            {t(daemonRestarting ? 'restart.pending' : 'restart.confirm', { ns: DAEMON_CONTROL_NS })}
          </DropdownMenuItem>
        </DropdownMenuContent>
      </DropdownMenu>

      <ConfirmDialog
        open={dialog === 'restartCore'}
        onOpenChange={(open) => {
          if (!open) setDialog(null);
        }}
        title={t('restart.title', { ns: DAEMON_SERVICE_NS })}
        description={t('restart.description', { ns: DAEMON_SERVICE_NS })}
        cancelLabel={t('action.cancel', { ns: SHARED_NS })}
        confirmLabel={t('restart.confirm', { ns: DAEMON_SERVICE_NS })}
        destructive
        finalFocus={menuTrigger}
        onConfirm={() => {
          serviceAction.mutate(SERVICE_ACTION.Restart);
        }}
      />

      <ConfirmDialog
        open={dialog === 'stopCore'}
        onOpenChange={(open) => {
          if (!open) setDialog(null);
        }}
        title={t('stop.title', { ns: DAEMON_SERVICE_NS })}
        description={t('stop.description', { ns: DAEMON_SERVICE_NS })}
        cancelLabel={t('action.cancel', { ns: SHARED_NS })}
        confirmLabel={t('stop.confirm', { ns: DAEMON_SERVICE_NS })}
        destructive
        finalFocus={menuTrigger}
        onConfirm={() => {
          serviceAction.mutate(SERVICE_ACTION.Stop);
        }}
      />

      <ConfirmDialog
        open={dialog === 'restartPanel'}
        onOpenChange={(open) => {
          if (!open) setDialog(null);
        }}
        title={t('restart.title', { ns: DAEMON_CONTROL_NS })}
        description={t('restart.description', { ns: DAEMON_CONTROL_NS })}
        cancelLabel={t('action.cancel', { ns: SHARED_NS })}
        confirmLabel={t('restart.confirm', { ns: DAEMON_CONTROL_NS })}
        finalFocus={menuTrigger}
        onConfirm={() => {
          daemonRestart.mutate();
        }}
      />
    </div>
  );
}

export const OverviewHeaderActions = memo(OverviewHeaderActionsProto);
