import { applyEdits, modify, parse } from 'jsonc-parser';

import { CONFIG_APPLY_NS } from '../src/features/Config/ConfigApply/i18n/ConfigApply.namespace.generated.ts';
import { E2E_TAG, expect, test, translate } from './fixtures/index.ts';

const CLASH_API = ['experimental', 'clash_api'];
const LOG_LEVEL = ['log', 'level'];
const DRAFT_LEVEL = 'debug';
const DRAFT_LOG_LINE = /"level"\s*:\s*"debug"/;
const CONFIG_ENDPOINT = '/api/config';

test(
  'a draft edit during Apply survives the daemon adding clash_api',
  { tag: E2E_TAG.Live },
  async ({ page, simpleRoutesPage, applyBar }) => {
    const { configText } = simpleRoutesPage;
    const added = applyBar.region.getByText(translate(CONFIG_APPLY_NS, 'clashApi.title'), { exact: true });
    const stale = applyBar.region.getByText(translate(CONFIG_APPLY_NS, 'stale.title'), { exact: true });

    await page.goto('/config/raw');
    await expect(configText).toHaveValue(/"clash_api"/);
    const original = await configText.inputValue();
    const withoutClashApi = applyEdits(original, modify(original, CLASH_API, undefined, {}));
    const duringApply = applyEdits(withoutClashApi, modify(withoutClashApi, LOG_LEVEL, DRAFT_LEVEL, {}));
    expect(duringApply).not.toBe(withoutClashApi);

    await test.step('submit the config without clash_api and wait for the daemon to add it', async () => {
      await configText.fill(withoutClashApi);
      await applyBar.apply();
      await applyBar.confirmDiff();

      await expect(applyBar.keepButton).toBeVisible();
      await expect(added).toBeVisible();
    });

    await test.step('keep editing the draft while the daemon waits for confirmation', async () => {
      await configText.fill(duringApply);

      await expect(configText).toHaveValue(duringApply);
      await expect(applyBar.keepButton).toBeVisible();
    });

    const reread = page.waitForResponse(
      (response) =>
        response.ok() && response.request().method() === 'GET' && new URL(response.url()).pathname === CONFIG_ENDPOINT
    );
    await applyBar.keep();

    try {
      await test.step('the reread device config includes the generated section and the draft keeps the later edit', async () => {
        await expect(applyBar.confirmed).toBeVisible();
        const device: unknown = parse(await (await reread).text());

        expect(device).toHaveProperty([...CLASH_API, 'external_controller'], expect.any(String));
        expect(device).not.toHaveProperty(LOG_LEVEL, DRAFT_LEVEL);
        await expect
          .poll(async (): Promise<unknown> => parse(await configText.inputValue()))
          .toHaveProperty(CLASH_API, expect.objectContaining({ external_controller: expect.any(String) }));
        await expect(configText).toHaveValue(DRAFT_LOG_LINE);
        await expect(stale).toBeHidden();
      });

      await test.step('after reopening the editor, the change summary contains only the remaining draft edit', async () => {
        await page.reload();

        await expect(configText).toHaveValue(DRAFT_LOG_LINE);
        await expect(stale).toBeHidden();
        await applyBar.apply();
        await expect(applyBar.nodeChanges.getByRole('listitem')).toHaveCount(1);
        await expect(applyBar.nodeChanges.getByRole('link', { name: LOG_LEVEL.join('.'), exact: true })).toBeVisible();

        await applyBar.showChangesText();
        await expect(applyBar.diff.getByRole('cell', { name: /\+\s*"level"\s*:\s*"debug"/ })).toBeVisible();
      });
    } finally {
      await test.step('restore the bench config for the other live scenarios', async () => {
        await page.goto('/config/raw');
        await expect(configText).toBeVisible();
        await configText.fill(original);
        await applyBar.apply();
        await applyBar.confirmDiff();
        await applyBar.keep();

        await expect(applyBar.confirmed).toBeVisible();
        await expect(applyBar.dirty).toBeHidden();
        await expect(configText).toHaveValue(original);
      });
    }
  }
);
