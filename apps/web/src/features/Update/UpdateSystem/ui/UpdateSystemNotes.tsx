import type { ReactNode } from 'react';

import { parseReleaseNotes } from '../lib/UpdateSystem.notes';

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

export function UpdateSystemNotes({ markdown }: { markdown: string }) {
  const blocks = parseReleaseNotes(markdown);

  return (
    <div className='flex flex-col gap-2 text-sm text-foreground'>
      {blocks.map((block) => {
        if (block.kind === 'heading') {
          return (
            <h4 key={block.id} className='pt-1 text-sm font-semibold text-foreground first:pt-0'>
              {renderInline(block.text)}
            </h4>
          );
        }

        if (block.kind === 'list') {
          return (
            <ul key={block.id} className='flex list-disc flex-col gap-1 pl-5 text-muted-foreground'>
              {block.items.map((item) => (
                <li key={item.id} className='wrap-anywhere'>
                  {renderInline(item.text)}
                </li>
              ))}
            </ul>
          );
        }

        return (
          <p key={block.id} className='wrap-anywhere text-muted-foreground'>
            {renderInline(block.text)}
          </p>
        );
      })}
    </div>
  );
}
