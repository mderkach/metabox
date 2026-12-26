export type NoteBlock =
  | { kind: 'heading'; text: string }
  | { kind: 'list'; items: string[] }
  | { kind: 'paragraph'; text: string };

const REDUNDANT_HEADINGS = new Set(['release notes', 'что нового']);

export function parseReleaseNotes(markdown: string): NoteBlock[] {
  const blocks: NoteBlock[] = [];
  const lines = markdown.replace(/\r\n/g, '\n').split('\n');
  let listItems: string[] = [];

  const flushList = () => {
    if (listItems.length > 0) {
      blocks.push({ kind: 'list', items: listItems });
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
      blocks.push({ kind: 'heading', text: headingMatch[1] });
      continue;
    }

    const listMatch = /^[-*]\s+(.+)$/.exec(line);
    if (listMatch !== null) {
      listItems.push(listMatch[1]);
      continue;
    }

    flushList();
    blocks.push({ kind: 'paragraph', text: line });
  }

  flushList();

  if (blocks[0]?.kind === 'heading' && REDUNDANT_HEADINGS.has(blocks[0].text.trim().toLowerCase())) {
    blocks.shift();
  }

  return blocks;
}
