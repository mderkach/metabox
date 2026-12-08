import { useCallback, useRef } from 'react';
import { useTranslation } from 'react-i18next';

import { useConnectionStream } from '@entities/Connection';
import { useClashConfigs, useDaemonStatus, useRuntimeStream } from '@entities/Daemon';
import { useLastRoutingFailure } from '@entities/Diag';
import { useProxies, useProxyLatency } from '@entities/Proxy';
import { hasClashModeRules, resolveDefaultClashMode } from '@features/Daemon/DaemonMode';
import { useTestProxyDelays } from '@features/Proxy/ProxyDelay';
import { SHARED_NS } from '@shared/i18n';
import { useLiveRegion } from '@shared/lib/useLiveRegion';
import { LiveRegion } from '@shared/ui';
import { PageHeader } from '@widgets/PageHeader';

import { OVERVIEW_NS } from '../i18n/Overview.namespace.generated';
import { useOverviewOutbounds, useOverviewRuntime, useOverviewVerdict } from '../lib';
import { useOverviewRateHistory } from '../lib/Overview.rateHistory';
import { useOverviewRecovery } from '../lib/Overview.recovery';
import { toOverviewAttention } from '../model/Overview.attention';
import type { OverviewLinks } from '../model/Overview.links';
import { OverviewAttention } from './OverviewAttention';
import { OverviewConnections } from './OverviewConnections';
import { OverviewHeaderActions } from './OverviewHeaderActions';
import { OverviewOutbounds } from './OverviewOutbounds';
import { OverviewReadings } from './OverviewReadings';
import { OverviewStatus } from './OverviewStatus';
import { OverviewStopped } from './OverviewStopped';
import { OverviewTraffic } from './OverviewTraffic';
import { OverviewVerdict } from './OverviewVerdict';

export function OverviewPage({ links }: { links: OverviewLinks }) {
  const { t } = useTranslation(OVERVIEW_NS);
  useConnectionStream();
  useRuntimeStream();

  const runtime = useOverviewRuntime();
  const status = useDaemonStatus();
  const lastRoutingFailure = useLastRoutingFailure();
  const proxies = useProxies();
  const clash = useClashConfigs();
  const latency = useProxyLatency(
    { daemon: status.data?.instance, pid: runtime.system?.singbox?.pid, startedAt: runtime.startedAt },
    !runtime.stopped
  );
  const { rows, config, fallback, simpleAvailable } = useOverviewOutbounds(
    runtime,
    proxies.data,
    latency.data?.servers
  );
  const rateHistory = useOverviewRateHistory(
    runtime.coreGap === null && runtime.reachable ? runtime.system : null,
    rows
  );
  const mode = clash.data?.mode.toLowerCase();
  const running = runtime.reachable && !runtime.stopped;
  const defaultMode =
    running &&
    clash.data !== undefined &&
    clash.data.modeList.length > 1 &&
    config.data !== undefined &&
    hasClashModeRules(config.data.text)
      ? resolveDefaultClashMode(config.data.text, clash.data.modeList)
      : null;
  const nonDefaultMode = defaultMode !== null && mode !== undefined && mode !== defaultMode.toLowerCase();
  const latencyAvailable = latency.data?.available ?? !latency.isLoadingError;
  const showAttention = running && runtime.live;
  const cacheNotice = showAttention ? status.data?.recovery : undefined;
  const routingFailure = showAttention ? lastRoutingFailure : undefined;
  const attention =
    showAttention && latencyAvailable && mode !== 'direct'
      ? toOverviewAttention(rows, latency.data?.servers, proxies.data?.groups)
      : [];
  const verdict = useOverviewVerdict(
    runtime,
    latency.data?.servers,
    proxies.data,
    links,
    attention.length > 0 || cacheNotice !== undefined || routingFailure !== undefined || nonDefaultMode
  );
  const headline = runtime.stopped ? { ...verdict, hint: '', action: null } : verdict;
  const { test, isPending: probesPending } = useTestProxyDelays();

  // A measurement changes numbers in place: visible to the eye, but for a screen reader
  // the result is announced by one region per screen.
  const { message, announce } = useLiveRegion();
  const overviewHeadingRef = useRef<HTMLHeadingElement>(null);
  const recovery = useOverviewRecovery(runtime.stopped, overviewHeadingRef);
  const primaryStart = runtime.stopped && recovery.version?.canRestore !== true;
  const readingsRef = useRef<HTMLDivElement>(null);

  const onLatencyTested = useCallback(() => {
    announce(t('announce.latencyTested'));
  }, [announce, t]);

  const onTestServers = useCallback(
    async function testServers(servers: readonly string[]) {
      if (await test(servers)) {
        onLatencyTested();
      }
    },
    [test, onLatencyTested]
  );

  return (
    <>
      <PageHeader
        title={t('section.overview', { ns: SHARED_NS })}
        headingRef={overviewHeadingRef}
        className='items-center'
        actions={running ? <OverviewHeaderActions /> : undefined}
      >
        <OverviewVerdict verdict={headline} />
      </PageHeader>

      <LiveRegion message={message} />

      <div className='relative flex min-h-0 grow flex-col gap-6 overflow-y-auto px-4 py-5 *:shrink-0 sm:px-6'>
        {runtime.stopped && <OverviewStopped logsTo={links.logs} recovery={recovery} />}
        {primaryStart && <OverviewStatus recovery={recovery} />}
        <OverviewAttention
          items={attention}
          cacheNotice={cacheNotice}
          routingFailure={routingFailure}
          diagnosticsTo={links.diagnostics}
          pageHeading={overviewHeadingRef}
          probesPending={probesPending}
          onTest={onTestServers}
        />
        <OverviewTraffic runtime={runtime} connectionsTo={links.connections} />
        <div className='grid gap-6 min-[110rem]:grid-cols-[minmax(0,1.6fr)_minmax(0,1fr)] min-[110rem]:items-start'>
          <OverviewOutbounds
            readingsRef={readingsRef}
            rows={rows}
            links={links}
            simpleAvailable={simpleAvailable}
            history={rateHistory}
            periodSeconds={runtime.system?.share.seconds}
            reachable={runtime.reachable}
            gap={runtime.coreGap}
            waiting={config.isPending || runtime.system === null}
            failure={config.isLoadingError ? config : undefined}
            latencyAvailable={latencyAvailable}
          />
          <OverviewConnections runtime={runtime} fallback={fallback} deviceLink={links.device} />
        </div>
        <OverviewReadings runtime={runtime} />
        {runtime.reachable && !primaryStart && <OverviewStatus recovery={runtime.stopped ? recovery : undefined} />}
      </div>
    </>
  );
}
