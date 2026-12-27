import { useMutation, useQueryClient } from '@tanstack/react-query';

import { getConfigOptions } from '@entities/Config';
import { DELAY_TIMEOUT, isProbeFailure, PROXY_MUTATION, testProxyDelay, type ProbeOutcome } from '@entities/Proxy';
import { CACHE_TIME } from '@shared/api';

/**
 * How long a failed probe is remembered. The fork also drops history on a restart, and a
 * node fixed since would keep reading "did not answer" for as long as the outcome lives.
 */
const FAILED_PROBE_MEMORY_MINUTES = 5;
const FAILED_PROBE_MEMORY = FAILED_PROBE_MEMORY_MINUTES * CACHE_TIME.Minute;

/**
 * Probes node latency without invalidating the full proxy list per node.
 * Unreachable nodes resolve with `failed` (cached for `useProxies` since the fork does not record failures).
 */
export function useTestProxyDelay() {
  const client = useQueryClient();

  return useMutation({
    mutationKey: PROXY_MUTATION.delay(),
    mutationFn: async function requestProxyDelay(name: string): Promise<ProbeOutcome> {
      const configEtag = client.getQueryData(getConfigOptions().queryKey)?.etag;
      const revision = typeof configEtag === 'string' ? { configEtag } : {};

      try {
        const { delay } = await testProxyDelay(name);
        if (!Number.isFinite(delay) || delay < 0) throw new Error('Invalid proxy delay response');

        return { name, failed: delay === 0 || delay >= DELAY_TIMEOUT, ...revision };
      } catch (error) {
        if (isProbeFailure(error)) {
          return { name, failed: true, ...revision };
        }

        throw error;
      }
    },
    gcTime: FAILED_PROBE_MEMORY,
    meta: { showError: true, errorMessageKey: 'toast.proxy.delay.failed' },
  });
}
