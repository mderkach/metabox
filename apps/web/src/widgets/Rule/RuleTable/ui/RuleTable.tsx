import { useVirtualizer } from '@tanstack/react-virtual';
import { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState, type ReactNode } from 'react';
import { useTranslation } from 'react-i18next';

import { useRuleTitle, type RuleRow as RuleRowModel } from '@entities/Rule';
import { SHARED_NS } from '@shared/i18n';
import { moveRowFocus } from '@shared/lib/rowFocus';
import { cn } from '@shared/lib/utils';
import { SURFACE, TOKEN_SUGGESTION_SCROLL } from '@shared/ui';

import { RULE_TABLE_NS } from '../i18n/RuleTable.namespace.generated';
import { RULE_HITS_STATE, type RuleHitsColumn } from '../model';
import { toHitCell } from '../model/RuleTable.cell';
import { RuleRow } from './RuleRow';
import { RuleTableHeader } from './RuleTableHeader';
import { RuleTableHitsNote } from './RuleTableHitsNote';

/** Estimate for the first frame: the virtualizer measures the exact height itself. */
const ROW_ESTIMATE = 52;
const OVERSCAN = 8;

const USER_INPUT_EVENTS = ['wheel', 'touchstart', 'pointerdown', 'keydown'] as const;

/** The header row is also a table row: row numbering starts with it. */
const HEADER_ROWS = 1;

const NO_EDITS: ReadonlySet<string> = new Set();

const NO_OUTBOUND_TYPES: ReadonlyMap<string, string> = new Map();

/**
 * Rule list in file order: toolbar, column header, virtualized rows
 * and a footer with a counter.
 *
 * There is no sorting in the list and never will be: rules are checked top to bottom, and
 * a reordered list would show an order that does not exist in
 * routing.
 *
 * Virtualized — a config can have up to 500 rules — so the table
 * is built with roles, not the `table` tag: rows are positioned absolutely.
 */
