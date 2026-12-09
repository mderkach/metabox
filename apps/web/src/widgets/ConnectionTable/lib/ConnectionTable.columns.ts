export const CONNECTION_FIELD = {
  Source: 'source',
  Host: 'host',
  Network: 'network',
  Rule: 'rule',
  Action: 'action',
  Chain: 'chain',
  Rate: 'rate',
  Volume: 'volume',
  Age: 'age',
} as const;

export type ConnectionField = (typeof CONNECTION_FIELD)[keyof typeof CONNECTION_FIELD];

/**
 * Columns hidden on first open.
 *
 * The network is almost always `tcp` and rarely decides the question; speed is overridden
 * by volume until one looks for who is occupying the channel right now. Both are turned on in one
 * click, and the row width without them fits a laptop screen without
 * horizontal scrolling.
 */
export const CONNECTION_COLUMNS_HIDDEN: Readonly<Partial<Record<ConnectionField, boolean>>> = {
  [CONNECTION_FIELD.Network]: false,
  [CONNECTION_FIELD.Rate]: false,
};
