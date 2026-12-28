export interface NoteListItem {
  id: string;
  text: string;
}

export type NoteBlock =
  | { id: string; kind: 'heading'; text: string }
  | { id: string; kind: 'list'; items: NoteListItem[] }
  | { id: string; kind: 'paragraph'; text: string };

const REDUNDANT_HEADINGS = new Set(['release notes', 'что нового']);

function nextKey(seen: Map<string, number>, signature: string): string {
  const count = (seen.get(signature) ?? 0) + 1;
  seen.set(signature, count);
  return `${signature}#${String(count)}`;
}

export function parseReleaseNotes(markdown: string): NoteBlock[] {
  const blocks: NoteBlock[] = [];
  const blockCounts = new Map<string, number>();
  const lines = markdown.replace(/\r\n/g, '\n').split('\n');
  let listItems: string[] = [];

  const flushList = () => {
    if (listItems.length > 0) {
      const itemCounts = new Map<string, number>();
      const items = listItems.map((text) => ({ id: nextKey(itemCounts, text), text }));
      blocks.push({ id: nextKey(blockCounts, `list:${listItems.join('\n')}`), kind: 'list', items });
      listItems = [];
    }
  };

  for (const rawLine of lines) {
    const line = rawLine.trim();
    if (line === '') {
      flushList();
      continue;
    }

    const headingMatch = /^#{1,6}\s+(.+)$/.exec(line);
    if (headingMatch !== null) {
      flushList();
      blocks.push({ id: nextKey(blockCounts, `heading:${headingMatch[1]}`), kind: 'heading', text: headingMatch[1] });
      continue;
    }

    const listMatch = /^[-*]\s+(.+)$/.exec(line);
    if (listMatch !== null) {
      listItems.push(listMatch[1]);
      continue;
    }

    flushList();
    blocks.push({ id: nextKey(blockCounts, `paragraph:${line}`), kind: 'paragraph', text: line });
  }

  flushList();

  if (blocks[0]?.kind === 'heading' && REDUNDANT_HEADINGS.has(blocks[0].text.trim().toLowerCase())) {
    blocks.shift();
  }

  return blocks;
}
