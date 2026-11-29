import { useMemo } from 'react';

import { ConfigDocumentState, parseConfig, useConfig } from '@entities/Config';
import { useOutboundMetadata, type ProxyRuntime, type ServerLatencies } from '@entities/Proxy';
import { useRuleTitle } from '@entities/Rule';

import {
  toOverviewOutboundConfig,
  toOverviewOutboundConnections,
  toOverviewOutbounds,
} from '../model/Overview.outbounds';
import type { OverviewRuntime } from './Overview.lib';

export function useOverviewOutbounds(
  runtime: Pick<OverviewRuntime, 'system' | 'connections'>,
  proxies: ProxyRuntime | undefined,
  latencies: ServerLatencies | undefined
) {
  const config = useConfig();
  const draft = ConfigDocumentState.use.draft();
  const simpleAvailable = useMemo(
    () => (draft === null ? config.data?.config : parseConfig(draft).config) != null,
    [draft, config.data?.config]
  );
  const metadata = useOutboundMetadata();
  const { subject } = useRuleTitle();
  const { connections: active, system } = runtime;
  const text = config.data?.text;
  const parsed = config.data?.config ?? null;
  const outboundConfig = useMemo(
    () => (text === undefined ? null : toOverviewOutboundConfig(text, parsed)),
    [text, parsed]
  );
  const catchAll = outboundConfig?.fallback?.rule?.target;
  const connections = useMemo(
    () => (active === null ? null : toOverviewOutboundConnections(active, catchAll)),
    [active, catchAll]
  );
  const traffic = system?.outbounds;
  const rows = useMemo(
    () =>
      outboundConfig === null
        ? []
        : toOverviewOutbounds({
            config: outboundConfig,
            runtime: proxies,
            metadata: metadata.data,
            latencies,
            legacyNorm: metadata.isError,
            traffic,
            connections,
            subject,
          }),
    [outboundConfig, proxies, metadata.data, metadata.isError, latencies, traffic, connections, subject]
  );

  return { rows, config, fallback: outboundConfig?.fallback, simpleAvailable };
}
