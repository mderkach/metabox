import { vi } from 'vitest';

const VIEWPORT_ATTRIBUTE = 'data-virtual-viewport';

/**
 * Sizes for virtualized lists.
 *
 * jsdom does not lay out elements, so `clientHeight` and `offsetHeight` are always zero, while
 * `@tanstack/react-virtual` measures the scroll window via `clientHeight`/`clientWidth` and rows
 * via `offsetHeight`/`offsetWidth`, rendering zero rows without a height. The stand-in sets the
 * window and row sizes so the test checks list behavior, not an empty DOM.
 *
 * Sizes go only to the scroll window and rows: stubbing the height of all
 * elements indiscriminately breaks Base UI popup positioning — they consider
 * themselves not fitting and do not render content.
 */
export function mockVirtualSizes({ viewport = 600, row = 52 }: { viewport?: number; row?: number } = {}): void {
  vi.spyOn(HTMLElement.prototype, 'clientHeight', 'get').mockImplementation(function (this: HTMLElement) {
    return this.hasAttribute(VIEWPORT_ATTRIBUTE) ? viewport : 0;
  });

  vi.spyOn(HTMLElement.prototype, 'clientWidth', 'get').mockImplementation(function (this: HTMLElement) {
    return this.hasAttribute(VIEWPORT_ATTRIBUTE) ? 1200 : 0;
  });

  vi.spyOn(HTMLElement.prototype, 'offsetHeight', 'get').mockImplementation(function (this: HTMLElement) {
    if (this.hasAttribute('data-index')) {
      return row;
    }

    return this.hasAttribute(VIEWPORT_ATTRIBUTE) ? viewport : 0;
  });

  vi.spyOn(HTMLElement.prototype, 'offsetWidth', 'get').mockImplementation(function (this: HTMLElement) {
    return this.hasAttribute('data-index') || this.hasAttribute(VIEWPORT_ATTRIBUTE) ? 1200 : 0;
  });
}
