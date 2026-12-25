# ADR-0105. Run pure frontend logic tests in a Vitest Node project

- Status: Accepted
- Date: 2026-12-15
- Deciders: repository owner

## Context and problem statement

[ADR-0064](./ADR-0064-run-browser-tests-in-a-vitest-browser-project-next-to-jsdom.md) and [ADR-0072](./ADR-0072-test-lint-rules-with-oxlint-in-a-vitest-node-project.md) keep frontend and tooling tests in one Vitest configuration ([`apps/web/vite.config.ts`](../../apps/web/vite.config.ts)). Before this decision, every application test under `apps/web/src` (except `*.browser.test.{ts,tsx}` and `*.budget.test.{ts,tsx}`) ran in the `unit` inline project with `environment: 'jsdom'` and [`apps/web/src/test/setup.ts`](../../apps/web/src/test/setup.ts).

Repository facts and constraints on 2026-12-15:

- `apps/web/src` holds 105 `*.test.tsx` component suites and 114 `*.test.ts` suites (excluding three `*.budget.test.*` files). Of those 114 `*.test.ts` files, 99 test pure parsers, JSON with Comments (JSONC) byte edits, Zod schemas, adapters, Domain Name System (DNS) alignment planners, and Zustand state transitions without touching Document Object Model (DOM) globals, `renderHook`, or Mock Service Worker (`msw/node`).
- In a clean 6-worker baseline run (`pnpm --filter web exec vitest run --project unit --project budget --project tooling --maxWorkers=6`), the 233-file / 2,684-test suite took `56.62 s`, with `environment` (`21%`) and `setup` (`13%`) consuming `34%` of total execution time because every pure `*.test.ts` file booted a `jsdom` window, loaded `@testing-library/react`, `@testing-library/jest-dom`, `uplot` mocks, and started `msw/node` with all application handlers.
- Vitest `5.1.1` removed `environmentMatchGlobs`; environments are assigned per inline project in `test.projects`, and inline projects merge root `setupFiles`. A per-file `// @vitest-environment node` pragma inside the `unit` project would still execute `src/test/setup.ts`, which fails in Node because `Element` does not exist there.
- Existing `*.test.ts` filenames are referenced across [`docs/Verification.md`](../Verification.md) and accepted records such as [ADR-0060](./ADR-0060-edit-array-elements-as-text-ranges-instead-of-through-modify.md) and [ADR-0065](./ADR-0065-keep-the-draft-text-in-localstorage-and-clear-it-on-logout.md), so mass-renaming `*.test.ts` files would churn traceability links.
- Seven pure `*.test.ts` files exercise `i18next` translations indirectly through `parseJsonc`, `parseConfig`, Zod schema error formatters, and unit formatters, so pure logic tests still require synchronous dictionary initialization ([`apps/web/src/test/i18n.ts`](../../apps/web/src/test/i18n.ts)).
- [`apps/web/src/entities/Config/model/Config.store.ts`](../../apps/web/src/entities/Config/model/Config.store.ts) subscribes `writeStoredDraft` ([`apps/web/src/entities/Config/model/Config.storage.ts`](../../apps/web/src/entities/Config/model/Config.storage.ts)) at module load; in Node.js 24 `globalThis.localStorage` is `undefined` when `--localstorage-file` is not set.

In scope: separating pure `apps/web/src/**/*.test.ts` suites from `jsdom` and `msw/node` setup inside `apps/web/vite.config.ts` while preserving existing filenames, pre-push hooks, and continuous integration (CI) commands. Out of scope: moving `*.test.tsx` component suites, changing `budget` or `browser` project boundaries, or adding new dependencies.

## Decision drivers

- Cut `jsdom` and `msw/node` startup overhead for pure application logic tests without reducing coverage or worker isolation.
- Preserve existing `*.test.ts` paths so [`docs/Verification.md`](../Verification.md) and accepted architecture decision records remain valid without churn.
- Use standard Vitest 5 inline projects and `// @vitest-environment jsdom` pragmas rather than custom file suffixes or manual path lists in `vite.config.ts`.
- Keep `pnpm --filter web test`, `pnpm --filter web test:watch`, `make test`, `pre-push`, and the `web` CI job working with no extra commands or browser downloads.

