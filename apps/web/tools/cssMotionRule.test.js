import { fileURLToPath } from 'node:url';

import stylelint from 'stylelint';
import { describe, expect, it } from 'vitest';

const CONFIG_FILE = fileURLToPath(new URL('../stylelint.config.mjs', import.meta.url));

describe('CSS motion lint', () => {
  it.each([
    '.panel { transition: opacity 180ms cubic-bezier(0.16, 1, 0.3, 1), 120ms translate; }',
    '.panel { transition-property: opacity, transform; transition: none; }',
    '.panel { transition-property: opacity; transition-duration: var(--motion-enter); transition-timing-function: var(--ease); }',
    '@media (prefers-reduced-motion: reduce) { .panel { transition-duration: 0s, 0ms; } }',
    '@keyframes reveal { from, 20% { opacity: 0; animation-timing-function: ease; } to { translate: 0; } }',
    '.panel { width: 10rem; grid-template-rows: 1fr; box-shadow: 0 0 1rem gray; }',
  ])('accepts %s', async (code) => {
    const result = await stylelint.lint({ code, configFile: CONFIG_FILE });

    expect(result.errored).toBe(false);
  });

  it.each([
    ['.panel { transition: 180ms steps(2, start); }', 'defaults to all'],
    ['.panel { transition: opacity 180ms, 180ms ease; }', 'defaults to all'],
    ['.panel { transition: var(--motion); }', 'put variable durations or easing in separate declarations'],
    [
      '.panel { --motion: 180ms, width 200ms; transition: opacity var(--motion); }',
      'put variable durations or easing in separate declarations',
    ],
    ['.panel { transition-duration: 180ms; }', 'defaults to all'],
    ['.panel { transition: all 180ms; }', '"all"'],
    ['.panel { transition: opacity 180ms, ease-in 200ms GRID-TEMPLATE-ROWS; }', '"grid-template-rows"'],
    ['.panel { transition-property: transform, width; }', '"width"'],
    ['.panel { transition-property: var(--properties); }', 'var(--properties)'],
    ['.panel { transition-property: box-shadow; }', '"box-shadow"'],
    ['@keyframes expand { from, 20% { width: 0; } to { opacity: 1; } }', '"width"'],
    ['@-webkit-keyframes reflow { 70% { block-size: 100%; } }', '"block-size"'],
  ])('rejects %s', async (code, diagnostic) => {
    const result = await stylelint.lint({ code, configFile: CONFIG_FILE });

    expect(result.errored).toBe(true);
    expect(result.results.flatMap(({ warnings }) => warnings)).toEqual([
      expect.objectContaining({ rule: 'metabox/no-heavy-motion', text: expect.stringContaining(diagnostic) }),
    ]);
  });
});
