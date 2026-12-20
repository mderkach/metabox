import { act, render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { RULE_TARGET, type RuleRow as RuleRowModel } from '@entities/Rule';

import { RULE_HIT, type RuleHitCell } from '../model';
import { RuleRow } from '../ui/RuleRow';

const TARGET = 'proxy-eu-reality-frankfurt-02';

const RULE: RuleRowModel = {
  id: '3',
  index: 4,
  name: null,
  matchers: [],
  group: null,
  invert: false,
  target: TARGET,
  targetKind: RULE_TARGET.Outbound,
  targetDetail: null,
  isCatchAll: true,
  recognized: true,
  searchText: TARGET,
};

const NO_TYPES: ReadonlyMap<string, string> = new Map();

/** Text width in jsdom is zero, so truncation is imitated by text wider than the cell. */
const CUT_WIDTH = 400;

/** Longer than the delay with which the tooltip opens on hover. */
const HINT_WAIT_MS = 1000;

/**
 * Mouse hover waiting out the tooltip delay. The clock is fake, but also runs
 * by itself: Testing Library waits for a real `setTimeout(0)` after every action,
 * and on a stopped clock `user-event` hangs.
 */
async function hover(element: HTMLElement) {
  const user = userEvent.setup({ advanceTimers: vi.advanceTimersByTime });

  await user.hover(element);
  await act(async () => {
    await vi.advanceTimersByTimeAsync(HINT_WAIT_MS);
  });
}

function renderRow(hits?: RuleHitCell) {
  render(
    <div role='table'>
      <RuleRow
        rule={RULE}
        title={`весь трафик → ${TARGET}`}
        rowIndex={1}
        selected={false}
        edited={false}
        hits={hits}
        outboundTypes={NO_TYPES}
        onSelect={vi.fn<(id: string) => void>()}
      />
    </div>
  );
}

describe('RuleRow', () => {
  beforeEach(() => {
    vi.useFakeTimers({ shouldAdvanceTime: true });
  });

  afterEach(() => {
    vi.useRealTimers();
    vi.restoreAllMocks();
  });

  it('the select button names the row by number and outbound', () => {
    renderRow();

    expect(screen.getByRole('button', { name: `весь трафик → ${TARGET}, правило 4` })).toBeInTheDocument();
  });

  // The button covers the row, and the outbound `title` under it was not shown.
  it('shows a truncated outbound in full as a tooltip on hovering the row', async () => {
    vi.spyOn(HTMLElement.prototype, 'scrollWidth', 'get').mockReturnValue(CUT_WIDTH);

    renderRow();
    await hover(screen.getByRole('button', { name: `весь трафик → ${TARGET}, правило 4` }));

    expect(screen.getAllByText(TARGET)).toHaveLength(2);
  });

  it('without truncation does not show the tooltip', async () => {
    renderRow();
    await hover(screen.getByRole('button', { name: `весь трафик → ${TARGET}, правило 4` }));

    expect(screen.getAllByText(TARGET)).toHaveLength(1);
  });

  it('explains an unobserved hit count to keyboard and touch users', async () => {
    const user = userEvent.setup({ advanceTimers: vi.advanceTimersByTime });

    renderRow(RULE_HIT.Unobserved);
    const hint = screen.getByRole('button', { name: 'ядро не считает срабатывания таких правил' });

    await user.tab();
    await user.tab();
    expect(hint).toHaveFocus();

    await user.keyboard('{Enter}');

    expect(
      screen.getByText('ядро не считает срабатывания таких правил', { selector: '[data-slot=popover-content]' })
    ).toBeVisible();
  });

  it('rule summary help exposes the schema key without opening the rule', async () => {
    vi.useRealTimers();
    const user = userEvent.setup();
    const onSelect = vi.fn<(id: string) => void>();

    render(
      <div role='table'>
        <RuleRow
          rule={{
            ...RULE,
            isCatchAll: false,
            matchers: [{ key: 'domain_suffix', values: ['example.test'], negated: false }],
          }}
          title={`example.test → ${TARGET}`}
          rowIndex={1}
          selected={false}
          edited={false}
          hits={undefined}
          outboundTypes={NO_TYPES}
          onSelect={onSelect}
        />
      </div>
    );

    expect(screen.getByText('example.test')).toBeInTheDocument();
    expect(screen.queryByText('domain_suffix')).not.toBeInTheDocument();

    const helpTrigger = screen.getByRole('button', { name: 'Справка о поле «Домен с поддоменами»' });
    await user.click(helpTrigger);

    const help = await screen.findByRole('dialog', { name: 'Домен с поддоменами' });
    expect(help).toHaveTextContent('domain_suffix');
    expect(onSelect).not.toHaveBeenCalled();

    await user.keyboard('{Escape}');
    await waitFor(() => {
      expect(screen.queryByRole('dialog', { name: 'Домен с поддоменами' })).not.toBeInTheDocument();
      expect(helpTrigger).toHaveFocus();
    });
  });
});
