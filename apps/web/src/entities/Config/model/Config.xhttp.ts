import { isRecord } from '@shared/lib/isRecord';

// The decoder rejects omitted padding before the transport can use its runtime default.
export const DEFAULT_XHTTP_PADDING = '100-1000';

export function isValidXhttpPadding(value: unknown): value is string | number | { from: number; to: number } {
  if (typeof value === 'number') return Number.isSafeInteger(value) && value > 0;

  if (typeof value === 'string' && /^\+?\d+(?:-\+?\d+)?$/.test(value)) {
    const [start, end = start] = value.split('-');
    const from = Number(start);
    const to = Number(end);

    return isValidXhttpPadding(from) && isValidXhttpPadding(to) && from <= to;
  }

  return (
    isRecord(value) &&
    Object.keys(value).every((key) => key === 'from' || key === 'to') &&
    typeof value.from === 'number' &&
    typeof value.to === 'number' &&
    isValidXhttpPadding(value.from) &&
    isValidXhttpPadding(value.to) &&
    value.from <= value.to
  );
}
