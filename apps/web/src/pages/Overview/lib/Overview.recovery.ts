import { useLayoutEffect, useRef, type RefObject } from 'react';

import { toCheckFailure, useConfigVersions } from '@entities/Config';
import {
  SERVICE_ACTION,
  SERVICE_STATUS,
  isApplyActive,
  toConfirmedStatus,
  useDaemonStatus,
  useServiceState,
} from '@entities/Daemon';
import { useRestoreConfigVersion } from '@features/Config/ConfigApply';
import { useServiceAction, useServiceActionPending } from '@features/Daemon/DaemonControl';

import { toStoppedCause, toStoppedNetworkEffect } from '../model/Overview.stopped';

export type OverviewRecovery = ReturnType<typeof useOverviewRecovery>;

export function useOverviewRecovery(stopped: boolean, heading: RefObject<HTMLHeadingElement | null>) {
  const history = useConfigVersions({ enabled: stopped, staleTime: 0 });
  const daemon = useDaemonStatus();
  const service = useServiceState();
  const command = useServiceAction();
  const commandPending = useServiceActionPending();
  const restore = useRestoreConfigVersion();
  const { reset: resetRestore, isError: restoreRejected } = restore;
  const submitted = useRef(false);
  const trigger = useRef<HTMLButtonElement | null>(null);
  const status = service.data === undefined ? null : toConfirmedStatus(service.data);
  const version = history.isSuccess && !history.isFetching ? history.data.lastRunningVersion : null;
  const busy =
    commandPending ||
    restore.isPending ||
    isApplyActive(daemon.data?.transaction?.phase) ||
    isApplyActive(daemon.data?.dataplaneTransaction?.phase);

  useLayoutEffect(
    function restoreHeadingFocus() {
      if (status !== SERVICE_STATUS.Running) return;
      if (restoreRejected) resetRestore();
      const button = trigger.current;
      trigger.current = null;
      if (button !== null && !button.isConnected && document.activeElement === document.body) {
        heading.current?.focus({ preventScroll: true });
      }
    },
    [status, heading, restoreRejected, resetRestore]
  );

  async function submit(button: HTMLButtonElement, versionId?: number) {
    if (!stopped || busy || submitted.current) return;
    submitted.current = true;
    trigger.current = document.activeElement === button ? button : null;
    try {
      if (versionId === undefined) await command.mutateAsync(SERVICE_ACTION.Start);
      else await restore.mutateAsync(versionId);
    } catch {
      trigger.current = null;
    } finally {
      submitted.current = false;
    }
  }

  return {
    version,
    busy,
    check: restore.variables === version?.id ? toCheckFailure(restore.error) : null,
    cause: toStoppedCause(status, service.data?.lastError, daemon.data?.transaction, daemon.data?.dataplaneTransaction),
    // The passive dataplane response has no observation of the dnsmasq upstream for this stop.
    network: toStoppedNetworkEffect(status),
    start: (button: HTMLButtonElement) => {
      void submit(button);
    },
    restore: (button: HTMLButtonElement) => {
      if (version?.canRestore === true) void submit(button, version.id);
    },
  };
}
