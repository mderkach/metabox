import type { ApplyTransaction } from '@entities/Daemon/@x/update';

import type {
  PANEL_UPDATE_PHASE,
  UPDATE_CHANNEL,
  UPDATE_ERROR_CODE,
  UPDATE_ROUTE_MODE,
  UPDATE_SOURCE,
} from '../api/Update.schema';

export type UpdateRouteMode = (typeof UPDATE_ROUTE_MODE)[number];
export type UpdateChannel = (typeof UPDATE_CHANNEL)[number];
export type UpdateSource = (typeof UPDATE_SOURCE)[number];
export type PanelUpdatePhase = (typeof PANEL_UPDATE_PHASE)[number];
export type UpdateErrorCode = (typeof UPDATE_ERROR_CODE)[number];

export interface UpdateRoute {
  mode: UpdateRouteMode;
  outbound?: string;
}

export interface MetaboxRelease {
  latest: string;
  source: UpdateSource;
  notes?: string;
}

export interface CoreRelease {
  latest: string;
  sha256?: Readonly<Record<string, string>>;
}

export interface PanelUpdateOutcome {
  phase: PanelUpdatePhase;
  targetVersion: string;
  previousVersion?: string;
  startedAt: number;
  finishedAt?: number;
  reason?: string;
}

export interface UpdatesState {
  enabled: boolean;
  route: UpdateRoute;
  channel: UpdateChannel;
  feedConfigured: boolean;
  packageManagerAvailable: boolean;
  installedMetabox: string;
  installedCore?: string;
  pinnedCore?: string;
  checkedAt?: number;
  metabox?: MetaboxRelease;
  core?: CoreRelease;
  selfUpdate?: PanelUpdateOutcome;
  coreTransaction?: ApplyTransaction;
  coreTransactionHref?: string;
  lastErrorAt?: number;
  lastErrorCode?: UpdateErrorCode;
  lastError?: string;
}

const NUMERIC_SEGMENT = /^\d+$/;

function parseVersionParts(raw: string): { core: number[]; pre: string[] } {
  const trimmed = (raw.trim().replace(/^v/i, '').split('+')[0] ?? '').replaceAll('-extended-', '.');
  const dash = trimmed.indexOf('-');
  const mainPart = dash === -1 ? trimmed : trimmed.slice(0, dash);
  const prePart = dash === -1 ? '' : trimmed.slice(dash + 1);

  const core = mainPart.split('.').map((part) => (NUMERIC_SEGMENT.test(part) ? Number(part) : 0));
  const pre = prePart === '' ? [] : prePart.split(/[.-]/).filter((part) => part.length > 0);

  return { core, pre };
}

/**
 * Compares two SemVer or sing-box fork version strings. Returns negative when
 * `left < right`, zero when equal, and positive when `left > right`.
 */
export function compareVersions(left: string, right: string): number {
  const a = left.trim();
  const b = right.trim();
  if (a === b) return 0;

  const parsedA = parseVersionParts(a);
  const parsedB = parseVersionParts(b);
  const maxCore = Math.max(parsedA.core.length, parsedB.core.length);

  for (let i = 0; i < maxCore; i += 1) {
    const diff = (parsedA.core[i] ?? 0) - (parsedB.core[i] ?? 0);
    if (diff !== 0) return diff;
  }

  if (parsedA.pre.length === 0 && parsedB.pre.length === 0) return 0;
  if (parsedA.pre.length === 0) return 1;
  if (parsedB.pre.length === 0) return -1;

  const minPre = Math.min(parsedA.pre.length, parsedB.pre.length);
  for (let i = 0; i < minPre; i += 1) {
    const segA = parsedA.pre[i];
    const segB = parsedB.pre[i];
    if (segA === segB) continue;

    const numA = NUMERIC_SEGMENT.test(segA);
    const numB = NUMERIC_SEGMENT.test(segB);
    if (numA && numB) {
      const diff = Number(segA) - Number(segB);
      if (diff !== 0) return diff;
      continue;
    }
    if (numA) return -1;
    if (numB) return 1;

    return segA < segB ? -1 : 1;
  }

  return parsedA.pre.length - parsedB.pre.length;
}

export function hasPanelUpdate(state: UpdatesState): boolean {
  if (state.metabox === undefined || state.metabox.latest === '' || state.installedMetabox === '') {
    return false;
  }

  return compareVersions(state.metabox.latest, state.installedMetabox) > 0;
}

export function hasCoreUpdate(state: UpdatesState): boolean {
  if (state.core === undefined || state.core.latest === '') {
    return false;
  }
  if (state.installedCore === undefined || state.installedCore === '') {
    return true;
  }

  return compareVersions(state.core.latest, state.installedCore) > 0;
}

/**
 * When the target metabox release pins a newer core than what is installed,
 * `metaboxd.apk` depends on that core (`depends:sing-box-extended>=<fork>`), so
 * the core must be updated and confirmed before `metaboxd` is upgraded.
 */
export function needsCoreBeforePanel(state: UpdatesState): boolean {
  return hasCoreUpdate(state);
}

export function hasAnyUpdate(state: UpdatesState): boolean {
  return hasPanelUpdate(state) || hasCoreUpdate(state);
}

export function isUpdateStale(state: UpdatesState): boolean {
  return state.lastErrorCode !== undefined && state.checkedAt !== undefined;
}
