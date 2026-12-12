import { queryOptions, useQuery } from '@tanstack/react-query';

import { ApiError, CACHE_TIME, decodeResponse } from '@shared/api';

import { adaptPanelAccess } from '../model/Access.adapter';
import { getPanelAccess } from './Access.api';
import { PanelAccessWireSchema } from './Access.schema';

const NOT_FOUND = 404;

export const ACCESS_QUERY = {
  all: ['access'] as const,
  state: () => [...ACCESS_QUERY.all, 'state'] as const,
} as const;

export function isAccessNotFoundError(error: unknown): boolean {
  return error instanceof ApiError && error.status === NOT_FOUND && error.code === 'not_found';
}

export function getPanelAccessOptions() {
  return queryOptions({
    queryKey: ACCESS_QUERY.state(),
    queryFn: async (context) => {
      const wire = decodeResponse(PanelAccessWireSchema, await getPanelAccess(context), 'access');
      return adaptPanelAccess(wire);
    },
    staleTime: CACHE_TIME.Minute,
    gcTime: CACHE_TIME.Hour,
  });
}

export function usePanelAccess() {
  return useQuery(getPanelAccessOptions());
}
