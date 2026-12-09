import { z } from 'zod';

import { sourceIpError } from '@entities/Dataplane';

export const DEVICE_ROUTE_ERROR = {
  SourceIpInvalid: 'sourceIpInvalid',
} as const;

export function isValidSourceIp(entry: string): boolean {
  return sourceIpError(entry) === null;
}

export const DeviceRouteSubnetsSchema = z.object({
  /** `source_ip` entries: IPv4 addresses and subnets without host bits */
  sourceIp: z.array(z.string()).refine((entries) => entries.every(isValidSourceIp), DEVICE_ROUTE_ERROR.SourceIpInvalid),
});

export type DeviceRouteSubnetsModel = z.infer<typeof DeviceRouteSubnetsSchema>;
