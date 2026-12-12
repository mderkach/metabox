import i18next, { type ParseKeys } from 'i18next';

import { SHARED_NS } from '../i18n';
import { HOURS_IN_DAY, MINUTES_IN_HOUR, SECONDS_IN_MINUTE } from './time';

const BYTE_UNITS = [
  'unit.byte',
  'unit.kilobyte',
  'unit.megabyte',
  'unit.gigabyte',
  'unit.terabyte',
] as const satisfies readonly ParseKeys<typeof SHARED_NS>[];
const BYTE_STEP = 1024;

/** Bytes for a human: the runtime returns them as a number, and the columns are narrow. */
export function formatBytes(bytes: number): string {
  let value = bytes;
  let unit = 0;

  while (value >= BYTE_STEP && unit < BYTE_UNITS.length - 1) {
    value /= BYTE_STEP;
    unit += 1;
  }

  let amount = unit === 0 ? String(Math.round(value)) : value.toFixed(1);

  if (Number(amount) >= BYTE_STEP && unit < BYTE_UNITS.length - 1) {
    amount = (value / BYTE_STEP).toFixed(1);
    unit += 1;
  }

  return `${amount}\u00a0${i18next.t(BYTE_UNITS[unit], { ns: SHARED_NS })}`;
}

/** Speed per second: the same scale, a different label. */
export function formatRate(bytesPerSecond: number): string {
  return i18next.t('unit.rate', { ns: SHARED_NS, value: formatBytes(bytesPerSecond) });
}

/**
 * How long ago, short: the column is narrow, and second precision is needed only in
 * the first minute. Age is counted from the passed moment, not from `Date.now()`
 * inside — otherwise the value would change between renders of one snapshot.
 */
export function formatAge(seconds: number): string {
  if (seconds < SECONDS_IN_MINUTE) {
    return i18next.t('unit.second', { ns: SHARED_NS, value: Math.max(0, Math.floor(seconds)) });
  }

  const minutes = Math.floor(seconds / SECONDS_IN_MINUTE);

  if (minutes < MINUTES_IN_HOUR) {
    return i18next.t('unit.minute', { ns: SHARED_NS, value: minutes });
  }

  const hours = Math.floor(minutes / MINUTES_IN_HOUR);

  return hours < HOURS_IN_DAY
    ? i18next.t('unit.hour', { ns: SHARED_NS, value: hours })
    : i18next.t('unit.day', { ns: SHARED_NS, value: Math.floor(hours / HOURS_IN_DAY) });
}

const DURATION_PART = /(\d+)(d|h|m|s)/g;

function toDurationUnitKey(unit: string): ParseKeys<typeof SHARED_NS> | null {
  switch (unit) {
    case 'd':
      return 'unit.day';
    case 'h':
      return 'unit.hour';
    case 'm':
      return 'unit.minute';
    case 's':
      return 'unit.second';
    default:
      return null;
  }
}

/**
 * Localizes Go-style duration strings (`30s`, `1m`, `5m`, `1h`, `1m30s`) using shared units.
 * Returns the original string unchanged when it does not match a known duration pattern.
 */
export function formatDuration(raw: string): string {
  const trimmed = raw.trim();
  if (trimmed === '') {
    return raw;
  }

  const parts: string[] = [];
  let consumed = 0;

  for (const match of trimmed.matchAll(DURATION_PART)) {
    const key = toDurationUnitKey(match[2]);
    if (match.index !== consumed || key === null) {
      return raw;
    }

    parts.push(i18next.t(key, { ns: SHARED_NS, value: Number(match[1]) }));
    consumed += match[0].length;
  }

  return consumed === trimmed.length && parts.length > 0 ? parts.join(' ') : raw;
}

const DATE_PARTS = { day: '2-digit', month: '2-digit', year: 'numeric' } as const satisfies Intl.DateTimeFormatOptions;
const TIME_PARTS = { hour: '2-digit', minute: '2-digit' } as const satisfies Intl.DateTimeFormatOptions;

/**
 * A date in one format for the whole panel. The order of parts is set by the interface language, not
 * by the browser: otherwise an English panel on a Russian system would print dates
 * the Russian way.
 */
export function formatDate(at: Date): string {
  return at.toLocaleDateString(i18next.language, DATE_PARTS);
}

/** Date with time down to the minute, in the same date format as `formatDate`. */
export function formatDateTime(at: Date): string {
  return at.toLocaleString(i18next.language, { ...DATE_PARTS, ...TIME_PARTS });
}

const listFormatters = new Map<string, Intl.ListFormat>();

/** Conjunction list formatted for the given locale, reusing the formatter per language tag. */
export function formatList(items: Iterable<string>, locale?: string): string {
  const key = locale ?? '';
  let formatter = listFormatters.get(key);
  if (formatter === undefined) {
    formatter = new Intl.ListFormat(locale, { style: 'long', type: 'conjunction' });
    listFormatters.set(key, formatter);
  }
  return formatter.format(items);
}
