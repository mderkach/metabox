import { render, screen } from '@testing-library/react';
import { describe, expect, it, vi } from 'vitest';
import { userEvent } from 'vitest/browser';

import { SHORTCUT, toShortcutLabel } from '../../lib/shortcuts';
import { Button } from '../Button';
import { ShortcutKbd } from '../ShortcutKbd';

const SRGB_MAX = 255;
const SRGB_KNEE = 0.040_45;
const SRGB_SLOPE = 12.92;
const SRGB_OFFSET = 0.055;
const SRGB_SCALE = 1.055;
const SRGB_GAMMA = 2.4;
const RELATIVE_FLARE = 0.05;
const LUMA = [0.2126, 0.7152, 0.0722] as const;
const WCAG_AA_TEXT = 4.5;

function toRgba(color: string): [number, number, number, number] {
  const canvas = document.createElement('canvas');
  canvas.width = 1;
  canvas.height = 1;
  const context = canvas.getContext('2d');
  if (context === null) {
    throw new Error('2D canvas context unavailable');
  }

  context.clearRect(0, 0, 1, 1);
  context.fillStyle = color;
  context.fillRect(0, 0, 1, 1);
  const [red, green, blue, alpha] = context.getImageData(0, 0, 1, 1).data;

  return [red, green, blue, alpha / SRGB_MAX];
}

function luminance(rgb: readonly [number, number, number]): number {
  return rgb.reduce((sum, channel, index) => {
    const normalized = channel / SRGB_MAX;
    const linear =
      normalized <= SRGB_KNEE ? normalized / SRGB_SLOPE : ((normalized + SRGB_OFFSET) / SRGB_SCALE) ** SRGB_GAMMA;

    return sum + linear * LUMA[index];
  }, 0);
}

function contrastRatio(foreground: string, background: string): number {
  const [fgR, fgG, fgB, fgA] = toRgba(foreground);
  const [bgR, bgG, bgB] = toRgba(background);
  const blended: [number, number, number] = [
    fgR * fgA + bgR * (1 - fgA),
    fgG * fgA + bgG * (1 - fgA),
    fgB * fgA + bgB * (1 - fgA),
  ];
  const l1 = luminance(blended);
  const l2 = luminance([bgR, bgG, bgB]);

  return (Math.max(l1, l2) + RELATIVE_FLARE) / (Math.min(l1, l2) + RELATIVE_FLARE);
}

async function waitForTransitions(element: HTMLElement): Promise<void> {
  await Promise.allSettled(
    element
      .getAnimations()
      .filter((animation) => animation.effect?.getComputedTiming().endTime !== Infinity)
      .map(async (animation) => animation.finished)
  );
}

describe('Button in a real browser', () => {
  it('lays out with the panel styles and takes a mouse click', async () => {
    const onClick = vi.fn<() => void>();

    render(<Button onClick={onClick}>Go</Button>);

    const button = screen.getByRole('button', { name: 'Go' });

    // jsdom has no layout and reports zero sizes: a non-zero height proves the styles applied.
    expect(button.getBoundingClientRect().height).toBeGreaterThan(0);

    await userEvent.click(button);

    expect(onClick).toHaveBeenCalledOnce();
  });

  it('meets AA text contrast on a light-theme primary button and shortcut hint at rest and on hover', async () => {
    const root = document.documentElement;
    const hadDark = root.classList.contains('dark');
    root.classList.remove('dark');

    try {
      render(
        <div className='bg-popover p-4'>
          <Button size='sm'>
            Apply
            <ShortcutKbd
              shortcut={SHORTCUT.Apply}
              className='bg-transparent text-primary-foreground inset-ring-1 inset-ring-primary-foreground/35'
            />
          </Button>
        </div>
      );

      const button = screen.getByRole('button', { name: 'Apply' });
      const shortcut = screen.getByText(toShortcutLabel(SHORTCUT.Apply));

      const restBg = getComputedStyle(button).backgroundColor;
      const restFg = getComputedStyle(button).color;
      const restKbdFg = getComputedStyle(shortcut).color;

      expect(contrastRatio(restFg, restBg)).toBeGreaterThanOrEqual(WCAG_AA_TEXT);
      expect(contrastRatio(restKbdFg, restBg)).toBeGreaterThanOrEqual(WCAG_AA_TEXT);

      await userEvent.hover(button);
      await waitForTransitions(button);

      const hoverBg = getComputedStyle(button).backgroundColor;
      const hoverFg = getComputedStyle(button).color;
      const hoverKbdFg = getComputedStyle(shortcut).color;

      expect(hoverBg).not.toBe(restBg);
      expect(contrastRatio(hoverFg, hoverBg)).toBeGreaterThanOrEqual(WCAG_AA_TEXT);
      expect(contrastRatio(hoverKbdFg, hoverBg)).toBeGreaterThanOrEqual(WCAG_AA_TEXT);
    } finally {
      root.classList.toggle('dark', hadDark);
    }
  });
});
