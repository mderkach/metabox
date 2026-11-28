import { useEffect, useRef } from 'react';
import { useTranslation } from 'react-i18next';

import { SERVICE_STATUS, toConfirmedStatus, useDaemonStatus, useServiceState } from '@entities/Daemon';
import { ACL_MODE, useDataplane, type Dataplane } from '@entities/Dataplane';
import { formatAge, formatBytes, formatRate } from '@shared/lib/format';

import { OVERVIEW_NS } from '../i18n/Overview.namespace.generated';
import type { OverviewRuntime } from '../lib';
import { formatCelsius, formatLoad } from '../lib/Overview.temperature';

function interceptionKey(dataplane?: Dataplane) {
  if (dataplane === undefined) return 'readings.interceptionUnknown';
  if (!dataplane.model.enabled) return 'readings.interceptionOff';
  if (dataplane.model.aclMode === ACL_MODE.All) return 'readings.interceptionAll';
  if (dataplane.model.aclMode === ACL_MODE.Listed) return 'readings.interceptionListed';

  return 'readings.interceptionUnknown';
}

export function useOverviewReadings({ system, uplink, memory, reachable, readingsUnavailable }: OverviewRuntime) {
  const { t } = useTranslation(OVERVIEW_NS);
  const daemon = useDaemonStatus();
  const service = useServiceState();
  const dataplane = useDataplane();
  const wasReachable = useRef(reachable);
  const refetchDataplane = dataplane.refetch;

  useEffect(
    function refreshInterceptionAfterReconnect() {
      if (reachable && !wasReachable.current) void refetchDataplane({ cancelRefetch: false });
      wasReachable.current = reachable;
    },
    [reachable, refetchDataplane]
  );

  const serviceState = service.data;
  const coreStatus = serviceState === undefined ? null : toConfirmedStatus(serviceState);
  const coreRunning = coreStatus === SERVICE_STATUS.Running;
  const showCoreReadings = coreStatus === null || coreRunning;
  const process = showCoreReadings ? system?.singbox : undefined;
  const coreType = daemon.data?.coreType ?? '';
  const coreVariant = daemon.data?.coreVariant ?? '';
  const coreName = coreVariant === '' ? coreType : `${coreType}-${coreVariant}`;
  const coreVersion = daemon.data?.singboxVersion ?? '';
  const hottest = system?.thermal.reduce<(typeof system.thermal)[number] | undefined>(
    (max, zone) => (max === undefined || zone.celsius > max.celsius ? zone : max),
    undefined
  );

  const firstReadingNote = t(readingsUnavailable ? 'readings.unavailable' : 'readings.waiting');
  const staleNote = readingsUnavailable ? t('readings.stale') : undefined;

  return {
    note: system === null ? firstReadingNote : staleNote,
    router:
      system === null
        ? undefined
        : {
            load: t('device.ofCores', {
              load: formatLoad(system.load.one),
              cores: t('device.cores', { count: system.load.cores }),
            }),
            memory: t('device.ofTotal', {
              used: formatBytes(system.memory.total - system.memory.available),
              total: formatBytes(system.memory.total),
            }),
            temperature: hottest === undefined ? undefined : `${formatCelsius(hottest.celsius)} · ${hottest.name}`,
            uptime: formatAge(system.uptime),
            uplink:
              system.uplink === undefined
                ? undefined
                : {
                    name: system.uplink.name,
                    rates: t('readings.uplinkRate', { down: formatRate(uplink.rx), up: formatRate(uplink.tx) }),
                  },
          },
    core: {
      type: coreType === '' ? undefined : coreName,
      version: coreVersion === '' ? undefined : coreVersion,
      rss: process === undefined ? undefined : formatBytes(process.rss),
      pid: process === undefined ? undefined : String(process.pid),
      uptime:
        coreRunning && serviceState?.managed === true && serviceState.uptime > 0
          ? formatAge(serviceState.uptime)
          : undefined,
      heap: showCoreReadings && memory > 0 ? formatBytes(memory) : undefined,
      interception: t(interceptionKey(dataplane.data)),
      observation:
        dataplane.data === undefined
          ? undefined
          : t(dataplane.data.applied ? 'readings.rulesObserved' : 'readings.rulesAbsent'),
    },
    daemon: {
      version: daemon.data?.version,
      rss: system === null ? undefined : formatBytes(system.daemon.rss),
      goroutines: system === null ? undefined : String(system.daemon.goroutines),
    },
  };
}
