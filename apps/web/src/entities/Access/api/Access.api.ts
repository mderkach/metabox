import type { AxiosRequestConfig } from 'axios';

import { ApiClientInstance } from '@shared/api';

import { ACCESS_ENDPOINT } from './Access.endpoints';
import type { PanelAccessWire } from './Access.schema';

export async function getPanelAccess(config?: AxiosRequestConfig): Promise<PanelAccessWire> {
  return ApiClientInstance.get<PanelAccessWire>(ACCESS_ENDPOINT.state(), config);
}
