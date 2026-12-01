import { z } from 'zod';

const DraftParamSchema = z
  .union([z.boolean(), z.literal('true'), z.literal('1')])
  .transform((value) => (value === true || value === 'true' || value === '1' ? true : undefined))
  .optional()
  .catch(undefined);

/**
 * Diagnostics route search parameters for deep-linking a service rule from Simple Routes.
 * Rule numbering follows the UI convention (one-based); an unrecognized value is dropped.
 */
export const DiagnosticsSearchSchema = z.object({
  rule: z.coerce.number().int().positive().optional().catch(undefined),
  etag: z.string().min(1).optional().catch(undefined),
  service: z.coerce.string().min(1).optional().catch(undefined),
  draft: DraftParamSchema,
});

export type DiagnosticsSearch = z.infer<typeof DiagnosticsSearchSchema>;

export function parseDiagnosticsSearch(search: Record<string, unknown>): DiagnosticsSearch {
  const parsed = DiagnosticsSearchSchema.safeParse(search);
  if (!parsed.success) return {};

  return {
    ...(parsed.data.rule !== undefined ? { rule: parsed.data.rule } : {}),
    ...(parsed.data.etag !== undefined ? { etag: parsed.data.etag } : {}),
    ...(parsed.data.service !== undefined ? { service: parsed.data.service } : {}),
    ...(parsed.data.draft === true ? { draft: true } : {}),
  };
}

export function hasDiagnosticsTarget(search: DiagnosticsSearch): boolean {
  return (
    search.rule !== undefined || search.etag !== undefined || search.service !== undefined || search.draft === true
  );
}
