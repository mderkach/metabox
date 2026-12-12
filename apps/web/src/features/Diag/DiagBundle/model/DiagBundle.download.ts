import type { DiagnosticBundleWire } from '@entities/Diag';

const JSON_INDENT = 2;
const ISO_STAMP_LENGTH = 19;

/** Deterministically formats a validated diagnostic bundle for both exact preview and local download. */
export function formatDiagnosticBundle(bundle: DiagnosticBundleWire): string {
  return JSON.stringify(bundle, null, JSON_INDENT);
}

/** Builds a filesystem-safe local export name matching metabox-diagnostics-YYYY-MM-DDTHH-mm-ss.json. */
export function diagnosticBundleFilename(generatedAt?: string): string {
  const parsed = generatedAt !== undefined && generatedAt !== '' ? new Date(generatedAt) : new Date();
  const safeDate = Number.isNaN(parsed.getTime()) ? new Date() : parsed;
  const stamp = safeDate.toISOString().slice(0, ISO_STAMP_LENGTH).replaceAll(':', '-');

  return `metabox-diagnostics-${stamp}.json`;
}

/** Downloads the exact previewed JSON string locally via a temporary object URL. */
export function downloadDiagnosticBundle(serialized: string, filename: string): void {
  const blob = new Blob([serialized], { type: 'application/json;charset=utf-8' });
  const url = URL.createObjectURL(blob);
  const anchor = document.createElement('a');
  anchor.href = url;
  anchor.download = filename;
  anchor.click();
  URL.revokeObjectURL(url);
}
