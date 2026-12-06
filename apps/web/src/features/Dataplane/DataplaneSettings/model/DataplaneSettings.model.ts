import { z } from 'zod';

import type { DataplaneModel } from '@entities/Dataplane';

export const DataplaneSettingsSchema = z.object({
  enabled: z.boolean(),
  dnsHijack: z.boolean(),
  lanInterface: z.array(z.string()),
});

export type DataplaneSettingsValues = z.infer<typeof DataplaneSettingsSchema>;

export function sameNetworks(left: readonly string[], right: readonly string[]): boolean {
  return new Set(left).size === new Set(right).size && left.every((value) => right.includes(value));
}

export function settingsValues(model: DataplaneModel): DataplaneSettingsValues {
  return { enabled: model.enabled, dnsHijack: model.dnsHijack, lanInterface: [...model.lanInterface] };
}

/** Rebase only local edits; concurrent changes to untouched fields remain owned by the saved model. */
export function settingsCandidate(
  current: DataplaneModel,
  initial: DataplaneSettingsValues,
  draft: DataplaneSettingsValues
): DataplaneModel {
  return {
    ...current,
    ...(draft.enabled !== initial.enabled && { enabled: draft.enabled }),
    ...(draft.dnsHijack !== initial.dnsHijack && { dnsHijack: draft.dnsHijack }),
    ...(!sameNetworks(draft.lanInterface, initial.lanInterface) && { lanInterface: draft.lanInterface }),
  };
}

export function settingsChanged(current: DataplaneModel, next: DataplaneModel): boolean {
  return (
    current.enabled !== next.enabled ||
    current.dnsHijack !== next.dnsHijack ||
    !sameNetworks(current.lanInterface, next.lanInterface)
  );
}
