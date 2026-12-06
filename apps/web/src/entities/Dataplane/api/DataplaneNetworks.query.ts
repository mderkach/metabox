import { queryOptions, useQuery } from '@tanstack/react-query';

import { CACHE_TIME, decodeResponse } from '@shared/api';

import { toDataplaneNetworks } from '../model/DataplaneNetworks.adapter';
import { DATAPLANE_QUERY } from './Dataplane.query';
import { getDataplaneNetworks } from './DataplaneNetworks.api';
import { DataplaneNetworksSchema } from './DataplaneNetworks.schema';

export function getDataplaneNetworksOptions() {
  return queryOptions({
    queryKey: DATAPLANE_QUERY.networks(),
    queryFn: async function fetchDataplaneNetworks(context) {
      return decodeResponse(DataplaneNetworksSchema, await getDataplaneNetworks(context), 'dataplane networks');
    },
    staleTime: CACHE_TIME.Minute,
    gcTime: CACHE_TIME.Hour,
    meta: { showError: true, errorMessageKey: 'source.dataplaneNetworks' },
  });
}

export function useDataplaneNetworks() {
  return useQuery({ ...getDataplaneNetworksOptions(), select: toDataplaneNetworks });
}
