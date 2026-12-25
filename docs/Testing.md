# Testing principles

Shared by every project in the repository. How a project applies them with its own tools:

- daemon and schema generator: [`apps/metaboxd/docs/guides/Testing.md`](../apps/metaboxd/docs/guides/Testing.md);
- frontend: [`apps/web/docs/guides/testing/`](../apps/web/docs/guides/testing/README.md).

## What a test checks

We follow the **Testing Trophy**: put most effort into integration tests that verify real units working together across their public contracts, backed by strict static analysis at the base, focused unit tests for pure logic, and a small E2E layer for flows only a full stack can catch.

- **Lowest level that catches the risk.** Pick the fastest level that will fail if the defect happens: static checks (`tsc`, `oxlint`, `golangci-lint`) → unit tests → integration tests (Vitest jsdom with MSW, Vitest Browser Mode, Go `httptest` with real `config.Store`) → E2E (Playwright or bench integration).
- **Runner and environment do not define the test level.** A Vitest test rendering a page with real store, router, and MSW is an integration test; a Playwright test that only checks a single form's validation on mocks is doing unit/integration work at E2E cost.
- **Behaviour and contract, not implementation:** the API answer, the file on disk, what the user sees. The internal state of a unit is not a subject of a test.
- **A failure is checked together with what it must leave untouched:** the target file after a rejected write, the draft after a failed apply.
- **One behaviour has one test, at the lowest level that can show it broken.** Multiple tests for the same observable outcome are justified only when each catches a failure on its own boundary. No target ratios or test counts are mandated; coverage follows risk.
- **Test names and failure messages are in English** and read as a specification: `check failure leaves the file unchanged`.
- **A test that confirms a requirement of the PRD or of `openspec/specs/`** is linked from a row in [`Verification.md`](./Verification.md), not by an ID in the test. Renaming or moving such a test means editing its row; `make trace-check` names the row that broke.

## Moving and removing tests

When pushing a check down to a faster level or removing a duplicate:

- Write down the risk and observable outcome of the existing test. Confirm the replacement verifies the same outcome, including key roles, flags, errors, and state that must stay untouched.
- Run the replacement before deleting the upper-level test. When coverage loss cannot be ruled out by reading, reproduce the defect or temporarily break the behaviour locally, confirm the replacement fails for the right reason, revert the temporary break, and re-run green.
- Update any row in [`Verification.md`](./Verification.md) that pointed to the removed or renamed test and verify with `make trace-check`.
- Count tests by executed cases and report skipped tests separately. When comparing run times, keep revision, environment, worker count, and cache state identical. Do not weaken assertions to make a failing test pass, and never use `--passWithNoTests` (an empty selection is an error).

## Boundaries

- Only what the project does not own is replaced: network, external processes, the service manager, the clock, browser APIs the environment lacks. Our own logic is not mocked.
- A replacement is a plain fake next to the tests that use it, not a generated mock.
- A test uses the project's real constants, schemas and dictionaries, not their copies.

## Determinism

- Each test owns its state: a temporary directory, a query client, a browser context. Tests run in parallel only when they share nothing.
- A test does not wait real time: timers run on a fake clock. Real-time waits are only for real external processes, and they are bounded.
- No snapshots. A reference file is kept only for deterministic generated output, and it is updated by a command or flag, never by hand.
- A skip marks an environment the test cannot run in, such as a missing bench; it never hides a failure. Focused tests do not get into a commit.
