import { useQuery, useQueryClient } from '@tanstack/react-query';

import { hasManagedCatalogIngress, replaceReviewedDraft, useConfigStale } from '@entities/Config';
import { getDaemonStatusOptions } from '@entities/Daemon';
import { ACL_MODE, useDataplane, type Dataplane } from '@entities/Dataplane';

import { planCatalogService, type CatalogSelection } from './RuleCatalogAdd.plan';

function extendedVersion({ core }: { core: { type: string; variant?: string; version?: string } }) {
  return core.type === 'sing-box' && core.variant === 'extended' ? core.version : undefined;
}

function managedPlane(dataplane: Dataplane | undefined) {
  const model = dataplane?.model;

  if (model === undefined || !model.dnsHijack || model.ipv6 || model.aclMode !== ACL_MODE.Listed) {
    return undefined;
  }

  const noSources = model.sourceIp.length === 0 && model.sourceMac.length === 0 && model.wanProxyCidr.length === 0;
  return (model.enabled && dataplane?.applied === true) || noSources ? model : undefined;
}

export function useRuleCatalogDraft(reviewedBase: string) {
  const stale = useConfigStale();
  const client = useQueryClient();
  const options = getDaemonStatusOptions();
  const status = useQuery({ ...options, select: extendedVersion });
  const needsDataplane = hasManagedCatalogIngress(reviewedBase);
  const dataplane = useDataplane({ refreshObservation: true, enabled: needsDataplane });

  async function stage(
    selection: Omit<CatalogSelection, 'text' | 'coreVersion' | 'plane'>,
    reviewedText: string,
    managed: boolean,
    stillReviewing: () => boolean
  ): Promise<boolean> {
    const observation = managed ? await dataplane.refetch() : undefined;
    const plane = observation?.isSuccess === true ? managedPlane(observation.data) : undefined;
    if (managed && plane === undefined) return false;

    const currentStatus = client.getQueryState(options.queryKey);
    if (currentStatus?.status !== 'success') return false;

    const coreVersion = currentStatus.data && extendedVersion(currentStatus.data);
    const plan = planCatalogService({ ...selection, text: reviewedBase, coreVersion, plane });
    return (
      plan.ok &&
      plan.managed === managed &&
      plan.text === reviewedText &&
      stillReviewing() &&
      replaceReviewedDraft(reviewedBase, plan.text)
    );
  }

  return {
    stale,
    coreVersion: status.isSuccess ? status.data : undefined,
    plane: needsDataplane && dataplane.isSuccess ? managedPlane(dataplane.data) : undefined,
    stage,
  };
}
