import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { renderWithRouter } from '@test/renderWithRouter';
import { server } from '@test/server';
import { act, renderHook, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import type { JSONPath } from 'jsonc-parser';
import { http, HttpResponse } from 'msw';
import type { ReactNode } from 'react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { ConfigDocumentState, ConfigDocumentStore } from '@entities/Config';
import { DAEMON_ENDPOINT, getDaemonStatusOptions } from '@entities/Daemon';
import { DAEMON_STATUS_FIXTURE } from '@entities/Daemon/__tests__/Daemon.fixture';

import { ConfigDnsAlignmentBanner, ConfigDnsAlignmentJsonPanel, useDnsAlignmentRepair } from '../index';

const MISMATCH_JSONC = `{
  // Keep imported router comment
  "inbounds": [{ "type": "mixed", "tag": "mixed-in" }],
  "outbounds": [
    { "type": "direct", "tag": "direct" },
    { "type": "vless", "tag": "proxy", "server": "198.51.100.1", "server_port": 443, "uuid": "REDACTED" }
  ],
  "dns": {
    "servers": [
      { "type": "https", "tag": "dns-direct", "server": "1.1.1.1" },
      { "type": "https", "tag": "dns-remote", "server": "8.8.8.8", "detour": "proxy" }
    ],
    "rules": [
      { "domain_suffix": ["ok.example"], "action": "route", "server": "dns-remote" }
    ],
    "final": "dns-direct"
  },
  "route": {
    "rules": [
      { "domain_suffix": ["ok.example", "leaked.example"], "outbound": "proxy" }
    ],
    "final": "direct"
  }
}`;

const UNKNOWN_INGRESS_CONFIG = JSON.stringify(
  {
    inbounds: [{ type: 'tun', tag: 'tun-in' }],
    outbounds: [{ type: 'direct', tag: 'direct' }],
    dns: { servers: [{ type: 'https', tag: 'dns-direct', server: '1.1.1.1' }], final: 'dns-direct' },
    route: { rules: [{ domain: ['a.example'], outbound: 'direct' }], final: 'direct' },
  },
  null,
  2
);

function serveExtendedDaemon() {
  server.use(
    http.get(DAEMON_ENDPOINT.status(), () =>
      HttpResponse.json({
        ...DAEMON_STATUS_FIXTURE,
        core: { type: 'sing-box', variant: 'extended', version: '1.14.3-extended-2.7.3' },
      })
    )
  );
}

function ReactiveBanner() {
  const draft = ConfigDocumentState.use.draft();
  const applied = ConfigDocumentState.use.applied();
  const text = draft ?? applied ?? '';
  return <ConfigDnsAlignmentBanner text={text} />;
}

describe('ConfigDnsAlignment', () => {
  beforeEach(() => {
    ConfigDocumentStore.getState().reset();
    serveExtendedDaemon();
  });

  afterEach(() => {
    ConfigDocumentStore.getState().reset();
  });

  it('renders findings in Banner with expandable explanation and stages a JSONC-preserving repair', async () => {
    const user = userEvent.setup();
    ConfigDocumentStore.getState().load(MISMATCH_JSONC);

    renderWithRouter(ReactiveBanner);

    expect(await screen.findByText(/маршрут DNS не совпадает с путём трафика/i)).toBeInTheDocument();
    expect(screen.getByText('leaked.example')).toBeInTheDocument();

    const explainToggle = screen.getByText('Почему пути расходятся');
    await user.click(explainToggle);
    expect(screen.getByText(/направляет трафик через: Прокси «proxy»/)).toBeInTheDocument();

    await user.click(screen.getByRole('button', { name: /Исправить DNS в черновике/i }));

    await waitFor(() => {
      expect(ConfigDocumentStore.getState().draft).toContain('// Keep imported router comment');
    });
    expect(ConfigDocumentStore.getState().draft).toContain('"leaked.example"');
    expect(screen.getByText(/Правка DNS добавлена в черновик/)).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: /Исправить DNS в черновике/i })).not.toBeInTheDocument();
  });

  it('renders honest unknown notice when DNS ingress is unconfirmed', async () => {
    ConfigDocumentStore.getState().load(UNKNOWN_INGRESS_CONFIG);

    renderWithRouter(() => <ConfigDnsAlignmentBanner text={UNKNOWN_INGRESS_CONFIG} />);

    expect(
      await screen.findByText(/Согласованность DNS не подтверждена: не найден гарантированный перехват/)
    ).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: /Исправить DNS в черновике/i })).not.toBeInTheDocument();
  });

  it('shows line numbers and calls onJumpPath for route and DNS in JsonPanel', async () => {
    const user = userEvent.setup();
    const onJumpPath = vi.fn<(path: JSONPath) => void>();
    ConfigDocumentStore.getState().load(MISMATCH_JSONC);

    renderWithRouter(() => <ConfigDnsAlignmentJsonPanel text={MISMATCH_JSONC} onJumpPath={onJumpPath} />);

    const inspectButton = await screen.findByRole('button', { name: /Показать и исправить/i });
    await user.click(inspectButton);

    const routeJump = await screen.findByRole('button', { name: /Маршрут №1 \(стр\./i });
    const dnsJump = screen.getByRole('button', { name: /DNS \(стр\./i });

    await user.click(routeJump);
    expect(onJumpPath).toHaveBeenCalledWith(['route', 'rules', 0]);

    await user.click(dnsJump);
    expect(onJumpPath).toHaveBeenCalledWith(['dns', 'final']);
  });

  it('refuses to stage repair on stale draft when core version or document changes concurrently', () => {
    ConfigDocumentStore.getState().load(MISMATCH_JSONC);
    const client = new QueryClient({ defaultOptions: { queries: { staleTime: Infinity } } });
    const statusOptions = getDaemonStatusOptions();
    const status = {
      ...DAEMON_STATUS_FIXTURE,
      core: { type: 'sing-box' as const, variant: 'extended' as const, version: '1.14.3-extended-2.7.3' },
    };
    client.setQueryData(statusOptions.queryKey, status);

    const wrapper = ({ children }: { children: ReactNode }) => (
      <QueryClientProvider client={client}>{children}</QueryClientProvider>
    );

    const { result, unmount } = renderHook(() => useDnsAlignmentRepair(MISMATCH_JSONC), { wrapper });

    try {
      const findingId = result.current.summary.findings[0].id;
      act(() => {
        client.setQueryData(statusOptions.queryKey, {
          ...status,
          core: { ...status.core, version: '1.12.0' },
        });
        result.current.stageRepair(findingId);
      });

      expect(result.current.feedback).toMatchObject({ kind: 'stale', findingId });
      expect(ConfigDocumentStore.getState().draft).toBeNull();
    } finally {
      unmount();
      client.clear();
      ConfigDocumentStore.getState().reset();
    }
  });
});
