import type { AxiosRequestConfig } from 'axios';

import { ApiClientInstance } from '@shared/api';

import { DATAPLANE_ENDPOINT } from './Dataplane.endpoints';
import type { DataplaneNetworksWire } from './DataplaneNetworks.schema';

export async function getDataplaneNetworks(config?: AxiosRequestConfig): Promise<DataplaneNetworksWire> {
  return ApiClientInstance.get<DataplaneNetworksWire>(DATAPLANE_ENDPOINT.networks(), config);
}
