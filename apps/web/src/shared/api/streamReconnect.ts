import { MS_IN_SECOND } from '../lib/time';

const RECONNECT_MAX_SECONDS = 30;
const RECONNECT_GROWTH = 2;

/**
 * Exponential backoff for dropped or refused streams (`FirstDelay` -> `MaxDelay`).
 * Screen-bound streams stop after `Attempts` consecutive failures and wait for manual reconnect.
 */
export const STREAM_RECONNECT = {
  FirstDelay: MS_IN_SECOND,
  MaxDelay: RECONNECT_MAX_SECONDS * MS_IN_SECOND,
  Attempts: 6,
} as const;

/** Pause before the retry that follows `failures` failures in a row. */
export function reconnectDelay(failures: number): number {
  return Math.min(STREAM_RECONNECT.FirstDelay * RECONNECT_GROWTH ** failures, STREAM_RECONNECT.MaxDelay);
}
