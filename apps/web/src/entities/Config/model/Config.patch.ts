import type { JSONPath } from 'jsonc-parser';

import { isRecord } from '@shared/lib/isRecord';

/** Edit of one document leaf; `value: undefined` deletes the key. */
export interface NodeEdit {
  path: JSONPath;
  value: unknown;
}

/**
 * The value as it will go into the document: `null`, an empty string, an empty
 * list and an empty object mean "no key", and an object drops its empty keys.
 * The form keeps a cleared field empty (React Hook Form reads `undefined` as
 * "take the default value"), while the draft does not add fields. `undefined`
 * means there is no key in the document itself either.
 */
export function compactNode(value: unknown): unknown {
  if (value === null || value === '' || (Array.isArray(value) && value.length === 0)) {
    return undefined;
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
 * Edits that turn node `before` into `after`: only the changed leaves.
 *
 * Objects are compared by keys, everything else is a whole leaf: a scalar, an
 * array, a value in place of an object. This way editing one form field gives
 * one diff line, while comments and key order inside the node stay as they
 * were, whereas writing the whole node would rewrite all of it.
 *
 * `base` is the node path in the document, leaf keys are appended to it. Empty
 * values are the same as in `compactNode`: a cleared field deletes the key.
 * JSON edits preserve explicit empty values and remove only keys absent from the edit.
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
