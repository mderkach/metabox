const formatters = new Map<string, Intl.DateTimeFormat>();

function getFormatter(language: string): Intl.DateTimeFormat {
  let formatter = formatters.get(language);
  if (formatter === undefined) {
    formatter = new Intl.DateTimeFormat(language, {
      dateStyle: 'medium',
      timeStyle: 'short',
    });
    formatters.set(language, formatter);
  }

  return formatter;
}

export function formatExpiry(iso: string, language: string): string {
  const parsed = new Date(iso);
  if (Number.isNaN(parsed.getTime())) {
    return iso;
  }

  return getFormatter(language).format(parsed);
}
