/**
 * Device row layout. One set of widths for the header and the row: if they diverge,
 * the labels end up above the wrong columns. Below lg the row wraps into a card;
 * from lg upward the 7 columns sit in fixed/proportional grid tracks so nothing wraps.
 */
export const DEVICES_COLUMN = {
  Row: 'relative flex w-full flex-wrap items-center gap-x-3 gap-y-1.5 border-b border-border px-4 py-3 last:border-b-0 lg:grid lg:grid-cols-[minmax(0,1.8fr)_6.75rem_8.5rem_7.5rem_5rem_minmax(0,1fr)_6.75rem] lg:items-center lg:gap-x-3',
  Label: 'flex min-w-0 grow basis-52 items-center gap-2 lg:basis-auto',
  Ip: 'w-32 shrink-0 font-mono text-xs tabular-nums wrap-anywhere max-lg:w-auto lg:w-auto',
  Mac: 'w-36 shrink-0 font-mono text-xs text-muted-foreground max-lg:w-auto lg:w-auto',
  Lease: 'flex w-44 shrink-0 flex-wrap items-center gap-x-2 gap-y-1 max-lg:w-auto lg:w-auto',
  Online: 'w-20 shrink-0 text-xs max-lg:w-auto lg:w-auto',
  Route: 'flex w-56 shrink-0 items-center gap-2 max-lg:w-auto lg:w-auto',
  /** Value label on the card: the header is not visible on a narrow screen. */
  CardLabel: 'text-xs text-muted-foreground lg:hidden',
  RowActions: 'flex w-28 shrink-0 justify-end max-lg:w-auto max-lg:grow lg:w-auto lg:justify-self-end',
} as const;