export function RuleTable({
  rules,
  total,
  selectedId,
  expanded = null,
  expandedId,
  expandedKey,
  empty,
  search = null,
  actions = null,
  edited = NO_EDITS,
  hits = null,
  outboundTypes = NO_OUTBOUND_TYPES,
  onSelect,
}: {
  rules: RuleRowModel[];
  /** How many rules are in the config before filtering: the footer reports both values. */
  total: number;
  selectedId: string | null;
  /** Inline editor rendered directly below the selected row. */
  expanded?: ReactNode;
  /** DOM id of the inline expansion region for `aria-controls`. */
  expandedId?: string;
  /** Stable key for the active editor session so reordering does not remount the expansion. */
  expandedKey?: number | string;
  empty: ReactNode;
  /** Search: left edge of the toolbar. */
  search?: ReactNode;
  /** List actions: right edge of the toolbar. */
  actions?: ReactNode;
  /** Rows changed in the draft. */
  edited?: ReadonlySet<string>;
  /** Hit count; `null` means the screen does not show it. */
  hits?: RuleHitsColumn | null;
  /** Outbound type by tag; a tag absent here is colored by name. */
  outboundTypes?: ReadonlyMap<string, string>;
  onSelect: (id: string) => void;
}) {
  const { t } = useTranslation(RULE_TABLE_NS);
  const { title } = useRuleTitle();
  const counts = hits?.state === RULE_HITS_STATE.Counted ? hits.counts : null;
  const scrollRef = useRef<HTMLDivElement>(null);
  const [headerHeight, setHeaderHeight] = useState(0);
  const listed = rules.length > 0;

  // The sticky header scrolls together with the rows: without its height the
  // virtualizer puts a row under it at the top and short of the edge at the bottom.
  useEffect(
    function measureHeader() {
      const header = scrollRef.current?.firstElementChild;

      if (!listed || !(header instanceof HTMLElement)) {
        return;
      }

      const observer = new ResizeObserver(() => {
        setHeaderHeight(header.offsetHeight);
      });

      observer.observe(header);

      return function stopMeasuringHeader() {
        observer.disconnect();
      };
    },
    [listed]
  );

  const virtualizer = useVirtualizer({
    count: rules.length,
    getScrollElement: () => scrollRef.current,
    estimateSize: () => ROW_ESTIMATE,
    overscan: OVERSCAN,
    scrollMargin: headerHeight,
    scrollPaddingStart: headerHeight,
  });

  const selectedPosition = useMemo(() => rules.findIndex((rule) => rule.id === selectedId), [rules, selectedId]);

  // Reordering keeps the expanded row's React key intact so the DOM element moves
  // to a new data-index without re-firing ref/ResizeObserver; re-measure visible rows synchronously.
  useLayoutEffect(
    function syncVisibleRowMeasurements() {
      const scroller = scrollRef.current;
      if (scroller === null) {
        return;
      }

      const previousAdjust = virtualizer.shouldAdjustScrollPositionOnItemSizeChange;
      virtualizer.shouldAdjustScrollPositionOnItemSizeChange = () => false;
      try {
        for (const row of scroller.querySelectorAll<HTMLElement>('[data-index]')) {
          virtualizer.measureElement(row);
        }
      } finally {
        virtualizer.shouldAdjustScrollPositionOnItemSizeChange = previousAdjust;
      }
    },
    [expanded, rules, selectedPosition, virtualizer]
  );

  const viewportHeight = virtualizer.scrollRect?.height ?? 0;
  const virtualRows = virtualizer.getVirtualItems();
  const selectedRowStart = virtualRows.find((row) => row.index === selectedPosition)?.start;
  const followSelection = useRef(true);
  const lastViewportHeight = useRef(viewportHeight);

  const revealFocusedEditor = useCallback(
    function revealFocusedEditor() {
      const scroller = scrollRef.current;
      const editor = expandedId === undefined ? null : document.getElementById(expandedId);
      const focused = document.activeElement;
      if (scroller === null || !(focused instanceof HTMLElement) || editor?.contains(focused) !== true) return false;

      if (focused.closest('[data-token-suggestions-open]') !== null) return true;

      const previousOffset = scroller.scrollTop;
      focused.scrollIntoView({ block: 'nearest', inline: 'nearest' });
      if (scroller.scrollTop !== previousOffset) {
        // An absolute target discards the virtualizer's pending adjustment for the old layout.
        virtualizer.scrollToOffset(scroller.scrollTop);
      }

      return true;
    },
    [expandedId, virtualizer]
  );

  // Measuring the expanded row can move its heading after the initial focus scroll.
  useLayoutEffect(
    function keepEditorFocusVisible() {
      if (followSelection.current && selectedRowStart !== undefined) {
        revealFocusedEditor();
      }
    },
    [revealFocusedEditor, selectedRowStart]
  );

  // The first input on the list ends the load: after that the person decides where it is scrolled.
  useEffect(
    function stopFollowingOnInput() {
      const scroller = scrollRef.current;

      if (scroller === null) {
        return;
      }

      function stopFollowing() {
        followSelection.current = false;
      }

      function revealSuggestions(event: Event) {
        if (!(event instanceof CustomEvent) || typeof event.detail !== 'number') return;

        event.preventDefault();
        // An absolute target clears the virtualizer's deferred touch scroll adjustment.
        virtualizer.scrollToOffset(event.detail);
      }

      for (const event of USER_INPUT_EVENTS) {
        scroller.addEventListener(event, stopFollowing, { passive: true });
      }

      scroller.addEventListener(TOKEN_SUGGESTION_SCROLL, revealSuggestions);

      return function resumeFollowing() {
        scroller.removeEventListener(TOKEN_SUGGESTION_SCROLL, revealSuggestions);

        for (const event of USER_INPUT_EVENTS) {
          scroller.removeEventListener(event, stopFollowing);
        }
      };
    },
    [listed, virtualizer]
  );

  const revealSelection = useCallback(
    function revealSelection() {
      // Aligning the whole expanded row to the bottom can scroll its focused heading out of view.
      if (selectedPosition >= 0 && !revealFocusedEditor()) {
        virtualizer.scrollToIndex(selectedPosition, { align: expandedId === undefined ? 'auto' : 'start' });
      }
    },
    [expandedId, revealFocusedEditor, selectedPosition, virtualizer]
  );

  useEffect(
    function revealSelected() {
      followSelection.current = true;
      revealSelection();
    },
    [expandedKey, revealSelection]
  );

  // The window shrinks while the blocks above it load and pushes the selected row out;
  // a later change (a rotated phone) must not pull the list back.
  useEffect(
    function revealSelectedOnShrink() {
      const shrank = viewportHeight < lastViewportHeight.current;

      lastViewportHeight.current = viewportHeight;

      if (shrank && followSelection.current) {
        revealSelection();
      }
    },
    [viewportHeight, revealSelection]
  );

  return (
    <section className={cn('flex min-h-0 grow flex-col overflow-hidden max-lg:min-h-96', SURFACE)}>
      <div className='flex shrink-0 flex-col gap-2 border-b border-border px-3.5 py-2.5'>
        <div className='flex flex-wrap items-center gap-2'>
          {search}
          {actions !== null && <div className='ml-auto flex items-center gap-2'>{actions}</div>}
        </div>
      </div>

      {rules.length === 0 ? (
        <div className='flex grow items-center justify-center px-4 py-10 text-center'>{empty}</div>
      ) : (
        // The arrow keys move between the row buttons: a list handler on the table, as on any list.
        // oxlint-disable-next-line jsx-a11y/no-noninteractive-element-interactions -- see above
        <div
          ref={scrollRef}
          data-virtual-viewport=''
          role='table'
          tabIndex={-1}
          onKeyDown={moveRowFocus}
          aria-label={t('label')}
          aria-rowcount={rules.length + HEADER_ROWS}
          className='min-h-0 grow overflow-y-auto focus:outline-none'
          style={{ scrollPaddingBlockStart: headerHeight }}
        >
          <RuleTableHeader hits={counts !== null} />

          <div role='rowgroup' className='relative' style={{ height: `${String(virtualizer.getTotalSize())}px` }}>
            {virtualRows.map((item) => {
              const rule = rules[item.index];
              const isSelected = rule.id === selectedId;
              const isExpanded = isSelected && expanded !== null;

              return (
                <div
                  key={isExpanded && expandedKey !== undefined ? `expanded-${String(expandedKey)}` : rule.id}
                  ref={virtualizer.measureElement}
                  data-index={item.index}
                  className={cn('absolute inset-x-0 top-0', isExpanded && 'z-10')}
                  style={{ transform: `translateY(${String(item.start - headerHeight)}px)` }}
                >
                  <RuleRow
                    rule={rule}
                    title={title(rule)}
                    rowIndex={item.index + 1 + HEADER_ROWS}
                    selected={isSelected}
                    expandedId={isExpanded ? expandedId : undefined}
                    edited={edited.has(rule.id)}
                    hits={counts === null ? undefined : toHitCell(counts, rule.id)}
                    outboundTypes={outboundTypes}
                    onSelect={onSelect}
                  />
                  {isExpanded && (
                    <div role='row'>
                      <div role='cell'>{expanded}</div>
                    </div>
                  )}
                </div>
              );
            })}
          </div>
        </div>
      )}

      <div className='flex shrink-0 flex-wrap items-center justify-between gap-x-3 gap-y-2 border-t border-border px-3.5 py-2 text-xs text-muted-foreground'>
        <p role='status'>
          {rules.length === total
            ? t('count.rule', { ns: SHARED_NS, count: total })
            : t('list.shown', { ns: SHARED_NS, shown: rules.length, total })}
        </p>
        <RuleTableHitsNote hits={hits} />
      </div>
    </section>
  );
}
