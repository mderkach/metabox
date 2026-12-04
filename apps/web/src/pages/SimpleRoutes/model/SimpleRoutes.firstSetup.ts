import { z } from 'zod';

import { ACL_MODE, type Dataplane } from '@entities/Dataplane';

export const FirstSetupSchema = z.object({
  /** Resolver for direct connections and for queries sent through the first server. */
  address: z.string().trim().pipe(z.ipv4()),
});

export type FirstSetupValues = z.infer<typeof FirstSetupSchema>;

export function canConfigureFirstSetup(dataplane: Dataplane | undefined): dataplane is Dataplane {
  if (typeof dataplane?.etag !== 'string') return false;

  const { model } = dataplane;
  return (
    model.dnsHijack &&
    model.aclMode === ACL_MODE.Listed &&
    model.sourceIp.length === 0 &&
    model.sourceMac.length === 0 &&
    model.sourceIpExclude.length === 0 &&
    model.sourceMacExclude.length === 0 &&
    model.wanProxyCidr.length === 0 &&
    !model.ipv6
  );
}
