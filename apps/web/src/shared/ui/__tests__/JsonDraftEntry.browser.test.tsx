import { render, screen, waitFor, within } from '@testing-library/react';
import { useState } from 'react';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { userEvent } from 'vitest/browser';

import { resetRawEditorIndentFallback } from '../../lib/rawIndent';
import { JsonDraftEntry } from '../JsonDraftEntry';

function PairedEntries({ onEscape }: { onEscape?: () => void }) {
  const [firstText, setFirstText] = useState('{}');
  const [secondText, setSecondText] = useState('{\n  "tag": "direct"\n}');

  return (
    // oxlint-disable-next-line jsx-a11y/no-static-element-interactions -- stands in for a side sheet that closes on Escape
    <div
      onKeyDown={(event) => {
        if (event.key === 'Escape') {
          onEscape?.();
        }
      }}
    >
      <JsonDraftEntry
        editorId='entry-one'
        label='Первая запись'
        editor={{
          text: firstText,
          syntax: null,
          conflict: false,
          warning: '',
          changeText: setFirstText,
          keepDraft: vi.fn<() => void>(),
          replaceWithJson: vi.fn<() => void>(),
        }}
      />
      <JsonDraftEntry
        editorId='entry-two'
        label='Вторая запись'
        editor={{
          text: secondText,
          syntax: null,
          conflict: false,
          warning: '',
          changeText: setSecondText,
          keepDraft: vi.fn<() => void>(),
          replaceWithJson: vi.fn<() => void>(),
        }}
      />
    </div>
  );
}

describe('JsonDraftEntry indent selector in a real browser', () => {
  beforeEach(() => {
    globalThis.localStorage.clear();
    resetRawEditorIndentFallback();
  });

  it('switches indent width, syncs across entries, applies to Enter, and closes popup on Escape without dismissing parent', async () => {
    const onEscape = vi.fn<() => void>();

    render(<PairedEntries onEscape={onEscape} />);

    const selects = screen.getAllByRole('combobox', { name: 'Отступ' });

    await userEvent.click(selects[0]);
    await userEvent.keyboard('{Escape}');

    expect(onEscape).not.toHaveBeenCalled();
    expect(selects[0]).toHaveFocus();

    await userEvent.click(selects[0]);
    await userEvent.click(await screen.findByRole('option', { name: '4 пробела' }));

    await waitFor(() => {
      expect(within(selects[0]).getByText('4 пробела')).toBeInTheDocument();
      expect(within(selects[1]).getByText('4 пробела')).toBeInTheDocument();
    });

    const firstInput = screen.getByRole('textbox', { name: 'Первая запись' });

    if (!(firstInput instanceof HTMLTextAreaElement)) {
      throw new TypeError('expected textarea');
    }

    firstInput.focus();
    firstInput.setSelectionRange(1, 1);
    await userEvent.keyboard('{Enter}');

    expect(firstInput).toHaveValue('{\n    \n}');
    expect(screen.getByRole('textbox', { name: 'Вторая запись' })).toHaveValue('{\n  "tag": "direct"\n}');
  });
});
