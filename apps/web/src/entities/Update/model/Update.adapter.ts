import { toApplyTransaction } from '@entities/Daemon/@x/update';

import {
  InsufficientSpaceDetailsSchema,
  PANEL_UPDATE_PHASE,
  SPACE_RESOURCE,
  UPDATE_CHANNEL,
  UPDATE_ERROR_CODE,
  UPDATE_ROUTE_MODE,
  UPDATE_SOURCE,
  type PanelUpdateWire,
  type UpdatesWire,
} from '../api/Update.schema';
import type {
  PanelUpdateOutcome,
  PanelUpdatePhase,
  UpdateChannel,
  UpdateErrorCode,
  UpdateRouteMode,
  UpdateSource,
  UpdatesState,
} from './Update.model';

function toRouteMode(value: string): UpdateRouteMode {
  return UPDATE_ROUTE_MODE.find((mode) => mode === value) ?? 'direct';
}

function toChannel(value: string): UpdateChannel {
  return UPDATE_CHANNEL.find((channel) => channel === value) ?? 'stable';
}

function toSource(value: string): UpdateSource {
  return UPDATE_SOURCE.find((source) => source === value) ?? 'feed';
}

function toPanelPhase(value: string): PanelUpdatePhase {
  return PANEL_UPDATE_PHASE.find((phase) => phase === value) ?? 'rollback_failed';
}

function toErrorCode(value: string | undefined): UpdateErrorCode | undefined {
  return UPDATE_ERROR_CODE.find((code) => code === value);
}

export type SpaceResource = (typeof SPACE_RESOURCE)[number];

export interface InsufficientSpaceDetail {
  resource: SpaceResource;
  neededBytes: number;
  availableBytes: number;
}

export function parseInsufficientSpaceDetail(details: unknown): InsufficientSpaceDetail | null {
  const parsed = InsufficientSpaceDetailsSchema.safeParse(details);
  if (!parsed.success) return null;
  const resource = SPACE_RESOURCE.find((item) => item === parsed.data.resource);
  if (resource === undefined) return null;

  return {
    resource,
    neededBytes: parsed.data.needed_bytes,
    availableBytes: parsed.data.available_bytes,
  };
}

export function toPanelUpdateOutcome(wire: PanelUpdateWire): PanelUpdateOutcome {
  return {
    phase: toPanelPhase(wire.phase),
    targetVersion: wire.target_version,
    previousVersion: wire.previous_version,
    startedAt: wire.started_at,
    finishedAt: wire.finished_at,
    reason: wire.reason,
  };
}

export function toUpdatesState(wire: UpdatesWire): UpdatesState {
  return {
    enabled: wire.enabled,
    route: {
      mode: toRouteMode(wire.route.mode),
      outbound: wire.route.outbound,
    },
    channel: toChannel(wire.channel),
    feedConfigured: wire.feed_configured,
    packageManagerAvailable: wire.package_manager_available,
    installedMetabox: wire.installed_metabox,
    installedCore: wire.installed_core,
    pinnedCore: wire.pinned_core,
    checkedAt: wire.checked_at,
    metabox:
      wire.metabox === undefined
        ? undefined
        : {
            latest: wire.metabox.latest,
            source: toSource(wire.metabox.source),
            notes: wire.metabox.notes,
          },
    core:
      wire.core === undefined
        ? undefined
        : {
            latest: wire.core.latest,
            sha256: wire.core.sha256,
          },
    selfUpdate: wire.self_update === undefined ? undefined : toPanelUpdateOutcome(wire.self_update),
    coreTransaction: wire.core_transaction === undefined ? undefined : toApplyTransaction(wire.core_transaction),
    coreTransactionHref: wire.core_transaction_href,
    lastErrorAt: wire.last_error_at,
    lastErrorCode: toErrorCode(wire.last_error_code),
    lastError: wire.last_error,
  };
}
