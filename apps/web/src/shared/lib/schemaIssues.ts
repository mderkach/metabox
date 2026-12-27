import i18next from 'i18next';
import type { z } from 'zod';

import { SHARED_NS } from '../i18n';

export interface UnknownField {
  /** Node path as an edit addresses it: `route.rules.0`. Empty means the root. */
  path: string;
  fields: string[];
}

function joinPath(prefix: string, path: PropertyKey[]): string {
  return [prefix, ...path.map(String)].filter((part) => part !== '').join('.');
}

/**
 * Returns unrecognized-key remarks when no real schema error exists, or `null` otherwise.
 * Unwraps `invalid_union` so nodes with only extra fork fields are marked unfamiliar instead of broken.
 */
export function toUnknownFields(issues: readonly z.core.$ZodIssue[], prefix = ''): UnknownField[] | null {
  const fields: UnknownField[] = [];

  for (const issue of issues) {
    if (issue.code === 'unrecognized_keys') {
      fields.push({ path: joinPath(prefix, issue.path), fields: issue.keys });

      continue;
    }

    if (issue.code !== 'invalid_union') {
      return null;
    }

    const branch = issue.errors
      .map((errors) => toUnknownFields(errors, joinPath(prefix, issue.path)))
      .find((collected) => collected !== null);

    if (branch === undefined) {
      return null;
    }

    fields.push(...branch);
  }

  return fields;
}

/** Schema remarks as human-readable text: the node path and what is wrong with it. */
export function describeIssues(issues: readonly z.core.$ZodIssue[]): string[] {
  const unknown = toUnknownFields(issues);

  if (unknown !== null) {
    return unknown.map((item) => {
      const fields = item.fields.join(', ');

      return item.path === ''
        ? i18next.t('schema.unknownFields', { ns: SHARED_NS, fields })
        : i18next.t('schema.unknownFieldsAt', { ns: SHARED_NS, path: item.path, fields });
    });
  }

  return issues.map((issue) =>
    i18next.t('schema.issue', { ns: SHARED_NS, path: issue.path.join('.'), message: issue.message })
  );
}
