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

/** Columns hidden by default (`network`, `rate`) so the initial table fits laptop screens without horizontal scrolling. */
export const CONNECTION_COLUMNS_HIDDEN: Readonly<Partial<Record<ConnectionField, boolean>>> = {
  [CONNECTION_FIELD.Network]: false,
  [CONNECTION_FIELD.Rate]: false,
};
