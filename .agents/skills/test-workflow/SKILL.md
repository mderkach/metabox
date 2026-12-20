---
name: test-workflow
description: Guides choosing the right Testing Trophy level, writing, auditing, moving, or removing tests in Metabox across the frontend (Vitest, Vitest Browser Mode, Playwright) and Go daemon (`testing`, `httptest`, `synctest`, bench integration). Use for test strategy, coverage audits, deduplicating E2E into lower levels, or writing new tests.
---

# Test workflow

1. Read [`docs/Testing.md`](../../../docs/Testing.md) for the repository-wide Testing Trophy principles and the moving/removing protocol.
2. Read the project testing guide for the area you are touching:
   - Frontend (`apps/web`): [`apps/web/docs/guides/testing/README.md`](../../../apps/web/docs/guides/testing/README.md), then [`Unit.md`](../../../apps/web/docs/guides/testing/Unit.md) for Vitest (jsdom, browser, tooling) or [`E2E.md`](../../../apps/web/docs/guides/testing/E2E.md) for Playwright.
   - Daemon / generator (`apps/metaboxd`, `tools/schemagen`): [`apps/metaboxd/docs/guides/Testing.md`](../../../apps/metaboxd/docs/guides/Testing.md).
3. If the test touches frontend state, requests, or forms, also read the matching guide from `apps/web/AGENTS.md` (`StateManagement.md`, `Query.md`, `Form&Validation.md`).
4. Pick the fastest level that catches the risk:
   - Static checks (`tsc`, `oxlint`, `golangci-lint`) for types, lint, and boundary errors.
   - Unit tests for pure rules, parsing, adapters, schemas, and edge cases.
   - Integration tests (Vitest jsdom with MSW, Vitest `browser` project for real Chromium/Base UI/layout, Go `httptest` + real `config.Store` in `t.TempDir()`) for component, store, query, form, or handler wiring.
   - Playwright E2E only for cross-screen flows, router/draft lifecycles, or real daemon/sing-box behaviour that a lower level cannot catch.
5. When moving or removing a duplicate test:
   - List each risk and observable outcome the existing test covers (including roles, flags, errors, and untouched state on failure).
   - Confirm the lower-level replacement covers the same outcome and passes before deleting the upper-level duplicate. Where coverage loss cannot be ruled out by reading, temporarily break the behaviour locally, verify the replacement fails for the right reason, revert the break, and re-run green.
   - If the moved or removed test is referenced in [`docs/Verification.md`](../../../docs/Verification.md), update its row in the same change and run `make trace-check`.
6. When comparing test runs (before/after migration or speedups), record the exact command, executed case count, failures, skips (separately), and wall-clock time under the same revision, environment, worker count, and cache state. Never pass `--passWithNoTests`; an empty selection is an error.
