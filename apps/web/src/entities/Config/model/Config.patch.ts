import type { JSONPath } from 'jsonc-parser';

import { isRecord } from '@shared/lib/isRecord';

/** Edit of one document leaf; `value: undefined` deletes the key. */
export interface NodeEdit {
  path: JSONPath;
  value: unknown;
}

/**
 * Strips `null`, empty strings, empty arrays and empty objects to `undefined` so cleared
 * RHF fields delete keys from the draft instead of writing empty values.
 */
export function compactNode(value: unknown): unknown {
  if (value === null || value === '' || (Array.isArray(value) && value.length === 0)) {
    return undefined;
  }

  if (Array.isArray(value)) {
    const items: unknown[] = [];

    for (const item of value as readonly unknown[]) {
      const next = isRecord(item) ? compactNode(item) : item;

      if (next !== undefined) {
        items.push(next);
      }
    }

    return items.length === 0 ? undefined : items;
  }

  if (!isRecord(value)) {
    return value;
  }

  const entries = Object.entries(value).flatMap(([key, item]) => {
    const next = compactNode(item);

    return next === undefined ? [] : [[key, next] as const];
  });

  return entries.length === 0 ? undefined : Object.fromEntries(entries);
}

function isEqual(left: unknown, right: unknown): boolean {
  if (Object.is(left, right)) {
    return true;
  }

  if (Array.isArray(left) && Array.isArray(right)) {
    return left.length === right.length && left.every((item, index) => isEqual(item, right[index]));
  }

  if (isRecord(left) && isRecord(right)) {
    const keys = Object.keys(left);

    return (
      keys.length === Object.keys(right).length &&
      keys.every((key) => Object.hasOwn(right, key) && isEqual(left[key], right[key]))
    );
  }

  return false;
}

/**
 * Computes minimal leaf edits from `before` to `after` under `base` so comments and key order
 * stay intact. Cleared values delete keys unless `preserveEmpty` is true (JSON edits).
 */
export function diffNode(base: JSONPath, before: unknown, after: unknown, preserveEmpty = false): NodeEdit[] {
  if (isRecord(before) && isRecord(after)) {
    const keys = new Set([...Object.keys(before), ...Object.keys(after)]);

    return [...keys].flatMap((key) => diffNode([...base, key], before[key], after[key], preserveEmpty));
  }

  // Recurse into equal-length object arrays so editing one element (such as WireGuard peers[0])
  // patches only the changed leaf and preserves sibling elements and JSONC comments.
  if (
    Array.isArray(before) &&
    Array.isArray(after) &&
    before.length === after.length &&
    before.length > 0 &&
    before.every(isRecord) &&
    after.every((item) => isRecord(item) && (preserveEmpty || isRecord(compactNode(item))))
  ) {
    return before.flatMap((item, index) => diffNode([...base, index], item, after[index], preserveEmpty));
  }

  const next = preserveEmpty ? after : compactNode(after);

  if (!preserveEmpty && compactNode(before) === undefined && next === undefined) {
    return [];
  }

  return isEqual(before, next) ? [] : [{ path: base, value: next }];
}

/**
 * Edits that carry the change from `base` to `device` onto `draft`, a value
 * edited on top of `base`: a leaf the draft changed since `base` keeps the
 * draft's value. Objects are merged by keys, so a section the device added
 * next to one the draft added keeps both.
 */
export function rebaseEdits(path: JSONPath, base: unknown, device: unknown, draft: unknown): NodeEdit[] {
  if (isEqual(base, device)) {
    return [];
  }

  if (isRecord(device) && isRecord(draft)) {
    const from = isRecord(base) ? base : {};
    const keys = new Set([...Object.keys(from), ...Object.keys(device)]);

    return [...keys].flatMap((key) => rebaseEdits([...path, key], from[key], device[key], draft[key]));
  }

  return isEqual(draft, base) ? [{ path, value: device }] : [];
}