## Considered options

1. **Add an inline `node` project in `apps/web/vite.config.ts` for `src/**/*.test.ts` with dictionary-only setup, and route `@vitest-environment jsdom` `*.test.ts` files to `unit` alongside `src/**/*.test.tsx`.**
   - _Description_: `vite.config.ts` scans the opening 256 bytes of `src/**/*.test.ts` (excluding `*.budget.test.ts` and `*.browser.test.ts`) for `@vitest-environment jsdom`. Unmarked `*.test.ts` files run in the `node` project (`environment: 'node'`, `setupFiles: './src/test/nodeSetup.ts'`, `groupOrder: 0`); `*.test.tsx` and pragma-marked `*.test.ts` files run in `unit` (`environment: 'jsdom'`, `setupFiles: './src/test/setup.ts'`, `groupOrder: 0`). `writeStoredDraft` returns silently when `globalThis.localStorage` is `undefined` while still catching `SecurityError` throws in restricted browser contexts.
   - _Advantages_: zero file renames; new `*.test.ts` files default automatically to fast Node execution; opting a non-JSX hook or browser-storage test into `jsdom` uses Vitest's standard `// @vitest-environment jsdom` header; cuts full-suite wall-clock time by `17.2%` (`56.62 s` → `46.88 s` at `--maxWorkers=6`) and runs all 99 pure logic suites (1,260 tests) in `7.67 s`.
   - _Drawbacks_: adds one inline project (`node`) to `test` and `test:watch` in `apps/web/package.json`; adding or removing `// @vitest-environment jsdom` during an already-running `test:watch` session requires restarting Vitest or touching `vite.config.ts` so the project file list refreshes.
   - **Chosen.**

2. **Rename the 15 DOM-dependent `*.test.ts` files to `*.dom.test.ts` (or `*.test.tsx`) and split strictly by filename glob.**
   - _Description_: `node` includes `src/**/*.test.ts` excluding `*.dom.test.ts`; `unit` includes `src/**/*.test.tsx` and `src/**/*.dom.test.ts`.
   - _Advantages_: static globs in `vite.config.ts` without reading file headers at startup.
   - _Drawbacks_: renames 15 tracked test files, requiring edits across `docs/Verification.md` and breaking historical paths in accepted ADRs ([ADR-0060](./ADR-0060-edit-array-elements-as-text-ranges-instead-of-through-modify.md), [ADR-0065](./ADR-0065-keep-the-draft-text-in-localstorage-and-clear-it-on-logout.md)); introduces a bespoke `.dom.test.ts` naming convention instead of Vitest's built-in environment directive.
   - **Rejected.**

3. **Keep a single `unit` project in `jsdom` for all `src/**/*.test.{ts,tsx}` files.**
   - _Description_: leave `apps/web/vite.config.ts` unchanged.
   - _Advantages_: one fewer Vitest project to document.
   - _Drawbacks_: pays `jsdom`, Testing Library, and `msw/node` setup cost on 99 pure logic files (1,260 tests) on every local run, pre-push hook, and CI job, directly worsening as more Playwright mocked checks migrate down to Vitest unit tests under the Testing Trophy.
   - **Rejected.**

## Decision outcome

- Define an inline `node` project in [`apps/web/vite.config.ts`](../../apps/web/vite.config.ts) with `environment: 'node'`, `isolate: false`, `setupFiles: './src/test/nodeSetup.ts'`, `testTimeout: 15_000`, and `sequence: { groupOrder: 0 }` (running in parallel before `budget`, alongside `tooling` and `unit`).
- Initialize only the synchronous test i18n dictionary in [`apps/web/src/test/nodeSetup.ts`](../../apps/web/src/test/nodeSetup.ts) via `initTestI18n()`, backed by a single preassembled `virtual:metabox-test-locales` bundle from [`apps/web/tools/i18nPlugin.ts`](../../apps/web/tools/i18nPlugin.ts). Do not load `jsdom`, Testing Library, `uplot`, or `msw/node` there.
- Route `src/**/*.test.ts` files (excluding `*.budget.test.ts` and `*.browser.test.ts`) to `node` by default. A `*.test.ts` file that requires browser globals (`window`, `document`, `localStorage`), `renderHook`, or relative-URL requests through `msw/node` declares `// @vitest-environment jsdom` in its opening lines, which routes it to `unit` (`jsdom` + `src/test/setup.ts`) alongside `src/**/*.test.tsx`.
- In [`apps/web/src/entities/Config/model/Config.storage.ts`](../../apps/web/src/entities/Config/model/Config.storage.ts), return without warning in `writeStoredDraft` when `globalThis.localStorage` is `undefined`, while preserving `try / catch` around property access and `setItem` / `removeItem` for restricted browser storage.
- Include `--project node` alongside `--project unit --project budget --project tooling` in `test` and `test:watch` of [`apps/web/package.json`](../../apps/web/package.json).

