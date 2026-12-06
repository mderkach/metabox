import { isConfigFieldDeprecated } from '@entities/Config';
import { isRecord } from '@shared/lib/isRecord';
import { FIELD_KIND, type FieldPlan } from '@shared/lib/schemaShape';

import { toFieldName } from './ConfigNodeForm.model';

export function deprecatedFieldNames(
  fields: readonly FieldPlan[],
  registry: string,
  type: string | undefined,
  prefix: string
): Set<string> {
  const names = new Set<string>();

  function visit(plan: readonly FieldPlan[]) {
    for (const field of plan) {
      const name = toFieldName(field.path);

      if (isConfigFieldDeprecated(registry, type, prefix + name)) names.add(name);
      if (field.children !== undefined) visit(field.children);
    }
  }

  visit(fields);

  return names;
}

/** Presence follows own keys in the document, including empty strings, arrays and objects. */
export function hasField(node: unknown, path: readonly string[]): boolean {
  let value = node;

  for (const key of path) {
    if (!isRecord(value) || !Object.hasOwn(value, key)) return false;

    value = value[key];
  }

  return true;
}

export function configuredLegacyFields(names: ReadonlySet<string>, node: unknown): Set<string> {
  return new Set([...names].filter((name) => hasField(node, name.split('.'))));
}

export function visibleNodeFields(
  plan: readonly FieldPlan[],
  deprecated: ReadonlySet<string>,
  configured: ReadonlySet<string>
): FieldPlan[] {
  return plan.flatMap((field) => {
    const name = toFieldName(field.path);

    if (deprecated.has(name) && !configured.has(name)) return [];
    if (field.children === undefined) return [field];

    const children = visibleNodeFields(field.children, deprecated, configured);

    if (children.length === 0 && field.kind === FIELD_KIND.Group && !configured.has(name)) return [];

    return [{ ...field, children }];
  });
}

export function configuredLegacyChildren(name: string, configured: ReadonlySet<string>): Set<string> {
  const prefix = name + '.';
  const children = new Set<string>();

  for (const key of configured) {
    if (!key.startsWith(prefix)) continue;

    const [child] = key.slice(prefix.length).split('.', 1);

    children.add(child);
  }

  return children;
}
