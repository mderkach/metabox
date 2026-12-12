import type { Page } from '@playwright/test';

import { CONFIG_APPLY_NS } from '../src/features/Config/ConfigApply/i18n/ConfigApply.namespace.generated.ts';
import { CONFIG_NODE_ADD_NS } from '../src/features/Config/ConfigNodeAdd/i18n/ConfigNodeAdd.namespace.generated.ts';
import { SECTION_NS } from '../src/pages/Section/i18n/Section.namespace.generated.ts';
import { SHARED_NS } from '../src/shared/i18n/Shared.namespace.generated.ts';
import { CONFIG_RAW_EDITOR_NS } from '../src/widgets/Config/ConfigRawEditor/i18n/ConfigRawEditor.namespace.generated.ts';
import { E2E_TAG, expect, test, translate } from './fixtures/index.ts';
import { revealJsonSecrets } from './lib/rawSecrets.ts';

async function overrideMockWorker(page: Page, snippet: string) {
  await page.route(
    (url) => url.pathname === '/mocks/browser.ts',
    async (route) => {
      const response = await route.fetch();
      await route.fulfill({ response, body: `${await response.text()}\n${snippet}` });
    }
  );
}

test(
  'form rejects a conflicting shared-cache tag and recovers without losing entered values',
  { tag: E2E_TAG.Mock },
  async ({ page, sectionPage, applyBar }) => {
    await sectionPage.goto('providers');

    await page.getByRole('button', { name: translate(SECTION_NS, 'add.open') }).click();
    const panel = page.getByRole('complementary', { name: translate(SECTION_NS, 'add.title') });

    await panel.getByRole('combobox', { name: translate(CONFIG_NODE_ADD_NS, 'field.type.label') }).click();
    await page.getByRole('option', { name: 'remote', exact: true }).click();

    const tag = panel.getByRole('textbox', { name: translate(CONFIG_NODE_ADD_NS, 'field.tag.label') });
    await tag.fill('gemini');
    await panel.getByRole('button', { name: translate(CONFIG_NODE_ADD_NS, 'submit') }).click();

    await expect(panel.getByRole('alert')).toHaveText(translate(CONFIG_NODE_ADD_NS, 'error.tagTaken'));
    await expect(tag).toHaveValue('gemini');
    await expect(tag).toHaveAttribute('aria-invalid', 'true');
    await expect(applyBar.dirty).toBeHidden();

    await tag.fill('sub-unique');
    await panel.getByRole('button', { name: translate(CONFIG_NODE_ADD_NS, 'submit') }).click();

    await expect(applyBar.dirty).toBeVisible();
  }
);

test(
  'raw JSON Apply rejection shows localized cache_tag_conflict details and preserves the draft',
  { tag: E2E_TAG.Mock },
  async ({ page, applyBar }) => {
    await overrideMockWorker(
      page,
      `
        worker.use(
          http.post('/api/apply', () =>
            HttpResponse.json(
              {
                code: 'cache_tag_conflict',
                message: 'fallback',
                details: { tag: 'gemini', first: 'rule_set', second: 'warp_endpoint' },
              },
              { status: 422 }
            )
          )
        );
      `
    );

    await page.goto('/config/raw');

    const editor = page.getByRole('textbox', { name: translate(CONFIG_RAW_EDITOR_NS, 'editor.label') });
    await revealJsonSecrets(page, editor);
    const before = await editor.inputValue();
    const edited = `// cache conflict test\n${before}`;
    await editor.fill(edited);

    await expect(applyBar.dirty).toBeVisible();
    await applyBar.apply();
    await applyBar.confirmDiff();

    const expected = translate(SHARED_NS, 'failure.cache_tag_conflict_detail', {
      tag: 'gemini',
      first: translate(SHARED_NS, 'failure.cache_writer.rule_set'),
      second: translate(SHARED_NS, 'failure.cache_writer.warp_endpoint'),
    });

    await expect(page.getByText(expected)).toBeVisible();
    await expect(applyBar.confirmPrompt).toBeHidden();
    await expect(applyBar.dirty).toBeVisible();
    await expect(editor).toHaveValue(edited);
  }
);

test(
  'version restore rejection shows localized cache_tag_conflict details without opening a transaction',
  { tag: E2E_TAG.Mock },
  async ({ page, configPage, applyBar }) => {
    await overrideMockWorker(
      page,
      `
        worker.use(
          http.post('/api/config/versions/:id/restore', () =>
            HttpResponse.json(
              {
                code: 'cache_tag_conflict',
                message: 'fallback',
                details: { tag: 'edge', first: 'warp_endpoint', second: 'masque_outbound' },
              },
              { status: 422 }
            )
          )
        );
      `
    );

    await configPage.goto();

    await page.getByRole('button', { name: translate(CONFIG_APPLY_NS, 'history.open') }).click();
    const dialog = page.getByRole('dialog', { name: translate(CONFIG_APPLY_NS, 'history.title') });
    await dialog
      .getByRole('button', { name: translate(CONFIG_APPLY_NS, 'history.restore') })
      .first()
      .click();

    const expected = translate(SHARED_NS, 'failure.cache_tag_conflict_detail', {
      tag: 'edge',
      first: translate(SHARED_NS, 'failure.cache_writer.warp_endpoint'),
      second: translate(SHARED_NS, 'failure.cache_writer.masque_outbound'),
    });

    await expect(page.getByText(expected)).toBeVisible();
    await expect(applyBar.confirmPrompt).toBeHidden();
  }
);
