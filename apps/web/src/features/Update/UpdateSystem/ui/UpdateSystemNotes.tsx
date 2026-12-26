import type { ReactNode } from 'react';

type NoteBlock =
  | { kind: 'heading'; text: string }
  | { kind: 'list'; items: string[] }
  | { kind: 'paragraph'; text: string };

const INLINE_CODE = /`([^`]+)`/g;

function renderInline(text: string): ReactNode[] {
  const nodes: ReactNode[] = [];
  let cursor = 0;

  for (const match of text.matchAll(INLINE_CODE)) {
    const start = match.index;
    if (start > cursor) {
      nodes.push(text.slice(cursor, start));
    }
    nodes.push(
      <code key={start} className='rounded-xs bg-muted px-1 py-0.5 font-mono text-xs text-foreground'>
        {match[1]}
      </code>
    );
    cursor = start + match[0].length;
  }

  if (cursor < text.length) {
    nodes.push(text.slice(cursor));
  }

  return nodes;
}

function parseReleaseNotes(markdown: string): NoteBlock[] {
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

  return blocks;
}

export function UpdateSystemNotes({ markdown }: { markdown: string }) {
  const blocks = parseReleaseNotes(markdown);

  return (
    <div className='flex flex-col gap-2 text-sm text-foreground'>
      {blocks.map((block, index) => {
        if (block.kind === 'heading') {
          return (
            <h4 key={index} className='pt-1 text-sm font-semibold text-foreground first:pt-0'>
              {renderInline(block.text)}
            </h4>
          );
        }

        if (block.kind === 'list') {
          return (
            <ul key={index} className='flex list-disc flex-col gap-1 pl-5 text-muted-foreground'>
              {block.items.map((item, itemIndex) => (
                <li key={itemIndex} className='wrap-anywhere'>
                  {renderInline(item)}
                </li>
              ))}
            </ul>
          );
        }

        return (
          <p key={index} className='wrap-anywhere text-muted-foreground'>
            {renderInline(block.text)}
          </p>
        );
      })}
    </div>
  );
}
