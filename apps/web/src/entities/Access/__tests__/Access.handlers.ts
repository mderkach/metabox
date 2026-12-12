import { http, HttpResponse } from 'msw';

import { ACCESS_ENDPOINT } from '../api/Access.endpoints';
import type { PanelAccessWire } from '../api/Access.schema';
import { PANEL_ACCESS_FIXTURE } from './Access.fixture';

export function createAccessHandlers(fixture: PanelAccessWire = PANEL_ACCESS_FIXTURE) {
  return [http.get(ACCESS_ENDPOINT.state(), () => HttpResponse.json(fixture))];
}
