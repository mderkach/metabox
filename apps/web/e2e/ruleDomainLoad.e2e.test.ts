import { E2E_TAG, expect, test } from './fixtures/index.ts';

const CONNECTIONS = 5000;
const MAX_DELAY_MS = 100;
const SUGGESTION_LIMIT = 50;
const MIN_OVERLAPPING_SNAPSHOTS = 3;
const TEST_TIMEOUT_MS = 45_000;
const LOAD = { connections: CONNECTIONS, rules: 500, frames: 30 };

const RECORD_INPUT = `(() => {
  const delays = [];
  globalThis.ruleInputDelays = delays;
  document.addEventListener('beforeinput', (event) => {
    if (event.target.name !== 'conditions.domain_suffix') return;
    const start = performance.now();
    requestAnimationFrame(() => delays.push(performance.now() - start));
  });
})()`;

test(
  'keeps rule domain input responsive during 5000 live connections',
  { tag: E2E_TAG.Load },
  async ({ page, configPage, connectionLoad }) => {
    test.setTimeout(TEST_TIMEOUT_MS);
    await connectionLoad.install(LOAD);
    await page.addInitScript({ content: RECORD_INPUT });
    await page.goto('/config?rule=16');

    const field = configPage.conditionField('domain_suffix');
    const suggestions = configPage.conditionSuggestions('domain_suffix');
    await field.click();
    await expect(suggestions.getByRole('option')).toHaveCount(SUGGESTION_LIMIT);

    const word = 'example';
    const passes = 5;
    const cost = await connectionLoad.measure(async () => {
      for (let pass = 0; pass < passes; pass += 1) {
        await field.fill('');
        await field.pressSequentially(word, { delay: 70 });
        await expect(field).toHaveValue(word);
        await expect(suggestions.getByRole('option').first()).toContainText(word);
      }
    });

    const delays = await page.evaluate<number[]>('globalThis.ruleInputDelays');
    const worstInput = Math.round(Math.max(...delays));

    console.log(
      `[RULE DOMAIN INPUT] ${String(delays.length)} events, max ${String(worstInput)} ms to next animation frame, ${String(cost.frames)} snapshots, longest reported task ${String(cost.longest)} ms`
    );
    expect(delays.length).toBeGreaterThanOrEqual(word.length * passes);
    expect(cost.frames).toBeGreaterThanOrEqual(MIN_OVERLAPPING_SNAPSHOTS);
    expect(cost.longest).toBeLessThan(MAX_DELAY_MS);
    expect(worstInput).toBeLessThan(MAX_DELAY_MS);
  }
);
