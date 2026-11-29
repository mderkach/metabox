import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { server } from '@test/server';
import { act, renderHook, waitFor } from '@testing-library/react';
import { http, HttpResponse } from 'msw';
import { describe, expect, it, vi } from 'vitest';

import { DIAG_ENDPOINT } from '../api/Diag.endpoints';
import { getDiagOptions, useLastRoutingFailure } from '../api/Diag.query';
import type { CheckWire } from '../api/Diag.schema';

describe('the last interception routing check', () => {
  it.each([
    ['passed', [{ name: 'routing_setup', status: 'ok' }]],
    ['skipped', [{ name: 'routing_setup', status: 'skipped', reason: 'routing_setup_unavailable' }]],
    ['unavailable on an older daemon', [{ name: 'nft_chains', status: 'fail', reason: 'chains_missing' }]],
  ] satisfies [string, CheckWire[]][])(
    'clears the previous failure when the next routing check is %s',
    async (_, next) => {
      const client = new QueryClient({ defaultOptions: { queries: { gcTime: 0 } } });
      let checks: CheckWire[] = [{ name: 'routing_setup', status: 'fail', reason: 'local_route_missing' }];
      const probe = vi.fn<() => Response>(() => HttpResponse.json({ checks }));
      server.use(http.get(DIAG_ENDPOINT.report(), probe));

      const first = getDiagOptions({ proxy: '', run: 1 });
      const second = getDiagOptions({ proxy: 'node-b', run: 2 });
      await client.query(first);

      const { result } = renderHook(useLastRoutingFailure, {
        wrapper: ({ children }) => <QueryClientProvider client={client}>{children}</QueryClientProvider>,
      });
      expect(result.current?.reason).toBe('local_route_missing');
      expect(probe).toHaveBeenCalledTimes(1);

      checks = next;
      await act(async () => {
        await client.query(second);
      });
      await waitFor(() => {
        expect(result.current).toBeUndefined();
      });

      client.removeQueries({ queryKey: second.queryKey });
      expect(client.getQueryData(first.queryKey)).toBeDefined();
      expect(result.current).toBeUndefined();
      expect(probe).toHaveBeenCalledTimes(2);
    }
  );
});
