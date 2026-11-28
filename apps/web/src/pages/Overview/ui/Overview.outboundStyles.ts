export const OUTBOUND_ROW_GRID =
  'grid min-w-0 gap-x-3 gap-y-3 px-4 py-3 lg:grid-cols-[minmax(0,1.4fr)_minmax(0,1.1fr)_9.375rem_5.75rem_6.25rem] lg:gap-x-4';

export const OUTBOUND_LEADING_COLUMNS = {
  Stacked: ['identity', 'rules'],
  Wide: ['rules', 'identity'],
} as const;

export const OUTBOUND_METRIC = 'grid min-w-0 content-start gap-1 text-xs';
export const OUTBOUND_VALUE = 'min-h-5 text-sm leading-5';
export const OUTBOUND_DETAIL = 'min-h-4 leading-4 text-muted-foreground';
