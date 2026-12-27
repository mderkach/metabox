/** Shared time-unit conversion factors; module-specific thresholds and intervals live in their own modules. */
export const MS_IN_SECOND = 1000;
export const SECONDS_IN_MINUTE = 60;
export const MINUTES_IN_HOUR = 60;
export const HOURS_IN_DAY = 24;
export const DAYS_IN_WEEK = 7;

export const SECONDS_IN_HOUR = SECONDS_IN_MINUTE * MINUTES_IN_HOUR;

export const MS_IN_MINUTE = MS_IN_SECOND * SECONDS_IN_MINUTE;
export const MS_IN_HOUR = MS_IN_MINUTE * MINUTES_IN_HOUR;
export const MS_IN_DAY = MS_IN_HOUR * HOURS_IN_DAY;
export const MS_IN_WEEK = MS_IN_DAY * DAYS_IN_WEEK;

/** Go returns `time.Duration` in nanoseconds; the panel uses seconds. */
export const NS_IN_SECOND = 1_000_000_000;
export const US_IN_SECOND = 1_000_000;
