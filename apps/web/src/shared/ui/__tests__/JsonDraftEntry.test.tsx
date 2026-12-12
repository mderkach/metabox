import { render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { beforeEach, describe, expect, it, vi } from 'vitest';

import { resetRawEditorIndentFallback } from '../../lib/rawIndent';
import { JsonDraftEntry } from '../JsonDraftEntry';

function makeEditor(text: string) {
  return {
    text,
    syntax: null,
    conflict: false,
    warning: '',
    changeText: vi.fn<(value: string) => void>(),
    keepDraft: vi.fn<() => void>(),
    replaceWithJson: vi.fn<() => void>(),
  };
}

describe('JsonDraftEntry', () => {
  beforeEach(() => {
    globalThis.localStorage.clear();
    resetRawEditorIndentFallback();
  });

  it('synchronizes the indent choice across mounted raw entry editors without mutating drafts', async () => {
    const user = userEvent.setup();
    const first = makeEditor('{\n  "tag": "direct"\n}');
    const second = makeEditor('{\n\t"tag": "block"\n}');

    render(
      <div>
        <JsonDraftEntry editorId='first-raw' label='Первая запись' editor={first} />
        <JsonDraftEntry editorId='second-raw' label='Вторая запись' editor={second} />
      </div>
    );

    const selects = screen.getAllByRole('combobox', { name: 'Отступ' });

    expect(selects[0]).toHaveTextContent('Авто (2 пробела)');
    expect(selects[1]).toHaveTextContent('Авто (табуляция)');

    await user.click(selects[0]);
    await user.click(await screen.findByRole('option', { name: 'Табуляция' }));

    expect(selects[0]).toHaveTextContent('Табуляция');
    expect(selects[1]).toHaveTextContent('Табуляция');
    expect(first.changeText).not.toHaveBeenCalled();
    expect(second.changeText).not.toHaveBeenCalled();
  });
});
