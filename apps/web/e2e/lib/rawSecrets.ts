import { expect, type Locator, type Page } from '@playwright/test';

import { SHARED_NS } from '../../src/shared/i18n/Shared.namespace.generated.ts';
import { translate } from './i18n.ts';

const REVEAL_TIMEOUT_MS = 2000;

/**
 * Clicks `Show secrets` in a raw JSON editor container when masked so E2E tests
 * that assert or edit unmasked JSON can proceed.
 */
export async function revealJsonSecrets(scope: Page | Locator, textarea?: Locator): Promise<void> {
  if (textarea !== undefined) {
    await expect(textarea).toBeVisible();
  }

  const showSecrets = scope.getByRole('button', {
    name: translate(SHARED_NS, 'jsonMask.showSecrets'),
    exact: true,
  });

  if (await showSecrets.isVisible()) {
    await showSecrets.click();
    if (textarea !== undefined) {
      await expect(textarea).not.toHaveAttribute('readonly', '', { timeout: REVEAL_TIMEOUT_MS });
    }
  }
}
