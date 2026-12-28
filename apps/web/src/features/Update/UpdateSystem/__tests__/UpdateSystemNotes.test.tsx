import { render, screen } from '@testing-library/react';
import { describe, expect, it } from 'vitest';

import { parseReleaseNotes } from '../lib/UpdateSystem.notes';
import { UpdateSystemNotes } from '../ui/UpdateSystemNotes';

describe('UpdateSystemNotes', () => {
  it('assigns unique deterministic ids to repeated blocks and duplicate list items', () => {
    const markdown = [
      '### Fixes',
      '- Same item',
      '- Same item',
      '',
      'Repeated paragraph.',
      '',
      '### Fixes',
      '- Same item',
      '- Same item',
      '',
      'Repeated paragraph.',
    ].join('\n');

    const first = parseReleaseNotes(markdown);
    const second = parseReleaseNotes(markdown);

    expect(first).toEqual(second);

    const blockIds = first.map((block) => block.id);
    expect(new Set(blockIds).size).toBe(blockIds.length);

    const listBlocks = first.filter((block) => block.kind === 'list');
    expect(listBlocks).toHaveLength(2);
    for (const list of listBlocks) {
      const itemIds = list.items.map((item) => item.id);
      expect(new Set(itemIds).size).toBe(itemIds.length);
    }
  });

  it('renders repeated headings, duplicate list items, paragraphs, and inline code without collapsing entries', () => {
    const markdown = [
      '### Release notes',
      '### Fixes',
      '- Patched `apk` race',
      '- Patched `apk` race',
      '',
      'See changelog.',
      '',
      '### Fixes',
      'See changelog.',
    ].join('\n');

    render(<UpdateSystemNotes markdown={markdown} />);

    expect(screen.queryByRole('heading', { name: 'Release notes' })).not.toBeInTheDocument();
    expect(screen.getAllByRole('heading', { level: 4, name: 'Fixes' })).toHaveLength(2);
    expect(screen.getAllByRole('listitem')).toHaveLength(2);
    expect(screen.getAllByText('apk')).toHaveLength(2);
    expect(screen.getAllByText('See changelog.')).toHaveLength(2);
  });
});
