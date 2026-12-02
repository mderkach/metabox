import { render, screen } from '@testing-library/react';
import { describe, expect, it } from 'vitest';
import { page } from 'vitest/browser';

import { ProxyGroupBehavior } from '../ui/ProxyGroupBehavior';

const MAX_LINE_LENGTH_CHARS = 80;
const LINE_BREAK_THRESHOLD_PX = 4;

function maxRenderedLineChars(element: HTMLElement): { lines: number; maxChars: number } {
  const lines: number[] = [];
  let currentTop: number | null = null;
  let currentCount = 0;
  const walker = document.createTreeWalker(element, NodeFilter.SHOW_TEXT);
  let node = walker.nextNode();

  while (node !== null) {
    const content = node.textContent ?? '';

    for (let index = 0; index < content.length; index += 1) {
      const range = document.createRange();
      range.setStart(node, index);
      range.setEnd(node, index + 1);
      const rect = range.getBoundingClientRect();

      if (rect.width === 0 && rect.height === 0) {
        continue;
      }

      if (currentTop === null || Math.abs(rect.top - currentTop) > LINE_BREAK_THRESHOLD_PX) {
        if (currentCount > 0) {
          lines.push(currentCount);
        }
        currentTop = rect.top;
        currentCount = 1;
      } else {
        currentCount += 1;
      }
    }

    node = walker.nextNode();
  }

  if (currentCount > 0) {
    lines.push(currentCount);
  }

  return { lines: lines.length, maxChars: Math.max(0, ...lines) };
}

describe('ProxyGroupBehavior in a real browser', () => {
  it('wraps group behavior hints within 80 characters per line at 1280 px', async () => {
    await page.viewport(1280, 800);

    render(
      <div className='grid w-full grid-cols-[minmax(0,1fr)_auto] px-6'>
        <ProxyGroupBehavior
          behaviorType='URLTest'
          runtimeType='URLTest'
          differsFromRuntime={false}
          interval='1m'
          tolerance={50}
        />
      </div>
    );

    const paragraph = screen.getByText(
      (_content, element) =>
        element?.tagName === 'P' && /Ядро само выбирает доступного участника по задержке\./.test(element.textContent)
    );

    const { lines, maxChars } = maxRenderedLineChars(paragraph);

    expect(lines).toBeGreaterThan(1);
    expect(maxChars).toBeLessThanOrEqual(MAX_LINE_LENGTH_CHARS);
  });
});
