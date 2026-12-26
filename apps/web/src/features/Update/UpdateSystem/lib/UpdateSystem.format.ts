import { MS_IN_SECOND } from '@shared/lib/time';

export function formatCheckedTimestamp(unixSeconds: number, language: string): { iso: string; label: string } {
  const date = new Date(unixSeconds * MS_IN_SECOND);
  const iso = date.toISOString();
  const label = new Intl.DateTimeFormat(language, {
    dateStyle: 'short',
    timeStyle: 'short',
  }).format(date);

  return { iso, label };
}
