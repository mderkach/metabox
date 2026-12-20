import '@app/styles/index.css';
import { cleanup, configure } from '@testing-library/react';
import { afterEach } from 'vitest';

import { initTestI18n } from './i18n';

await initTestI18n();

// The default 1 s wait of findBy* and waitFor fails correct tests on a loaded machine.
configure({ asyncUtilTimeout: 10_000 });

// Vitest globals are off, so Testing Library does not register its own cleanup.
afterEach(cleanup);

// Files of the browser project share one origin, so a draft the panel stored in the localStorage
// of one file would open as a pending change in the next.
afterEach(() => {
  localStorage.clear();
});

// Chromium's subframe compositor crashes the test iframe when React runs View Transitions across
// hidden Activity trees; run the DOM update callback directly inside iframe test harnesses.
if (window.self !== window.top && typeof Document.prototype.startViewTransition === 'function') {
  Document.prototype.startViewTransition = function startSubframeViewTransition(
    callbackOptions?: ViewTransitionUpdateCallback | StartViewTransitionOptions
  ): ViewTransition {
    const callback = typeof callbackOptions === 'function' ? callbackOptions : callbackOptions?.update;
    const types = new Set<string>(typeof callbackOptions === 'object' ? (callbackOptions.types ?? []) : []);
    const updateCallbackDone = Promise.resolve().then(async () => {
      await callback?.();
    });

    return {
      finished: updateCallbackDone,
      ready: updateCallbackDone,
      updateCallbackDone,
      skipTransition() {},
      types,
    };
  };
}

declare module 'vitest/browser' {
  interface BrowserCommands {
    emulateMedia: (options: {
      forcedColors?: 'active' | 'none';
      reducedMotion?: 'reduce' | 'no-preference';
    }) => Promise<void>;
  }
}
