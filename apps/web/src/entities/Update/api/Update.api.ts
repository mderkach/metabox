import type { AxiosRequestConfig } from 'axios';

import type { ApplyTransactionWire } from '@entities/Daemon/@x/update';
import { ApiClientInstance } from '@shared/api';
import { MS_IN_MINUTE } from '@shared/lib/time';

import { UPDATE_ENDPOINT } from './Update.endpoints';
import type { PanelUpdateRequestWire, PanelUpdateWire, UpdatesSettingsWire, UpdatesWire } from './Update.schema';

const CHECK_TIMEOUT_MINUTES = 2;
const INSTALL_TIMEOUT_MINUTES = 5;
const CHECK_TIMEOUT_MS = CHECK_TIMEOUT_MINUTES * MS_IN_MINUTE;
const INSTALL_TIMEOUT_MS = INSTALL_TIMEOUT_MINUTES * MS_IN_MINUTE;

export async function getUpdates(config?: AxiosRequestConfig): Promise<UpdatesWire> {
  return ApiClientInstance.get<UpdatesWire>(UPDATE_ENDPOINT.updates(), config);
}

export async function putUpdateSettings(settings: UpdatesSettingsWire): Promise<UpdatesWire> {
  return ApiClientInstance.put<UpdatesWire, UpdatesSettingsWire>(UPDATE_ENDPOINT.settings(), settings);
}

export async function postUpdatesCheck(): Promise<UpdatesWire> {
  return ApiClientInstance.post<UpdatesWire>(UPDATE_ENDPOINT.check(), undefined, { timeout: CHECK_TIMEOUT_MS });
}

export async function postCoreUpdate(): Promise<ApplyTransactionWire> {
  return ApiClientInstance.post<ApplyTransactionWire>(UPDATE_ENDPOINT.core(), undefined, {
    timeout: INSTALL_TIMEOUT_MS,
  });
}

export async function getCoreUpdateState(id: string, config?: AxiosRequestConfig): Promise<ApplyTransactionWire> {
  return ApiClientInstance.get<ApplyTransactionWire>(UPDATE_ENDPOINT.coreState(id), config);
}

export async function postCoreUpdateConfirm(id: string): Promise<ApplyTransactionWire> {
  return ApiClientInstance.post<ApplyTransactionWire>(UPDATE_ENDPOINT.coreConfirm(id));
}

export async function postPanelUpdateOnline(options?: { allowWithoutRollback?: boolean }): Promise<PanelUpdateWire> {
  const body: PanelUpdateRequestWire | undefined =
    options?.allowWithoutRollback === true ? { allow_without_rollback: true } : undefined;

  return ApiClientInstance.post<PanelUpdateWire>(UPDATE_ENDPOINT.panel(), body, { timeout: INSTALL_TIMEOUT_MS });
}

export async function postPanelUpdateUpload({
  file,
  previousFile,
  allowWithoutRollback,
}: {
  file: File;
  previousFile?: File;
  allowWithoutRollback?: boolean;
}): Promise<PanelUpdateWire> {
  if (previousFile !== undefined) {
    const form = new FormData();
    form.append('package', file);
    form.append('previous', previousFile);
    if (allowWithoutRollback === true) {
      form.append('allow_without_rollback', 'true');
    }

    return ApiClientInstance.post<PanelUpdateWire>(UPDATE_ENDPOINT.panel(), form, {
      timeout: INSTALL_TIMEOUT_MS,
    });
  }

  return ApiClientInstance.post<PanelUpdateWire>(UPDATE_ENDPOINT.panel(), file, {
    headers: { 'Content-Type': 'application/octet-stream' },
    params: allowWithoutRollback === true ? { allow_without_rollback: 'true' } : undefined,
    timeout: INSTALL_TIMEOUT_MS,
  });
}

export async function deletePanelUpdateNotice(): Promise<void> {
  return ApiClientInstance.delete<void>(UPDATE_ENDPOINT.panel());
}
