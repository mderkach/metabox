import { vi } from 'vitest';

const VIEWPORT_ATTRIBUTE = 'data-virtual-viewport';

/**
 * Stubs `clientHeight`/`offsetHeight` only on virtualizer scrollports and rows for jsdom
 * (`@tanstack/react-virtual`). Stubbing all elements breaks Base UI popup positioning.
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
