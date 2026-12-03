import { z } from 'zod';

import {
  INTERCEPTION_IMPACT_REASON,
  INTERCEPTION_IMPACT_STATUS,
  InterceptionImpactSchema,
} from '@shared/api/daemon.generated';

export { ACCESS_MODE, DataplaneSchema } from '@shared/api/daemon.generated';
export type { DataplaneChangeWire, DataplaneWire, ModelWire as DataplaneModelWire } from '@shared/api/daemon.generated';

export const DataplaneAssessmentSchema = z.object({
  interception_impact: InterceptionImpactSchema.extend({
    status: z.enum(INTERCEPTION_IMPACT_STATUS),
    reason: z.enum(INTERCEPTION_IMPACT_REASON).optional(),
  }).refine(
    ({ status, reason, address, subnet }) =>
      status !== 'removed' ||
      (address !== undefined &&
        (reason === 'explicit_exclusion' ||
          reason === 'no_longer_listed_by_address' ||
          (reason === 'no_longer_listed_by_subnet' && subnet !== undefined))),
    { message: 'removed interception requires the client address and matching rule' }
  ),
});
