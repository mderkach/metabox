import { render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { createRef } from 'react';
import { describe, expect, it, vi } from 'vitest';

import { JsonTextarea, type JsonTextareaHandle } from '../JsonTextarea';
import { JSON_TONE } from '../styles';

const TEXT = '{\n  "tag": "direct"\n}';
const LABEL = 'Узел текстом';

describe('JsonTextarea', () => {
  it('passes every typed character up', async () => {
    const user = userEvent.setup();
    const onChange = vi.fn<(value: string) => void>();

    render(<JsonTextarea id='json' label={LABEL} value='' onChange={onChange} />);
    await user.type(screen.getByRole('textbox', { name: LABEL }), '{{');

    expect(onChange).toHaveBeenCalledWith('{');
  });

  it('numbers the lines when wrapping is off and hides the numbers when it is on', () => {
    const { rerender } = render(
      <JsonTextarea id='json' label={LABEL} value={TEXT} onChange={vi.fn<(value: string) => void>()} />
    );

    expect(screen.getByText('3')).toBeInTheDocument();
    expect(screen.getByRole('textbox', { name: LABEL })).toHaveAttribute('wrap', 'off');

    rerender(<JsonTextarea id='json' label={LABEL} value={TEXT} onChange={vi.fn<(value: string) => void>()} wrap />);

    expect(screen.queryByText('3')).not.toBeInTheDocument();
    expect(screen.getByRole('textbox', { name: LABEL })).toHaveAttribute('wrap', 'soft');
  });

  it('selects a range in the field on request', () => {
    const ref = createRef<JsonTextareaHandle>();
    const at = TEXT.indexOf('"direct"');

    render(<JsonTextarea ref={ref} id='json' label={LABEL} value={TEXT} onChange={vi.fn<(value: string) => void>()} />);
    ref.current?.select(at, '"direct"'.length);

    const input = screen.getByRole('textbox', { name: LABEL });

    expect(input).toHaveFocus();
    expect(input).toHaveProperty('selectionStart', at);
    expect(input).toHaveProperty('selectionEnd', at + '"direct"'.length);
  });

  it('keeps unchanged highlight line DOM nodes intact when editing or inserting a line', () => {
    const initial = '{\n  "first": 1,\n  "second": 2,\n  "third": 3\n}';
    const { rerender } = render(
      <JsonTextarea id='json' label={LABEL} value={initial} onChange={vi.fn<(value: string) => void>()} />
    );

    const thirdBefore = screen.getByText('"third"');

    rerender(
      <JsonTextarea
        id='json'
        label={LABEL}
        value={'{\n  "first": 10,\n  "second": 2,\n  "third": 3\n}'}
        onChange={vi.fn<(value: string) => void>()}
      />
    );

    expect(screen.getByText('"third"')).toBe(thirdBefore);

    rerender(
      <JsonTextarea
        id='json'
        label={LABEL}
        value={'{\n  "first": 10,\n  "inserted": true,\n  "second": 2,\n  "third": 3\n}'}
        onChange={vi.fn<(value: string) => void>()}
      />
    );

    expect(screen.getByText('"third"')).toBe(thirdBefore);
  });

  it('highlights multiline keys and block comments across line breaks', () => {
    const multilineKey = '{\n  "tag"\n  : "direct"\n}';
    const { rerender } = render(
      <JsonTextarea id='json' label={LABEL} value={multilineKey} onChange={vi.fn<(value: string) => void>()} />
    );

    const keySpan = screen.getByText('"tag"');
    const valueSpan = screen.getByText('"direct"');

    expect(keySpan).toHaveClass(JSON_TONE.Key);
    expect(valueSpan).toHaveClass(JSON_TONE.String);

    const withComment = '{\n  /* first\n     second */\n  "tag": "direct"\n}';
    rerender(<JsonTextarea id='json' label={LABEL} value={withComment} onChange={vi.fn<(value: string) => void>()} />);

    expect(screen.getByText('/* first')).toBeInTheDocument();
    expect(screen.getByText('second */')).toBeInTheDocument();
  });

  it('uses the explicit indentUnit prop for Tab and Enter and aligns tab stops across layers', async () => {
    const user = userEvent.setup();
    const onChange = vi.fn<(value: string) => void>();

    render(<JsonTextarea id='json' label={LABEL} value='{}' indentUnit='    ' onChange={onChange} />);

    const input = screen.getByRole('textbox', { name: LABEL });

    expect(input).toHaveClass('tab-4');

    if (!(input instanceof HTMLTextAreaElement)) {
      throw new TypeError('expected textarea');
    }

    input.focus();
    input.setSelectionRange(1, 1);
    await user.keyboard('{Enter}');

    expect(onChange).toHaveBeenCalledWith('{\n    \n}');
  });

  it('styles masked offsets in muted tone and hides the indentation hint when readOnly', () => {
    const maskedValue = '{\n  "uuid": "••••••",\n  "url": "https://sub.example/••••••"\n}';
    const offsets = new Set([maskedValue.indexOf('"••••••"'), maskedValue.indexOf('"https://sub.example/••••••"')]);

    render(
      <JsonTextarea
        id='json'
        label={LABEL}
        value={maskedValue}
        readOnly
        maskedOffsets={offsets}
        onChange={vi.fn<(value: string) => void>()}
      />
    );

    const input = screen.getByRole('textbox', { name: LABEL });

    expect(input).toHaveAttribute('readonly');
    expect(input).not.toHaveAttribute('aria-describedby');
    expect(screen.getByText('"••••••"')).toHaveClass(JSON_TONE.Masked);
    expect(screen.getByText('••••••')).toHaveClass(JSON_TONE.Masked);
  });
});
