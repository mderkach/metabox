import { render, screen } from '@testing-library/react';
import { describe, expect, it } from 'vitest';

import { RULE_HITS_STATE } from '../model';
import { RuleTableHitsNote } from '../ui/RuleTableHitsNote';

const NO_COUNTS = new Map<string, number | null>();

describe('RuleTableHitsNote', () => {
  it('renders nothing before hits arrive', () => {
    const { container: empty } = render(<RuleTableHitsNote hits={null} />);
    const { container: pending } = render(<RuleTableHitsNote hits={{ state: RULE_HITS_STATE.Pending }} />);

    expect(empty).toBeEmptyDOMElement();
    expect(pending).toBeEmptyDOMElement();
  });

  it('states since when hits are counted and that a daemon restart resets them', () => {
    const { rerender } = render(
      <RuleTableHitsNote hits={{ state: RULE_HITS_STATE.Counted, seconds: 0, counts: NO_COUNTS }} />
    );

    expect(screen.getByText('Срабатывания с запуска демона · сбрасываются при перезапуске')).toBeInTheDocument();

    rerender(<RuleTableHitsNote hits={{ state: RULE_HITS_STATE.Counted, seconds: 15, counts: NO_COUNTS }} />);

    expect(screen.getByText('Срабатывания за 15 с · сбрасываются при перезапуске демона')).toBeInTheDocument();

    rerender(<RuleTableHitsNote hits={{ state: RULE_HITS_STATE.Counted, seconds: 10_800, counts: NO_COUNTS }} />);

    expect(screen.getByText('Срабатывания за 3 ч · сбрасываются при перезапуске демона')).toBeInTheDocument();
  });

  it('explains unavailable and mismatched hit counts', () => {
    const { rerender } = render(<RuleTableHitsNote hits={{ state: RULE_HITS_STATE.Failed }} />);

    expect(screen.getByText('Счёт срабатываний не получен')).toBeInTheDocument();

    rerender(<RuleTableHitsNote hits={{ state: RULE_HITS_STATE.Mismatch }} />);

    expect(
      screen.getByText('Ядро работает с другой версией конфига. Счётчики срабатываний скрыты.')
    ).toBeInTheDocument();
  });
});
