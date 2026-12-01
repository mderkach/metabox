import { useMemo } from 'react';

import { ConfigDocumentState, parseConfig, toOutboundTypes, useConfig } from '@entities/Config';
import { ConnectionState, useConnectionStream } from '@entities/Connection';
import { useDaemonReachable, useServiceState } from '@entities/Daemon';
import { useProxies } from '@entities/Proxy';
import type { RuleDeviceTarget } from '@entities/Rule';

import { buildDeviceConnectionsDetail, buildDeviceRulesDetail } from '../model/Devices.details';

export function useDeviceRowDetails(device: RuleDeviceTarget) {
  useConnectionStream();

  const config = useConfig();
  const draft = ConfigDocumentState.use.draft();
  const proxies = useProxies();
  const service = useServiceState();
  const daemonReachable = useDaemonReachable();
  const connections = ConnectionState.use.active();
  const sampledAt = ConnectionState.use.sampledAt();

  const configText = config.data?.text ?? null;
  const activeText = draft ?? configText;

  const appliedConfig = config.data?.config ?? null;

  const outboundTypes = useMemo(() => {
    const parsed = activeText === null ? null : parseConfig(activeText).config;
    return parsed ? toOutboundTypes(parsed) : new Map<string, string>();
  }, [activeText]);

  const rules = useMemo(
    () =>
      buildDeviceRulesDetail({
        device,
        configText,
        draftText: draft,
        configPending: config.isPending,
        configError: config.isError,
        daemonReachable,
      }),
    [device, configText, draft, config.isPending, config.isError, daemonReachable]
  );

  const liveConnections = useMemo(
    () =>
      buildDeviceConnectionsDetail({
        device,
        connections,
        sampledAt,
        appliedConfig,
        proxies: proxies.data,
        proxiesPending: proxies.isPending,
        proxiesError: proxies.isError,
        service: service.data,
        servicePending: service.isPending,
        serviceError: service.isError,
        daemonReachable,
      }),
    [
      device,
      connections,
      sampledAt,
      appliedConfig,
      proxies.data,
      proxies.isPending,
      proxies.isError,
      service.data,
      service.isPending,
      service.isError,
      daemonReachable,
    ]
  );

  return { rules, connections: liveConnections, outboundTypes };
}
