import type { ParseKeys, TFunction } from 'i18next';

import type { SHARED_NS } from '@shared/i18n';

import { toClashModeTarget, type ClashModeTarget } from '../model';

/** Fallback mode names when no applied config text is available. */
const CLASH_MODE_LABEL: Readonly<Record<string, ParseKeys<typeof SHARED_NS> | undefined>> = {
  rule: 'clashMode.rule',
  global: 'clashMode.global',
  direct: 'clashMode.direct',
};

function formatTargetLabel(t: TFunction<typeof SHARED_NS>, mode: string, target: ClashModeTarget): string {
  switch (target.kind) {
    case 'rules':
      return t('clashMode.rule');
    case 'allDirect':
      return t('clashMode.allDirect');
    case 'allBlock':
      return t('clashMode.allBlock');
    case 'allProxy':
      return t('clashMode.allProxy', { outbound: target.outbound });
    case 'allVia':
      return t('clashMode.allVia', { outbound: target.outbound });
    case 'conditionalDirect':
      return mode.toLowerCase() === 'direct' ? t('clashMode.direct') : t('clashMode.conditionalDirect', { mode });
    case 'conditionalBlock':
      return t('clashMode.conditionalBlock', { mode });
    case 'conditionalProxy':
      return t('clashMode.conditionalProxy', { mode, outbound: target.outbound });
    case 'conditionalVia':
      return t('clashMode.conditionalVia', { mode, outbound: target.outbound });
    case 'named':
      return mode;
  }
}

/** Label of one routing mode derived from where its config rules lead. */
export function toClashModeLabel(t: TFunction<typeof SHARED_NS>, mode: string, configText?: string): string {
  if (configText !== undefined) {
    return formatTargetLabel(t, mode, toClashModeTarget(configText, mode));
  }

  const key = CLASH_MODE_LABEL[mode.toLowerCase()];

  return key === undefined ? mode : t(key);
}

/** Labels for every mode in the runtime list, disambiguated when two modes resolve to the same destination. */
export function toClashModeLabels(
  t: TFunction<typeof SHARED_NS>,
  modeList: readonly string[],
  configText?: string
): ReadonlyMap<string, string> {
  const raw = modeList.map((mode) => ({ mode, label: toClashModeLabel(t, mode, configText) }));
  const counts = new Map<string, number>();

  for (const { label } of raw) {
    counts.set(label, (counts.get(label) ?? 0) + 1);
  }

  const resolved = new Map<string, string>();
  for (const { mode, label } of raw) {
    const duplicate = (counts.get(label) ?? 0) > 1 && label.toLowerCase() !== mode.toLowerCase();
    resolved.set(mode, duplicate ? t('clashMode.disambiguated', { mode, label }) : label);
  }

  return resolved;
}
