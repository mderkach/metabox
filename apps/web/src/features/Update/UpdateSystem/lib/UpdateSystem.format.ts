import { MS_IN_SECOND } from '@shared/lib/time';

const SIZE_TOKEN = /(\d[\d\s,.]*\s*(?:bytes|[KMGT]iB|[KMGT]B|КБ|МБ|ГБ|ТБ|Б|B))/gi;

export function normalizeVersion(version: string): string {
  return version.trim().replace(/^v/i, '');
}

export function splitSizeTokens(text: string): { start: number; text: string; mono: boolean }[] {
  const parts: { start: number; text: string; mono: boolean }[] = [];
  let cursor = 0;

  for (const match of text.matchAll(SIZE_TOKEN)) {
    const start = match.index;
    if (start > cursor) {
      parts.push({ start: cursor, text: text.slice(cursor, start), mono: false });
    }
    parts.push({ start, text: match[0], mono: true });
    cursor = start + match[0].length;
  }

  if (cursor < text.length) {
    parts.push({ start: cursor, text: text.slice(cursor), mono: false });
  }

  return parts;
}

export function formatCheckedTimestamp(unixSeconds: number, language: string): { iso: string; label: string } {
  const date = new Date(unixSeconds * MS_IN_SECOND);
  const iso = date.toISOString();
  const label = new Intl.DateTimeFormat(language, {
    dateStyle: 'short',
    timeStyle: 'short',
  }).format(date);

  return { iso, label };
}
