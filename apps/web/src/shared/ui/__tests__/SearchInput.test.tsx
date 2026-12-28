import { fireEvent, render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { Profiler, useRef, useState } from 'react';
import { useForm } from 'react-hook-form';
import { describe, expect, it, vi } from 'vitest';

import { useShortcuts } from '../../lib/shortcuts';
import { SearchInput } from '../SearchInput';

function ControlledSearchHarness() {
  const [query, setQuery] = useState('dns');

  return <SearchInput value={query} onValueChange={setQuery} placeholder='Search rules' aria-label='Search rules' />;
}

function UncontrolledShortcutHarness({ onValueChange }: { onValueChange: (value: string) => void }) {
  const inputRef = useRef<HTMLInputElement>(null);
  useShortcuts();

  return (
    <div>
      <button type='button'>Toolbar action</button>
      <SearchInput
        ref={inputRef}
        defaultValue='initial'
        onValueChange={onValueChange}
        placeholder='Filter rows'
        aria-label='Filter rows'
      />
    </div>
  );
}

interface SearchFormValues {
  query: string;
}

function RegisteredSearchForm() {
  const form = useForm<SearchFormValues>({
    defaultValues: { query: 'outbound' },
  });

  return (
    <form>
      <SearchInput placeholder='Find connection' aria-label='Find connection' {...form.register('query')} />
      <button
        type='button'
        onClick={() => {
          form.reset({ query: 'rebased' });
        }}
      >
        Reset query
      </button>
      <button
        type='button'
        onClick={() => {
          form.setFocus('query');
        }}
      >
        Focus query
      </button>
    </form>
  );
}

function SearchPageBanner() {
  return <h1>Connections</h1>;
}

function SearchPageShell({ onPageRender }: { onPageRender: () => void }) {
  return (
    <main>
      <Profiler id='search-page-banner' onRender={onPageRender}>
        <SearchPageBanner />
      </Profiler>
      <RegisteredSearchForm />
    </main>
  );
}

describe('SearchInput', () => {
  it('supports controlled callers with value and onValueChange', async () => {
    const user = userEvent.setup();

    render(<ControlledSearchHarness />);

    const input = screen.getByRole('textbox', { name: 'Search rules' });
    expect(input).toHaveValue('dns');
    expect(input).toHaveAttribute('aria-keyshortcuts', '/');

    await user.clear(input);
    await user.type(input, 'vless');

    expect(input).toHaveValue('vless');
  });

  it('supports uncontrolled defaultValue, forwarded ref, composition events, and slash focus', async () => {
    const user = userEvent.setup();
    const onValueChange = vi.fn<(value: string) => void>();

    render(<UncontrolledShortcutHarness onValueChange={onValueChange} />);

    const trigger = screen.getByRole('button', { name: 'Toolbar action' });
    const input = screen.getByRole('textbox', { name: 'Filter rows' });
    expect(input).toHaveValue('initial');

    trigger.focus();
    await user.keyboard('/');
    expect(input).toHaveFocus();

    await user.clear(input);
    fireEvent.compositionStart(input);
    await user.type(input, '東京');
    fireEvent.compositionEnd(input);

    expect(input).toHaveValue('東京');
    expect(onValueChange).toHaveBeenLastCalledWith('東京');
  });

  it('registers with React Hook Form, resets and focuses without re-rendering the page', async () => {
    const user = userEvent.setup();
    const onPageRender = vi.fn<() => void>();

    render(<SearchPageShell onPageRender={onPageRender} />);

    expect(onPageRender).toHaveBeenCalledTimes(1);

    const input = screen.getByRole('textbox', { name: 'Find connection' });
    expect(input).toHaveValue('outbound');

    await user.clear(input);
    await user.type(input, 'tls');

    expect(input).toHaveValue('tls');
    expect(onPageRender).toHaveBeenCalledTimes(1);

    await user.click(screen.getByRole('button', { name: 'Reset query' }));
    expect(input).toHaveValue('rebased');
    expect(onPageRender).toHaveBeenCalledTimes(1);

    await user.click(screen.getByRole('button', { name: 'Focus query' }));
    await vi.waitFor(() => {
      expect(input).toHaveFocus();
    });
    expect(onPageRender).toHaveBeenCalledTimes(1);
  });
});
