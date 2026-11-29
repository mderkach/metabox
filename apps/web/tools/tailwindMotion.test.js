import { readFileSync } from 'node:fs';
import path from 'node:path';

import tailwind from 'eslint-plugin-better-tailwindcss';
import { RuleTester } from 'oxlint/plugins-dev';
import { describe, it } from 'vitest';

RuleTester.describe = describe;
RuleTester.it = it;

const config = JSON.parse(readFileSync(new URL('../.oxlintrc.json', import.meta.url), 'utf8'));
const ruleName = 'tailwind/no-restricted-classes';
const rule = tailwind.rules['no-restricted-classes'];
const tokenOptions = config.overrides.find((entry) => entry.files.includes('src/shared/ui/styles.ts')).rules[ruleName];
const tester = new RuleTester({
  settings: { 'better-tailwindcss': { cwd: path.resolve(import.meta.dirname, '..') } },
});

function component(className) {
  return {
    filename: 'motion.tsx',
    code: `const element = <div className='${className}' />;`,
    options: config.rules[ruleName].slice(1),
  };
}

function styleToken(className) {
  return {
    filename: 'styles.ts',
    code: `export const MOTION = '${className}';`,
    options: tokenOptions.slice(1),
  };
}

const motionDiagnostic = /List safe transition properties explicitly/;

tester.run('motion in JSX class names', rule, {
  valid: [
    component('transition-none sm:transition-transform motion-safe:transition-opacity'),
    component('transition-[opacity,translate] focus-visible:transition-[transform,opacity]!'),
    component('grid-rows-[1fr] transition-colors [transition-property:color,_opacity]'),
    component('opacity-100 hover:bg-black [@media(hover:hover)]:transition-[translate,color]'),
  ],
  invalid: [
    'transition-all',
    'motion-safe:transition',
    'sm:motion-safe:transition-all!',
    'transition-shadow',
    'transition-[width]',
    'data-[open=true]:transition-[grid-template-rows,opacity]',
    'transition-[opacity,_min-inline-size]',
    'motion-safe:[transition-property:opacity,grid-template-columns]',
    '[transition:160ms_margin-top_ease]',
    'transition-[all]',
    'transition-[filter,opacity]',
    'transition-(--motion-properties)',
    '[transition-property:var(--motion-properties)]',
  ].map((className) => ({ ...component(className), errors: [{ message: motionDiagnostic }] })),
});

tester.run('motion in shared style tokens', rule, {
  valid: [styleToken('transition-[opacity,translate]')],
  invalid: [{ ...styleToken('motion-safe:transition-[flex-basis,opacity]'), errors: [{ message: motionDiagnostic }] }],
});
