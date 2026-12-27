/**
 * Splits a search query into lower-case AND terms.
 * Pre-parsed outside filter callbacks to avoid repeating tokenization on every table row.
 */
export function toQueryWords(query: string): string[] {
  return query.toLowerCase().split(/\s+/u).filter(Boolean);
}

export function matchesWords(haystack: string, words: string[]): boolean {
  return words.every((word) => haystack.includes(word));
}
