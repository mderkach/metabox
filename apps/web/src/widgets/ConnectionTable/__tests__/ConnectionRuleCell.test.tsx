import { renderWithQuery } from '@test/renderWithQuery';
import { screen } from '@testing-library/react';
import { describe, expect, it } from 'vitest';

import { ROUTE_KIND, type ConnectionRow } from '@entities/Connection';

import { ConnectionRuleCell } from '../ui/ConnectionRuleCell';

function makeConnection(rule: string): ConnectionRow {
  return {
    id: 'conn-1',
    host: 'example.com:443',
    network: 'tcp',
    source: '192.168.1.10',
    rule,
    action: 'route(proxy)',
    kind: ROUTE_KIND.Proxy,
    chain: ['proxy'],
    upload: 0,
    download: 0,
    downRate: 0,
    upRate: 0,
    startedAt: 0,
    searchText: '',
  };
}

describe('ConnectionRuleCell', () => {
  it('sets unconditional title for rule labels', () => {
    renderWithQuery(<ConnectionRuleCell connection={makeConnection('rule_set=google')} now={0} />);

    expect(screen.getByTitle('Сет правил google')).toBeInTheDocument();
  });

  it('sets title for IP CIDR rule labels', () => {
    renderWithQuery(<ConnectionRuleCell connection={makeConnection('ip_cidr=[10.0.0.0/8]')} now={0} />);

    expect(screen.getByTitle('IP или подсеть [10.0.0.0/8]')).toBeInTheDocument();
  });

  it('sets title for unconditional rules', () => {
    renderWithQuery(<ConnectionRuleCell connection={makeConnection('')} now={0} />);

    expect(screen.getByTitle('без условий')).toBeInTheDocument();
  });
});
