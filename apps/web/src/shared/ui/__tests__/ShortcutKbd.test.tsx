import { render, screen } from '@testing-library/react';
import { describe, expect, it } from 'vitest';

import { ShortcutKbd } from '../ShortcutKbd';

describe('ShortcutKbd', () => {
  it('hides desktop shortcut hints on narrow viewports and coarse pointers', () => {
    render(<ShortcutKbd shortcut='/' />);
    const kbd = screen.getByText('/');

    expect(kbd).toHaveAttribute('aria-hidden', 'true');
    expect(kbd).toHaveClass('max-sm:hidden', 'not-any-pointer-fine:hidden');
  });
});
