import { applyEdits, findNodeAtLocation, getNodeValue, modify, parseTree } from 'jsonc-parser';

import { CONFIG_APPLY_NS } from '../src/features/Config/ConfigApply/i18n/ConfigApply.namespace.generated.ts';
import { E2E_TAG, expect, test, translate } from './fixtures/index.ts';

const CLASH_API = ['experimental', 'clash_api'];
const LOG_EDIT = { path: ['log', 'level'], value: 'debug', addedLine: /\+\s*"level"\s*:\s*"debug"/ };
const CLASH_EDIT = {
  path: [...CLASH_API, 'default_mode'],
  value: 'global',
  addedLine: /^\+.*"default_mode"\s*:\s*"global"/,
};
const CONFIG_ENDPOINT = '/api/config';

function readValue(text: string, path: string[]): unknown {
  const root = parseTree(text);
  const node = root === undefined ? undefined : findNodeAtLocation(root, path);
  return node === undefined ? undefined : getNodeValue(node);
}

function editValue(text: string, path: string[], value: string | undefined): string {
  return applyEdits(text, modify(text, path, value, {}));
}

for (const { name, edit } of [
  { name: 'a log edit kept during Apply is the only change in the text diff', edit: LOG_EDIT },
  { name: 'the generated clash_api leaves no draft without a later edit', edit: null },
  { name: 'a clash_api field edited during Apply survives and appears in the diff', edit: CLASH_EDIT },
]) {
  test(name, { tag: E2E_TAG.Live }, async ({ page, simpleRoutesPage, applyBar }) => {
    const { configText } = simpleRoutesPage;
    const added = applyBar.region.getByText(translate(CONFIG_APPLY_NS, 'clashApi.title'), { exact: true });
    const stale = applyBar.region.getByText(translate(CONFIG_APPLY_NS, 'stale.title'), { exact: true });

    await page.goto('/config/raw');
    await simpleRoutesPage.revealRawSecrets();
    await expect(configText).toHaveValue(/"clash_api"/);
    const original = await configText.inputValue();
    const submitted = editValue(original, CLASH_API, undefined);
    expect(readValue(submitted, CLASH_API)).toBeUndefined();

    await test.step('submit the config without clash_api and wait for the daemon to add it', async () => {
      await configText.fill(submitted);
      await applyBar.apply();
      await applyBar.confirmDiff();

      await expect(applyBar.keepButton).toBeVisible();
      await expect(added).toBeVisible();
    });

    if (edit !== null) {
      await test.step('edit the draft while the daemon waits for confirmation', async () => {
        const duringApply = editValue(submitted, edit.path, edit.value);
        expect(readValue(duringApply, edit.path)).toBe(edit.value);
        await configText.fill(duringApply);
        await expect(applyBar.keepButton).toBeVisible();
      });
    }

    const reread = page.waitForResponse(
      (response) =>
        response.ok() && response.request().method() === 'GET' && new URL(response.url()).pathname === CONFIG_ENDPOINT
    );
    await applyBar.keep();

    try {
      await expect(applyBar.confirmed).toBeVisible();
      const device = await (await reread).text();
      const controllerPath = [...CLASH_API, 'external_controller'];
      const secretPath = [...CLASH_API, 'secret'];
      const controller = readValue(device, controllerPath);
      const secret = readValue(device, secretPath);

      expect(controller).toEqual(expect.any(String));
      expect(typeof secret).toBe('string');
      if (edit !== null) expect(readValue(device, edit.path)).not.toBe(edit.value);

      await test.step('compare the reread device text with the rebased draft', async () => {
        if (edit !== CLASH_EDIT) {
          const expected = edit === null ? device : editValue(device, edit.path, edit.value);

          await expect
            .poll(
              async () => {
                await simpleRoutesPage.revealRawSecrets();
                return (await configText.inputValue()) === expected;
              },
              {
                message: 'The editor text matches the device text with only the pending edit applied',
              }
            )
            .toBe(true);
        } else {
          await expect
            .poll(async () => {
              await simpleRoutesPage.revealRawSecrets();
              return readValue(await configText.inputValue(), edit.path);
            })
            .toBe(edit.value);
          await simpleRoutesPage.revealRawSecrets();
          const draft = await configText.inputValue();

          expect(readValue(draft, controllerPath)).toBe(controller);
          expect(readValue(draft, secretPath) === secret).toBe(true);
        }
        await expect(stale).toBeHidden();
      });

      await test.step('reopen the editor and check the pending changes', async () => {
        await page.reload();
        await simpleRoutesPage.revealRawSecrets();
        await expect(stale).toBeHidden();

        if (edit === null) {
          await expect
            .poll(async () => {
              await simpleRoutesPage.revealRawSecrets();
              return (await configText.inputValue()) === device;
            })
            .toBe(true);
          await expect(applyBar.dirty).toBeHidden();
          return;
        }

        await expect
          .poll(async () => {
            await simpleRoutesPage.revealRawSecrets();
            return readValue(await configText.inputValue(), edit.path);
          })
          .toBe(edit.value);
        await applyBar.apply();
        await expect(applyBar.nodeChanges.getByRole('listitem')).toHaveCount(1);
        await expect(applyBar.nodeChanges.getByRole('link', { name: edit.path.join('.'), exact: true })).toBeVisible();

        await applyBar.showChangesText();
        if (edit === LOG_EDIT) {
          await expect(applyBar.diff.getByRole('cell', { name: /^[+−]\s/ })).toHaveText([
            /^−\s*"level"/,
            edit.addedLine,
          ]);
        } else {
          await expect(applyBar.diff.getByRole('cell', { name: edit.addedLine })).toBeVisible();
        }
      });
    } finally {
      await test.step('restore the bench config for the other live scenarios', async () => {
        await page.goto('/config/raw');
        await simpleRoutesPage.revealRawSecrets();
        await configText.fill(original);
        await applyBar.apply();
        await applyBar.confirmDiff();
        await applyBar.keep();

        await expect(applyBar.confirmed).toBeVisible();
        await expect(applyBar.dirty).toBeHidden();
        await expect
          .poll(async () => {
            await simpleRoutesPage.revealRawSecrets();
            return (await configText.inputValue()) === original;
          })
          .toBe(true);
      });
    }
  });
}
