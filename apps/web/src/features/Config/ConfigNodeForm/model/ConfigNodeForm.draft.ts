import type { JSONPath } from 'jsonc-parser';
import { get, set } from 'react-hook-form';

import {
  BOOLEAN_GROUP_FLAG,
  compactNode,
  selectConfigCurrent,
  ConfigDocumentStore,
  diffNode,
  FIELD_KIND,
  findValue,
  type FieldPlan,
  type NodeEdit,
} from '@entities/Config';
import { isRecord } from '@shared/lib/isRecord';

import { hasField } from './ConfigNodeForm.legacy';
import { splitByPresence, toFieldName, UNSET, type ConfigNodeFormModel } from './ConfigNodeForm.model';

/**
 * Diffs and writes only form-owned leaves against the live draft text (bypassing the deferred parse),
 * creating a missing node on first edit. Returns whether an emptied key removal was deferred.
 */
export function writeNodeForm(
  editMany: (edits: readonly NodeEdit[]) => void,
  path: JSONPath,
  plan: readonly FieldPlan[],
  node: ConfigNodeFormModel,
  data: ConfigNodeFormModel,
  withRemovals: boolean,
  deprecated: ReadonlySet<string> = new Set()
): boolean {
  const current = findValue(selectConfigCurrent(ConfigDocumentStore.getState()) ?? '', path) ?? {};

  if (!isRecord(current)) {
    return false;
  }

  const edits = diffNode(
    path,
    pickKeys(current, Object.keys({ ...node, ...data })),
    packBooleanGroups(plan, current, data)
  ).filter((edit) => {
    const relative = edit.path.slice(path.length).map(String);
    const legacyIndex = relative.findIndex((_key, index) => deprecated.has(toFieldName(relative.slice(0, index + 1))));

    if (legacyIndex < 0) return true;

    const legacyPath = relative.slice(0, legacyIndex + 1);

    // A stale form value must not restore an old key removed from the current draft.
    return hasField(current, legacyPath);
  });
  const written = withRemovals ? edits : edits.filter((item) => item.value !== undefined);

  editMany(written);

  return written.length < edits.length;
}

/**
 * Filled and empty fields, the empty ones going under the disclosure. A field
 * filled at opening stays put, so a field cleared or started while typing does
 * not jump between the lists; a field filled from outside comes out.
 */
export function splitFieldsSinceOpen(
  fields: readonly FieldPlan[],
  opened: ConfigNodeFormModel,
  node: ConfigNodeFormModel,
  isTouched: (field: FieldPlan) => boolean
): { filled: FieldPlan[]; empty: FieldPlan[] } {
  const atOpen = splitByPresence(fields, opened);
  const filledNow = new Set(splitByPresence(fields, node).filled);
  const fromOutside = (field: FieldPlan) => filledNow.has(field) && !isTouched(field);

  return {
    filled: fields.filter((field) => atOpen.filled.includes(field) || fromOutside(field)),
    empty: atOpen.empty.filter((field) => !fromOutside(field)),
  };
}

function booleanGroupNames(plan: readonly FieldPlan[]): string[] {
  return plan.flatMap((field) => {
    if (field.kind === FIELD_KIND.BooleanGroup) {
      return [toFieldName(field.path)];
    }

    return booleanGroupNames(field.children ?? []);
  });
}

/**
 * Collapses flag-or-object groups back to a bare boolean when no subfields are set and the
 * document did not already hold an object (preserving an existing object's comments and key order).
 */
export function packBooleanGroups(
  plan: readonly FieldPlan[],
  before: ConfigNodeFormModel,
  data: ConfigNodeFormModel
): ConfigNodeFormModel {
  const packed = structuredClone(data);

  for (const name of booleanGroupNames(plan)) {
    const value = compactNode(get(packed, name));

    if (
      isRecord(value) &&
      !isRecord(get(before, name)) &&
      Object.keys(value).every((key) => key === BOOLEAN_GROUP_FLAG)
    ) {
      set(packed, name, value[BOOLEAN_GROUP_FLAG] ?? UNSET);
    }
  }

  return packed;
}

function pickKeys(source: Record<string, unknown>, keys: readonly string[]): Record<string, unknown> {
  return Object.fromEntries(keys.filter((key) => key in source).map((key) => [key, source[key]]));
}
