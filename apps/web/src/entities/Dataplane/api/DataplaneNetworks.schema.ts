import { z } from 'zod';

import { DataplaneNetworksSchema as NetworksSchema, NetworkSchema } from '@shared/api/daemon.generated';

export const DataplaneNetworksSchema = NetworksSchema.extend({
  networks: z.array(
    NetworkSchema.extend({
      role: z.enum(['local', 'uplink', 'unknown']),
    })
  ),
});

export type DataplaneNetworksWire = z.infer<typeof DataplaneNetworksSchema>;
