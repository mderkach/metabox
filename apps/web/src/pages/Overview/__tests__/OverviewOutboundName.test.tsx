import { render, screen } from '@testing-library/react';
import { describe, expect, it } from 'vitest';

import { OverviewOutboundName } from '../ui/OverviewOutboundName';

describe('OverviewOutboundName', () => {
  it('sets title unconditionally on initial render for truncated tag and label', () => {
    render(<OverviewOutboundName tag='very-long-outbound-proxy-tag-name' label='Primary European Server' />);

    expect(screen.getByText('very-long-outbound-proxy-tag-name')).toHaveAttribute(
      'title',
      'very-long-outbound-proxy-tag-name'
    );
    expect(screen.getByText('Primary European Server')).toHaveAttribute('title', 'Primary European Server');
  });

  it('sets title on tag when no label is provided', () => {
    render(<OverviewOutboundName tag='frankfurt-vless-reality-01' />);

    expect(screen.getByText('frankfurt-vless-reality-01')).toHaveAttribute('title', 'frankfurt-vless-reality-01');
  });
});
