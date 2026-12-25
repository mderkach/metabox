import { render, screen, within } from '@testing-library/react';
import { useState } from 'react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { commands, page, userEvent } from 'vitest/browser';

import { JsonDraftEntry } from '@shared/ui';

import { ConfigRawEditor } from '../ui/ConfigRawEditor';

const INITIAL_TEXT = '{\n  "outbounds": [\n    { "type": "direct", "tag": "direct" }\n  ]\n}';

function SyncedEditors() {
  const [text, setText] = useState(INITIAL_TEXT);
  const [entryText, setEntryText] = useState('{\n  "tag": "direct"\n}');

  return (
    <div>
      <ConfigRawEditor text={text} onChange={setText} issues={[]} />
      <JsonDraftEntry
        editorId='entry-json'
        label='Узел direct текстом'
        editor={{
          text: entryText,
          syntax: null,
          conflict: false,
          warning: '',
          changeText: setEntryText,
          keepDraft: vi.fn<() => void>(),
          replaceWithJson: vi.fn<() => void>(),
        }}
      />
    </div>
  );
}

describe('ConfigRawEditor indentation sync and narrow 200% zoom toolbar', () => {
  beforeEach(() => {
    localStorage.clear();
  });

  afterEach(async () => {
    document.documentElement.style.fontSize = '';
    await commands.emulateMedia({ forcedColors: 'none' });
  });

  it('switches raw JSON indent without rewriting untouched lines, applies to Enter/Tab/Shift+Tab, and syncs with JsonDraftEntry', async () => {
    await page.viewport(1280, 800);
    render(<SyncedEditors />);

    const [rawSelect, entrySelect] = screen.getAllByRole('combobox', { name: 'Отступ' });
    const rawTextarea = screen.getByRole<HTMLTextAreaElement>('textbox', { name: 'Конфиг текстом' });

    expect(within(rawSelect).getByText('Авто (2 пробела)')).toBeVisible();
    await userEvent.click(rawSelect);
    await userEvent.click(await screen.findByRole('option', { name: '4 пробела' }));

    expect(within(rawSelect).getByText('4 пробела')).toBeVisible();
    expect(within(entrySelect).getByText('4 пробела')).toBeVisible();
    expect(rawTextarea).toHaveValue(INITIAL_TEXT);

    if (rawTextarea.hasAttribute('readonly')) {
      await userEvent.click(screen.getAllByRole('button', { name: 'Показать секреты' })[0]);
    }
    await userEvent.fill(rawTextarea, '{}');
    rawTextarea.focus();
    rawTextarea.setSelectionRange(1, 1);
    await userEvent.keyboard('{Enter}');
    expect(rawTextarea).toHaveValue('{\n    \n}');

    await userEvent.keyboard('{Tab}');
    expect(rawTextarea).toHaveValue('{\n        \n}');

    await userEvent.keyboard('{Shift>}{Tab}{/Shift}');
    expect(rawTextarea).toHaveValue('{\n    \n}');

    await userEvent.click(entrySelect);
    await userEvent.click(await screen.findByRole('option', { name: 'Табуляция' }));

    expect(within(entrySelect).getByText('Табуляция')).toBeVisible();
    expect(within(rawSelect).getByText('Табуляция')).toBeVisible();
    expect(localStorage.getItem('metabox.rawEditor.indent')).toBe('tab');
  });

  it('toolbar stays within 320 px at 200% text resize in Russian, light theme, and forced colors', async () => {
    await page.viewport(320, 812);
    await commands.emulateMedia({ forcedColors: 'active' });
    document.documentElement.style.fontSize = '200%';

    render(
      <div className='flex h-svh flex-col overflow-hidden'>
        <div className='flex min-h-0 grow flex-col gap-3 overflow-y-auto px-4 py-5'>
          <ConfigRawEditor text={INITIAL_TEXT} onChange={() => undefined} issues={[]} />
        </div>
      </div>
    );

    const select = screen.getByRole('combobox', { name: 'Отступ' });
    const search = screen.getByLabelText('Поиск по тексту конфига');

    expect(within(select).getByText('Авто (2 пробела)')).toBeVisible();
    await userEvent.fill(search, 'tag');
    expect(await screen.findByText(/1 из \d+/)).toBeVisible();

    expect(select.getBoundingClientRect().height).toBeGreaterThanOrEqual(44);
    expect(document.documentElement.scrollWidth).toBeLessThanOrEqual(320);
  });

  it('masks secrets by default, filters search until revealed, and preserves 44px touch targets at 375 and 320 px', async () => {
    await page.viewport(375, 812);
    const secretText = JSON.stringify(
      {
        outbounds: [
          {
            type: 'vless',
            tag: 'secret-vless',
            server: 'example.com',
            server_port: 443,
            uuid: 'unique-secret-token-123',
            tls: { enabled: true, reality: { enabled: true, public_key: 'public-visible-key' } },
          },
        ],
      },
      null,
      2
    );

    function SecretEditorHarness() {
      const [text, setText] = useState(secretText);
      return (
        <div className='flex h-svh flex-col overflow-hidden'>
          <div className='flex min-h-0 grow flex-col gap-3 overflow-y-auto px-4 py-5'>
            <ConfigRawEditor text={text} onChange={setText} issues={[]} />
          </div>
        </div>
      );
    }

    render(<SecretEditorHarness />);

    const textarea = screen.getByRole<HTMLTextAreaElement>('textbox', { name: 'Конфиг текстом' });
    const showSecretsBtn = screen.getByRole('button', { name: 'Показать секреты' });
    expect(textarea).toHaveAttribute('readonly');
    expect(showSecretsBtn.getBoundingClientRect().height).toBeGreaterThanOrEqual(44);
    expect(textarea.value).toContain('••••••');
    expect(textarea.value).toContain('"public_key"');

    const searchInput = screen.getByLabelText('Поиск по тексту конфига');
    await userEvent.fill(searchInput, 'unique-secret-token-123');
    expect(await screen.findByText(/Секреты скрыты/u)).toBeVisible();

    await userEvent.click(showSecretsBtn);
    expect(textarea).not.toHaveAttribute('readonly');
    expect(await screen.findByText('1 из 1')).toBeVisible();

    await page.viewport(320, 812);
    expect(document.documentElement.scrollWidth).toBeLessThanOrEqual(320);
  });
});