## Consequences

### Positive

- Full Vitest verification (`pnpm --filter web test` at `--maxWorkers=6`) drops from `56.62 s` to `46.88 s`, with `environment` overhead falling from `21%` to `13%`.
- Targeted runs of pure logic (`pnpm --filter web exec vitest run --project node`) execute 99 files / 1,260 tests in under 8 seconds, and unintentional DOM coupling in pure `model` / `schema` / `adapter` modules fails immediately instead of passing silently under `jsdom`.
- Existing test filenames and traceability links remain unchanged.

### Negative

- Developers writing a non-JSX `.test.ts` file that uses `renderHook`, browser storage, or `msw/node` with relative URLs must add `// @vitest-environment jsdom` (or use `.test.tsx` when rendering React elements).
- Toggling `// @vitest-environment jsdom` while `vitest` watch mode is already running requires restarting watch mode so `vite.config.ts` recomputes project membership.

### Neutral or deferred

- `budget`, `tooling`, and `browser` projects keep their existing responsibilities and execution order.

## Compatibility, migration and rollback

No product runtime behaviour, persisted storage schema, or HTTP contract changes. Rollback removes the `node` project and `findJsdomTsTests` from [`apps/web/vite.config.ts`](../../apps/web/vite.config.ts), deletes [`apps/web/src/test/nodeSetup.ts`](../../apps/web/src/test/nodeSetup.ts), drops `--project node` from [`apps/web/package.json`](../../apps/web/package.json), and removes the `// @vitest-environment jsdom` headers.

## Validation

- `pnpm --filter web exec vitest run --project node` runs all unmarked `src/**/*.test.ts` files in Node and passes without `jsdom` or `msw/node`.
- `pnpm --filter web test` runs `node`, `unit`, `budget`, and `tooling` (with `budget` isolated in `groupOrder: 1`) and passes all suites.
- `pnpm --filter web exec tsc -b` and `pnpm lint` pass across [`apps/web/vite.config.ts`](../../apps/web/vite.config.ts), [`apps/web/src/test/nodeSetup.ts`](../../apps/web/src/test/nodeSetup.ts), and [`apps/web/src/entities/Config/model/Config.storage.ts`](../../apps/web/src/entities/Config/model/Config.storage.ts).
- [`apps/web/docs/guides/testing/README.md`](../../apps/web/docs/guides/testing/README.md) and [`apps/web/docs/guides/testing/Unit.md`](../../apps/web/docs/guides/testing/Unit.md) document the `node` and `unit` split.

## Links

- [ADR-0045](./ADR-0045-split-document-and-server-state-and-keep-a-folder-per-project.md): frontend test levels
- [ADR-0064](./ADR-0064-run-browser-tests-in-a-vitest-browser-project-next-to-jsdom.md): Vitest inline projects in `apps/web/vite.config.ts`
- [ADR-0072](./ADR-0072-test-lint-rules-with-oxlint-in-a-vitest-node-project.md): `tooling` Node project
- [Frontend testing index](../../apps/web/docs/guides/testing/README.md) and [Unit testing guide](../../apps/web/docs/guides/testing/Unit.md)
- [`apps/web/vite.config.ts`](../../apps/web/vite.config.ts), [`apps/web/package.json`](../../apps/web/package.json), [`apps/web/src/test/nodeSetup.ts`](../../apps/web/src/test/nodeSetup.ts), [`apps/web/src/entities/Config/model/Config.storage.ts`](../../apps/web/src/entities/Config/model/Config.storage.ts)
- Vitest projects guide: <https://vitest.dev/guide/projects.html>
