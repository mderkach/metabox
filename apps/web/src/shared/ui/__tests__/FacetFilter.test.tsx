import { render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { useState } from 'react';
import { describe, expect, it, vi } from 'vitest';

import { FacetFilter, type FacetText, type FacetValue } from '../FacetFilter';

const VALUES: readonly FacetValue[] = [
  { value: '192.168.1.36', count: 3 },
  { value: '192.168.1.60', count: 12 },
  { value: '192.168.1.120', count: 0 },
];

const LABELS = new Map([['192.168.1.60', 'Ноутбук гостя']]);

function describeSource(value: string): FacetText {
  const label = LABELS.get(value) ?? value;

  return { label, detail: label === value ? null : value };
}

/** The selection lives outside, in the screen address; the wrapper holds it as state. */
function Harness({
  initial = [],
  onChange = vi.fn<(values: readonly string[]) => void>(),
}: {
  initial?: readonly string[];
  onChange?: (values: readonly string[]) => void;
}) {
  const [selected, setSelected] = useState(initial);

  return (
    <FacetFilter
      label='Устройство'
      values={VALUES}
      selected={selected}
      describe={describeSource}
      onSelectedChange={(values) => {
        setSelected(values);
        onChange(values);
      }}
    />
  );
}

describe('FacetFilter', () => {
  it('opens the value list with counters, search in focus and multiple selection', async () => {
    const user = userEvent.setup();

    render(<Harness />);
    await user.click(screen.getByRole('button', { name: 'Устройство' }));

    const list = await screen.findByRole('listbox', { name: 'Устройство' });

    expect(list).toHaveAttribute('aria-multiselectable', 'true');
    expect(screen.getByRole('textbox', { name: 'Найти значение: Устройство' })).toHaveFocus();
    expect(within(list).getAllByRole('option')).toHaveLength(3);
    expect(within(list).getByRole('option', { name: /Ноутбук гостя/ })).toHaveTextContent('192.168.1.6012');
    expect(within(list).getByRole('option', { name: /Ноутбук гостя/ })).toHaveAttribute('aria-selected', 'false');
  });

  it('narrows the list by search on the label and on the address', async () => {
    const user = userEvent.setup();

    render(<Harness />);
    await user.click(screen.getByRole('button', { name: 'Устройство' }));
    await user.type(await screen.findByRole('textbox', { name: 'Найти значение: Устройство' }), 'ноут');

    expect(screen.getAllByRole('option')).toHaveLength(1);
    expect(screen.getByRole('textbox', { name: 'Найти значение: Устройство' })).toHaveAttribute(
      'aria-controls',
      screen.getByRole('listbox').id
    );

    await user.clear(screen.getByRole('textbox', { name: 'Найти значение: Устройство' }));
    await user.type(screen.getByRole('textbox', { name: 'Найти значение: Устройство' }), '.120');

    expect(screen.getByRole('option')).toHaveTextContent('192.168.1.120');

    await user.type(screen.getByRole('textbox', { name: 'Найти значение: Устройство' }), 'zzz');

    expect(screen.queryByRole('listbox')).not.toBeInTheDocument();
    expect(screen.getByRole('textbox', { name: 'Найти значение: Устройство' })).not.toHaveAttribute('aria-controls');
    expect(screen.getByText('Ничего не нашлось')).toBeInTheDocument();
  });

  it('matches search against the detail text even when the underlying value differs', async () => {
    const user = userEvent.setup();
    const macValues: readonly FacetValue[] = [
      { value: 'aa:bb:cc:00:00:70', count: 2 },
      { value: 'aa:bb:cc:00:01:04', count: 1 },
    ];
    const labels = new Map([
      ['aa:bb:cc:00:00:70', { label: 'Ноутбук', detail: '192.168.1.60' }],
      ['aa:bb:cc:00:01:04', { label: 'iphone-guest', detail: '192.168.1.120' }],
    ]);

    render(
      <FacetFilter
        label='Устройства'
        values={macValues}
        selected={[]}
        describe={(value) => labels.get(value) ?? { label: value, detail: null }}
        onSelectedChange={vi.fn<(values: readonly string[]) => void>()}
      />
    );

    await user.click(screen.getByRole('button', { name: 'Устройства' }));
    await user.type(await screen.findByRole('textbox', { name: 'Найти значение: Устройства' }), '1.60');

    expect(screen.getAllByRole('option')).toHaveLength(1);
    expect(screen.getByRole('option')).toHaveTextContent('Ноутбук');
    expect(screen.getByText('Ноутбук')).toHaveAttribute('title', 'Ноутбук');
    expect(screen.getByText('192.168.1.60')).toHaveAttribute('title', '192.168.1.60');
  });

  it('shows emptyMessage when values are empty before searching, and facet.nothing after typing', async () => {
    const user = userEvent.setup();

    render(
      <FacetFilter
        label='Устройства'
        values={[]}
        selected={[]}
        describe={(value) => ({ label: value, detail: null })}
        emptyMessage='Не удалось получить список устройств'
        onSelectedChange={vi.fn<(values: readonly string[]) => void>()}
      />
    );

    await user.click(screen.getByRole('button', { name: 'Устройства' }));
    expect(await screen.findByText('Не удалось получить список устройств')).toBeInTheDocument();

    await user.type(screen.getByRole('textbox', { name: 'Найти значение: Устройства' }), 'abc');
    expect(screen.getByText('Ничего не нашлось')).toBeInTheDocument();
  });

  it('selects several values and names the selection on the button', async () => {
    const onChange = vi.fn<(values: readonly string[]) => void>();
    const user = userEvent.setup();

    render(<Harness onChange={onChange} />);
    await user.click(screen.getByRole('button', { name: 'Устройство' }));
    await user.click(await screen.findByRole('option', { name: /Ноутбук гостя/ }));

    expect(onChange).toHaveBeenLastCalledWith(['192.168.1.60']);
    expect(screen.getByRole('option', { name: /Ноутбук гостя/ })).toHaveAttribute('aria-selected', 'true');
    expect(screen.getByRole('button', { name: 'Устройство: Ноутбук гостя' })).toBeInTheDocument();

    await user.click(screen.getByRole('option', { name: /192\.168\.1\.36/ }));

    expect(onChange).toHaveBeenLastCalledWith(['192.168.1.60', '192.168.1.36']);
    expect(screen.getByRole('button', { name: 'Устройство: выбрано 2' })).toBeInTheDocument();

    await user.click(screen.getByRole('option', { name: /Ноутбук гостя/ }));

    expect(onChange).toHaveBeenLastCalledWith(['192.168.1.36']);
  });

  it('walks the list with the keyboard: arrows, space, Enter and return to search', async () => {
    const onChange = vi.fn<(values: readonly string[]) => void>();
    const user = userEvent.setup();

    render(<Harness onChange={onChange} />);
    await user.click(screen.getByRole('button', { name: 'Устройство' }));

    const input = await screen.findByRole('textbox', { name: 'Найти значение: Устройство' });
    const [first, second] = screen.getAllByRole('option');
    await waitFor(() => {
      expect(input).toHaveFocus();
    });

    await user.keyboard('{ArrowDown}');

    expect(first).toHaveFocus();

    await user.keyboard('{ArrowDown}');

    expect(second).toHaveFocus();

    await user.keyboard(' ');

    expect(onChange).toHaveBeenLastCalledWith(['192.168.1.60']);

    await user.keyboard('{Enter}');

    expect(onChange).toHaveBeenLastCalledWith([]);

    await user.keyboard('{ArrowUp}{ArrowUp}');

    expect(input).toHaveFocus();
  });

  it('reset clears the facet selection, and Esc closes the list', async () => {
    const onChange = vi.fn<(values: readonly string[]) => void>();
    const user = userEvent.setup();

    render(<Harness initial={['192.168.1.60', '192.168.1.36']} onChange={onChange} />);
    await user.click(screen.getByRole('button', { name: 'Устройство: выбрано 2' }));
    await user.click(await screen.findByRole('button', { name: 'Сбросить' }));

    expect(onChange).toHaveBeenLastCalledWith([]);
    expect(screen.queryByRole('button', { name: 'Сбросить' })).not.toBeInTheDocument();
    expect(screen.getByRole('textbox', { name: 'Найти значение: Устройство' })).toHaveFocus();

    await user.keyboard('{Escape}');

    await waitFor(() => {
      expect(screen.queryByRole('listbox')).not.toBeInTheDocument();
    });
    expect(screen.getByRole('button', { name: 'Устройство' })).toHaveAttribute('aria-expanded', 'false');
  });
});
