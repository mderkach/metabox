import { useCallback, useRef } from 'react';
import { useTranslation } from 'react-i18next';

import { useConnectionStream } from '@entities/Connection';
import { useClashConfigs, useDaemonInstance, useRuntimeStream } from '@entities/Daemon';
import { useProxies, useProxyLatency } from '@entities/Proxy';
import { useTestProxyDelays } from '@features/Proxy/ProxyDelay';
import { SHARED_NS } from '@shared/i18n';
import { useNarrowScreen } from '@shared/lib/media';
import { useLiveRegion } from '@shared/lib/useLiveRegion';
import { LiveRegion } from '@shared/ui';
import { PageHeader } from '@widgets/PageHeader';

import { OVERVIEW_NS } from '../i18n/Overview.namespace.generated';
import { useOverviewOutbounds, useOverviewRuntime, useOverviewVerdict } from '../lib';
import { useOverviewRateHistory } from '../lib/Overview.rateHistory';
import { toOverviewAttention } from '../model/Overview.attention';
import type { OverviewLinks } from '../model/Overview.links';
import { OverviewAttention } from './OverviewAttention';
import { OverviewCheck } from './OverviewCheck';
import { OverviewConnections } from './OverviewConnections';
import { OverviewDevice } from './OverviewDevice';
import { OverviewHeaderActions } from './OverviewHeaderActions';
import { OverviewModeBanner } from './OverviewModeBanner';
import { OverviewOutbounds } from './OverviewOutbounds';
import { OverviewProcess } from './OverviewProcess';
import { OverviewStatus } from './OverviewStatus';
import { OverviewStopped } from './OverviewStopped';
import { OverviewTraffic } from './OverviewTraffic';
import { OverviewTrafficDetails } from './OverviewTrafficDetails';
import { OverviewVerdict } from './OverviewVerdict';

export function OverviewPage({ links }: { links: OverviewLinks }) {
  const { t } = useTranslation(OVERVIEW_NS);
  useConnectionStream();
  useRuntimeStream();

  const runtime = useOverviewRuntime();
  const daemon = useDaemonInstance();
  const proxies = useProxies();
  const clash = useClashConfigs();
  const latency = useProxyLatency(
    { daemon, pid: runtime.system?.singbox?.pid, startedAt: runtime.startedAt },
    !runtime.stopped
  );
  const { rows, config } = useOverviewOutbounds(runtime, proxies.data, latency.data?.servers);
  const rateHistory = useOverviewRateHistory(
    runtime.coreGap === null && runtime.reachable ? runtime.system : null,
    rows
  );
  const mode = clash.data?.mode.toLowerCase();
  const running = runtime.reachable && !runtime.stopped;
  const latencyAvailable = latency.data?.available ?? !latency.isLoadingError;
  const attention =
    running && runtime.live && latencyAvailable && mode !== 'direct' && mode !== 'global'
      ? toOverviewAttention(rows, latency.data?.servers, proxies.data?.groups)
      : [];
  const verdict = useOverviewVerdict(runtime, latency.data?.servers, proxies.data, links, attention.length > 0);
  const headline = runtime.stopped ? { ...verdict, hint: '', action: null } : verdict;
  const { test, isPending: probesPending } = useTestProxyDelays();

  // A measurement changes numbers in place: visible to the eye, but for a screen reader
  // the result is announced by one region per screen.
  const { message, announce } = useLiveRegion();
  const narrow = useNarrowScreen();
  const modeTriggerRef = useRef<HTMLButtonElement>(null);
  const overviewHeadingRef = useRef<HTMLHeadingElement>(null);
  const readingsRef = useRef<HTMLDivElement>(null);

  const onLatencyTested = useCallback(() => {
    announce(t('announce.latencyTested'));
  }, [announce, t]);

  const onTestServers = useCallback(
    async function testServers(servers: readonly string[]) {
      if (await test(servers)) {
        if (document.activeElement === document.body) readingsRef.current?.focus({ preventScroll: true });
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
        actions={running ? <OverviewHeaderActions modeTriggerRef={modeTriggerRef} /> : undefined}
      >
        <OverviewVerdict verdict={headline} />
      </PageHeader>

      <LiveRegion message={message} />

      <div className='flex min-h-0 grow flex-col gap-6 overflow-y-auto px-4 py-5 *:shrink-0 sm:px-6'>
        <OverviewModeBanner configText={config.data?.text} active={running} modeTriggerRef={modeTriggerRef} />
        {runtime.stopped && <OverviewStopped logsTo={links.logs} startFocusRef={overviewHeadingRef} />}
        <OverviewAttention items={attention} probesPending={probesPending} onTest={onTestServers} />
        <OverviewTraffic runtime={runtime} />
        <OverviewOutbounds
          readingsRef={readingsRef}
          rows={rows}
          history={rateHistory}
          periodSeconds={runtime.system?.share.seconds}
          reachable={runtime.reachable}
          gap={runtime.coreGap}
          waiting={config.isPending || runtime.system === null}
          failure={config.isLoadingError ? config : undefined}
          latencyAvailable={latencyAvailable}
        />
        <OverviewTrafficDetails runtime={runtime} />
        <OverviewConnections links={links} runtime={runtime} latency={latency} onLatencyTested={onLatencyTested} />
        {running && (
          <>
            <OverviewStatus />
            <OverviewCheck diagnosticsTo={links.diagnostics} onChecked={announce} />
          </>
        )}
        <OverviewDevice system={runtime.system} collapsible={narrow} />
        <OverviewProcess runtime={runtime} collapsible={narrow} />
      </div>
    </>
  );
}
