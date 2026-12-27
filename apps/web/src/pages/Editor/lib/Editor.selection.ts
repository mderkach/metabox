import { useCallback, useState } from 'react';

import { toRuleRowsFromNodes, type NewRulePlace, type RuleRow } from '@entities/Rule';

/** Converts a 1-based URL rule number into the 0-based `route.rules` row ID. */
export function toSelectedRuleId(rule: number | undefined): string | null {
  return rule === undefined ? null : toRuleId(rule);
}

/** List row by rule number counted from one: its `id` is the node index counted from zero. */
function toRuleId(index: number): string {
  return String(index - 1);
}

interface RuleSelectionState {
  /** Selected row; `null` means the panel is closed. */
  id: string | null;
  /**
   * Monotonic panel key incremented on select/add (never reset on close so narrow sheets remount)
   * and preserved across reorders so open tabs, input state and focus survive position changes.
   */
  key: number;
  /** A new rule being filled in: it is not in the document until its first condition. */
  pending: NewRulePlace | null;
  /**
   * The rule just created: the panel shows it until the parsed list catches up, a frame later.
   * Cleared once the list has it, so a rule gone from the document later closes the panel.
   */
  created: RuleRow | null;
  /** True while creating a rule in the side panel/sheet so typing keeps focus across `onCreated`. */
  inPanel: boolean;
}

export interface RuleSelection extends RuleSelectionState {
  /** Selection by a list row; selecting the same row again closes the panel. */
  select: (id: string) => void;
  close: () => void;
  /** A new rule opens in the panel without being written. */
  startAdding: (place: NewRulePlace) => void;
  /** The new rule was written at `index`: the same panel goes on with it, without a remount. */
  onCreated: (index: number, node: unknown) => void;
  /** The panel follows the moved rule to its new number. */
  onMoved: (index: number) => void;
  onDeleted: () => void;
}

/**
 * Tracks the selected rule and panel key synchronously on reorder/delete (no `startTransition`,
 * otherwise a frame can show the wrong rule at the old index). Reactivates on repeated Apply links via `applyRuleRequest`.
 */
export function useRuleSelection(
  requestedId: string | null,
  rules: readonly RuleRow[],
  guardedLink?: string,
  applyRuleRequest?: number
): RuleSelection {
  const [selection, setSelection] = useState<RuleSelectionState>({
    id: requestedId,
    key: 0,
    pending: null,
    created: null,
    inPanel: false,
  });
  const [requested, setRequested] = useState({ id: requestedId, guardedLink, applyRuleRequest });

  const { created } = selection;

  if (created !== null && rules.some((row) => row.id === created.id)) {
    setSelection({ ...selection, created: null });
  }

  const openedGuardedLink = guardedLink !== undefined && requested.guardedLink !== guardedLink;
  const changedAddress = requested.id !== requestedId || requested.guardedLink !== guardedLink;
  const changedApplyRequest = requested.applyRuleRequest !== applyRuleRequest;
  if (changedAddress || changedApplyRequest) {
    setRequested({ id: requestedId, guardedLink, applyRuleRequest });

    const openedApplyLink = applyRuleRequest !== undefined && changedApplyRequest;
    if (openedGuardedLink || (requestedId !== null && (changedAddress || openedApplyLink))) {
      setSelection({ id: requestedId, key: selection.key + 1, pending: null, created: null, inPanel: false });
    }
  }

  const select = useCallback((id: string) => {
    setSelection((current) =>
      current.id === id
        ? { ...current, id: null, pending: null, created: null, inPanel: false }
        : { id, key: current.key + 1, pending: null, created: null, inPanel: false }
    );
  }, []);

  const close = useCallback(() => {
    setSelection((current) => ({ ...current, id: null, pending: null, created: null, inPanel: false }));
  }, []);

  const startAdding = useCallback((place: NewRulePlace) => {
    setSelection((current) => ({ id: null, key: current.key + 1, pending: place, created: null, inPanel: true }));
  }, []);

  const onCreated = useCallback((index: number, node: unknown) => {
    const row = toRuleRowsFromNodes([node]).at(0);
    const created = row === undefined ? null : { ...row, id: toRuleId(index), index };

    setSelection((current) => ({ ...current, id: toRuleId(index), pending: null, created }));
  }, []);

  const onMoved = useCallback((index: number) => {
    setSelection((current) => ({ ...current, id: toRuleId(index) }));
  }, []);

  const onDeleted = useCallback(() => {
    setSelection((current) => ({ ...current, id: null, pending: null, created: null, inPanel: false }));
  }, []);

  return { ...selection, select, close, startAdding, onCreated, onMoved, onDeleted };
}
