# Frontend testing

The panel is tested on three levels, and the build tooling has tests of its own. This page decides which level a check belongs to; each guide below covers its tools and how to write tests with them.

| Level                        | Runner                                              | Files                                                              | Runs                                                   | Guide                              |
| ---------------------------- | --------------------------------------------------- | ------------------------------------------------------------------ | ------------------------------------------------------ | ---------------------------------- |
| Pure application logic, Node | Vitest, project `node`                              | `src/**/__tests__/*.test.ts` (without `@vitest-environment jsdom`) | `pnpm --filter web test`, pre-push, CI job `web`       | [Unit.md](./Unit.md)               |
| Component and DOM, jsdom     | Vitest + Testing Library, projects `unit`, `budget` | `src/**/__tests__/*.test.tsx`, `@vitest-environment jsdom` `*.ts`  | `pnpm --filter web test`, pre-push, CI job `web`       | [Unit.md](./Unit.md)               |
| Component in a real browser  | Vitest, project `browser`, Chromium                 | `src/**/__tests__/*.browser.test.tsx`                              | `pnpm --filter web test:browser`, CI job `web-browser` | [Unit.md](./Unit.md#browser-tests) |
| End-to-end scenario          | Playwright Test, Chromium                           | `e2e/*.e2e.test.ts`                                                | `pnpm --filter web test:e2e`, CI job `web-browser`     | [E2E.md](./E2E.md)                 |
| Lint rules and build tooling | Vitest, project `tooling`, Node                     | `tools/**/*.test.{js,ts}`                                          | `pnpm --filter web test`, pre-push, CI job `web`       | [Unit.md](./Unit.md#tooling-rules) |

The principles shared with the daemon are in [`docs/Testing.md`](../../../../../docs/Testing.md); the guides here are how the panel applies them. Decisions behind the levels: [ADR-0064](../../../../../docs/adr/ADR-0064-run-browser-tests-in-a-vitest-browser-project-next-to-jsdom.md) for the browser project, [ADR-0075](../../../../../docs/adr/ADR-0075-run-end-to-end-scenarios-with-playwright-test-on-the-mock-stand-and-the-live-daemon.md) for e2e, [ADR-0105](../../../../../docs/adr/ADR-0105-run-pure-frontend-logic-tests-in-a-vitest-node-project.md) for the Node logic project.

## Choosing a level

We apply the **Testing Trophy** ([`docs/Testing.md`](../../../../../docs/Testing.md#what-a-test-checks)): pick the fastest level that catches the risk, and put most UI confidence in integration tests (Vitest jsdom with MSW, or Vitest `browser` when real Chromium is required) rather than mocked Playwright E2E.

| Risk                                                                                                          | Check                                                                                                       |
| ------------------------------------------------------------------------------------------------------------- | ----------------------------------------------------------------------------------------------------------- |
| Incompatible types, lint, FSD boundaries, a11y markup rules                                                   | `tsc -b`, `oxlint`, `stylelint`                                                                             |
| Pure rule, parser, schema, adapter, calculation, edge cases                                                   | Vitest unit test in `node` (`*.test.ts`, one case per meaningful condition)                                 |
| Wiring between UI, form, store, query cache, and HTTP contract                                                | Vitest integration test in `unit` (jsdom + MSW): keep real slices under test, mock only external boundaries |
| Real browser behaviour: Base UI popups/dropdowns, pointer/focus, layout/sizes, computed styles, axe-core WCAG | Vitest `browser` project (`*.browser.test.tsx`, Chromium + MSW)                                             |
| Cross-screen user flow, router/draft/Apply lifecycle, or live daemon / `sing-box` behaviour                   | Playwright E2E ([E2E.md](./E2E.md))                                                                         |

- **jsdom** is the default for components and feature integration: component states and texts, form behaviour and validation, dialog closing (cross, Esc, backdrop), input parsing, stores, schemas, query hooks, mocked network answers.
- **The browser project** is for anything jsdom cannot reproduce faithfully: Base UI dropdowns and other pointer interactions, responsive layout and overflow, computed styles, keyboard focus geometry, and axe-core accessibility checks.
- **An e2e scenario** is reserved for user flows that cross screens, the draft and Apply cycle, or the router when no component or browser integration test can show them broken (e.g. editing a rule and applying it, rollback after missed confirmation, a route transition that preserves or warns on a draft, live bench verification).

A check that moves down a level is removed from the level above following the [moving and removing protocol](../../../../../docs/Testing.md#moving-and-removing-tests), so one behaviour has one test.

A change visible in the panel is also gone through in a browser before the PR, by an e2e scenario or by hand: the rule is in [`apps/web/AGENTS.md`](../../../AGENTS.md).
