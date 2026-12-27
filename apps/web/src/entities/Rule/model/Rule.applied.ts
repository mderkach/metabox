import type { RuleRow } from './Rule.model';

/**
 * Maps each draft rule to its exact matching index in `applied` (`null` if new or edited).
 * Identical duplicate nodes are paired in positional order.
 */
export function toAppliedIndices(draft: readonly unknown[], applied: readonly unknown[]): (number | null)[] {
  const free = new Map<string, number[]>();

  for (const [index, node] of applied.entries()) {
    const key = JSON.stringify(node);
    free.set(key, [...(free.get(key) ?? []), index]);
  }

  return draft.map((node) => free.get(JSON.stringify(node))?.shift() ?? null);
}

/** A name comes from a comment above the rule and does not affect the node comparison. */
export function toEditedRuleIds(
  rules: readonly RuleRow[],
  appliedIndices: readonly (number | null)[],
  appliedNames: readonly (string | null)[]
): ReadonlySet<string> {
  return new Set(
    rules.flatMap((rule, position) => {
      const index = appliedIndices[position];
      return index === null || (appliedNames.at(index) ?? null) !== rule.name ? [rule.id] : [];
    })
  );
}
