# Measuring performance

How to check a performance claim about the panel. The thresholds are in `openspec/specs/non-functional/spec.md`, NFR-2 (responsiveness under load): up to 5000 live connections and 500 rules, no main thread block longer than 100 ms.

Use [React best practices](../../../../.agents/skills/vercel-react-best-practices/SKILL.md) for optimization candidates (read only the applicable `rules/*.md` files — skip Next.js, RSC and Server Action rules because `apps/web` is a Vite SPA, do not read the full compiled `AGENTS.md`, and keep Metabox's barrel Public API rules from [Architecture&Style.md](./Architecture&Style.md#public-api)) and apply the measurement procedure below. For a source-level guard, use [frontend-lint](../../../../.agents/skills/frontend-lint/SKILL.md).

## Measure before naming a cause

A cause is named after a measurement, not from reading the code. A report separates what a measurement confirmed from what it did not.

- A trace: the `chrome-devtools` MCP, with `cpuThrottlingRate: 4`. On a developer machine the headroom hides a block that a weak laptop or phone hits.
- Per-action component render scope: `pnpm --filter web measure:renders` on the deterministic mock stand (`METABOX_RENDER_PROBE=1`).
- Interactive React tree and owner-stack inspection in Chrome: `METABOX_REACT_MCP=1 METABOX_MOCK=all pnpm --filter web dev` with the `chrome-devtools` MCP (`--categoryExperimentalThirdParty=true`).
- Visual overlay and session render counters: react-scan, `METABOX_SCAN=1` on the dev server ([ADR-0025](../../../../docs/adr/ADR-0025-keep-react-scan-as-a-dev-only-entry.md)).
- The cost of one function: a microbenchmark in the page console, for example calling `ConnectionStore.getState().apply(frame)` directly.

## Measuring which components run per user action

Development render probes and production latency traces answer different questions and never run in the same session:

- `METABOX_RENDER_PROBE=1`, `METABOX_REACT_MCP=1` and `METABOX_SCAN=1` are mutually exclusive `apply: 'serve'` entries. Enabling more than one fails at startup (`assertExclusiveDevProbes`) and in the page (`assertDevProbeHookSlot`) so DevTools hooks cannot double-wrap or collide. None of them is referenced from `src/` or `index.html`, and none enters `pnpm --filter web build`.
- Development React runs under `<StrictMode>`, which invokes each rendering function component twice per render pass, and probe hooks add CPU overhead. Never read milliseconds from a probed development run against the 100 ms responsiveness budget; time interactions separately on `METABOX_REACT=production` (`METABOX_E2E_STAND=load`) with all three probe flags off.

### Reproducible mock-stand command

```bash
pnpm --filter web measure:renders                       # all initial scenario groups on deterministic mock fixtures
pnpm --filter web measure:renders --scenario proxy-norm # filter by group (controls, proxy-norm, node-form, list-search, raw-json) or action id
pnpm --filter web measure:renders --verify-react-mcp    # also verify Chrome discovery of react-devtools-cdt-mcp tools
pnpm --filter web measure:renders --smoke               # verify clean boundary check plus deliberate unrelated-render failure
pnpm --filter web measure:renders --out /tmp/renders.json
```

Each action record captures:

- **Context and verification:** active route before and after (search keys only, never raw query values), target role and accessible name, verified precondition, stream state (`live`, `paused`, `unsubscribed`), observed value-length or focus effect, capture-phase focus transitions (including `<form>` to portal exits that a synthetic `element.click()` misses) and sanitized `ConfigDocumentStore` draft transitions (`clean->dirty`, `dirty->dirty`, `dirty->clean`). Missing, ambiguous, hidden, disabled or ineffective targets fail the run.
- **Three distinct runtime signals:**
  1. `functionCalls` — direct component body invocations (`rawCalls` and `<StrictMode>`-normalized `normalizedPasses`), keyed by module path and component name;
  2. `commits` — React commits and composite fibers that performed work in that commit (`committedRenders` and `uniqueInstances`), skipping fiber references reused unchanged from bailed-out subtrees;
  3. `domChanges` — `MutationObserver` record, element-add/remove, character-data, attribute and portal mutation counts without reading text or attribute values.
- **Two-signal sibling confirmation:** a suspected unexpected sibling or page render is marked confirmed when both direct `functionCalls` and commit-scoped `commits` observe it.
- **Sanitization:** diagnostic output excludes component props, secret values, credentials and configuration text (`assertSanitizedDiagnostics`).

### Using `react-devtools-cdt-mcp` safely

`METABOX_REACT_MCP=1` registers `react-devtools-cdt-mcp@0.1.0` before Vite Fast Refresh and React start, exposing `react_get_component_tree`, `react_find_components`, `react_get_owner_stack` and related tools to `chrome-devtools-mcp` via `list_3p_developer_tools` / `execute_3p_developer_tool`.

- Open it in a Chrome profile without the React DevTools browser extension enabled; a pre-injected extension hook triggers the hook-conflict guard.
- Do not use `react-devtools-cdt-mcp@0.1.0`'s `react_get_trace_overview` / `react_get_commit_report` `componentsChanged` count on its own as render-scope evidence: its `collectDurations` walks all of `root.current` and counts previously rendered bailed-out fibers whose `PerformedWork` flag remained set from an earlier commit (over 1,100 fibers on a local proxy help popover open where direct counters confirm zero `ProxiesPage` calls). Confirm any suspected render with `pnpm --filter web measure:renders`.
- Component inspection tools (`react_get_component_by_uid`) can read live props and hooks; use them only in local trusted sessions and never paste raw unredacted props into issues, artifacts or commits.

## The mock stand distorts traces

On `make dev-mock` the connection snapshot comes from MSW (Mock Service Worker) in a service worker. With `METABOX_MOCK_CONNECTIONS=5000` its `getResponse` took 14 of 17 seconds of a trace, more than the panel itself; the product has no such path, there the stream comes from the daemon.

- Read long tasks of the mock stand as tooling cost until a microbenchmark of the application function says otherwise.
- Take a trace without `METABOX_SCAN`: react-scan adds its own cost.

## Connections under load in a browser

`e2e/connectionsLoad.e2e.test.ts` opens Connections with 5000 live connections matched by 500 different rule texts and the closed tab full. It prints the longest main-thread task (Long Tasks API) of each step: five snapshot ticks, a sort by Volume, a sort by To, typing `video` into the search, switching to Closed and back with that search still set. Then it fails a step whose longest task reaches 100 ms. It also prints the scripts of the longest animation frame of the step (Long Animation Frames API), which names where the block happened. The first snapshot, 5000 new rows at once, comes before the first step and is not measured.

- It runs on the load stand: the mock stand with the production build of React, `METABOX_E2E_STAND=load pnpm --filter web test:e2e --grep @load`. The development build renders several times slower and crosses 100 ms on a fast machine already. `METABOX_E2E_CPU_RATE=4` slows the page down as a weak laptop or a phone would; the threshold is set for 1×.
- The `connections-load` workflow runs it nightly and by hand. Shared runners are noisy, so it blocks no merge; read a failure together with the numbers it printed.
- The stream does not go through msw. The scenario sets `__METABOX_CONNECTION_LOAD__` before the page loads, and the mock entry (`mocks/connectionLoad.ts`) serializes a frame for every second of the scenario in advance and replaces the runtime `EventSource` with one that dispatches a ready string once a second. The main thread pays for the parse, the store and the render, as with the daemon; the push itself took 9 ms at 4× slowdown. The other requests still go to msw.
- The config the panel reads stays the default mock one: Connections does not fetch the config, so the 500 rules exist only as the matched rule texts of the connections, which the Rule facet counts.

Measured 2026-11-19 with Chromium headless shell of Playwright 1.64.1. A cell is the range of the longest task of a step over all steps of all runs; 0 means no task reached the 50 ms the browser reports from:

| Machine                            | Build of React | CPU | Runs | Longest task of a step                    | Where                                                                             |
| ---------------------------------- | -------------- | --- | ---- | ----------------------------------------- | --------------------------------------------------------------------------------- |
| Apple M4 Pro, load average 6 to 15 | development    | 1×  | 7    | 0–100 ms                                  | the `flush` timer of `listenConnections` (store apply and render), the sort click |
| Apple M4 Pro                       | development    | 4×  | 1    | 318–584 ms                                | the same, and the search input                                                    |
| GitHub `ubuntu-latest` runner      | development    | 1×  | 1    | 106–211 ms                                | the `flush` timer, the sort click                                                 |
| Apple M4 Pro                       | production     | 1×  | 4    | 0 in every step                           |                                                                                   |
| GitHub `ubuntu-latest` runner      | production     | 1×  | 1    | 0 in every step                           |                                                                                   |
| Apple M4 Pro                       | production     | 4×  | 3    | 0–105 ms, one step of fifteen over 100 ms | the sort click, the search input, the `flush` timer                               |

## Phone-class CPU profiles (4×–6× slowdown)

Measured 2026-12-12 on an Apple M4 Pro (macOS, Node 24.21.0) with Chromium 159.0.8154.6 (Playwright 1.65.1), production React on the mock load stand (`METABOX_MOCK=all METABOX_REACT=production`, verified alongside `pnpm --filter web build`), mobile viewport `390×844`, and Chrome DevTools Protocol `Emulation.setCPUThrottlingRate` at `1×`, `4×`, and `6×`. Interaction to Next Paint (INP) comes from the Event Timing API (`durationThreshold: 0`); longest main-thread task comes from the Long Tasks API (0 means no task reached 50 ms).

### Connections tab switch after a pause

5000 active connections across 500 matched rule texts and 200 closed connections streaming at 1 snapshot/s. Stayed on Active for 10 ticks while Closed was hidden under `<Activity>` and `useWhileVisible`, then ran 3 alternating switches (`Active → Closed` and `Closed → Active`) with 5-tick pauses on each tab:

| Direction       | CPU | INP mean / p95 / max  | Longest task |
| --------------- | --- | --------------------- | ------------ |
| Active → Closed | 1×  | 16.0 / 16.0 / 16.0 ms | 0 ms         |
| Closed → Active | 1×  | 16.0 / 16.0 / 16.0 ms | 0 ms         |
| Active → Closed | 4×  | 18.7 / 24.0 / 24.0 ms | 87 ms        |
| Closed → Active | 4×  | 16.0 / 16.0 / 16.0 ms | 82 ms        |
| Active → Closed | 6×  | 26.7 / 40.0 / 40.0 ms | 130 ms       |
| Closed → Active | 6×  | 16.0 / 16.0 / 16.0 ms | 99 ms        |

Both directions stay within the 100 ms budget at `1×` and `4×`, with `startTransition` keeping click-to-paint INP at 16–24 ms. At `6×`, `Closed → Active` stays at 99 ms max task, while `Active → Closed` reached 130 ms when a concurrent 1-second snapshot tick overlapped the transition. No change to `ConnectionsPage` was needed.

### Raw config editor typing (`JsonTextarea`)

16 keystrokes (`a`, `b`, `c`, `Enter`, `Tab`, `Backspace` ×3) split between the top and middle of `/config/raw` on two payloads: `router-like.json` (663 lines, 16,215 chars) and a 500-rule config derived from it (2,693 lines, 63,918 chars).

Baseline (`JsonTextarea` re-tokenized the full document and reconciled a flat list of `<span>` tokens on every keystroke) exceeded 100 ms even at `1×` on the 500-rule config and hit 551–865 ms at `4×–6×`. Splitting highlighting into incrementally updated per-line memoized rows with stable line keys and a memoized gutter in `JsonTextarea.tsx` cut keystroke latency substantially:

| Payload                   | CPU | Before INP mean / p95 / max | Before max task | After INP mean / p95 / max | After max task |
| ------------------------- | --- | --------------------------- | --------------- | -------------------------- | -------------- |
| `router-like` (663 lines) | 1×  | 20.5 / 48.0 / 48.0 ms       | 0 ms            | 16.0 / 48.0 / 48.0 ms      | 0 ms           |
| `router-like` (663 lines) | 4×  | 79.0 / 152.0 / 152.0 ms     | 143 ms          | 52.0 / 128.0 / 128.0 ms    | 85 ms          |
| `router-like` (663 lines) | 6×  | 116.0 / 208.0 / 208.0 ms    | 229 ms          | 82.5 / 176.0 / 176.0 ms    | 124 ms         |
| 500-rule (2,693 lines)    | 1×  | 65.0 / 136.0 / 136.0 ms     | 124 ms          | 36.0 / 112.0 / 112.0 ms    | 83 ms          |
| 500-rule (2,693 lines)    | 4×  | 257.5 / 600.0 / 600.0 ms    | 551 ms          | 157.5 / 392.0 / 392.0 ms   | 324 ms         |
| 500-rule (2,693 lines)    | 6×  | 424.0 / 952.0 / 952.0 ms    | 865 ms          | 193.0 / 672.0 / 672.0 ms   | 593 ms         |

- `router-like.json` at `4×` (85 ms) and the 500-rule config at `1×` (83 ms) are now within the 100 ms long-task budget.
- Remaining bottleneck on 2,693 lines at `4×–6×`: `RawConfigPage` forwards every keystroke synchronously to `ConfigDocumentState.replace`, which re-parses the full config in `useConfigDocument` and re-runs `ConfigDnsAlignmentJsonPanel` whenever the draft is valid JSON (313–354 ms per keystroke at `4×` on valid JSON vs 62–80 ms when invalid). Deferring or debouncing whole-document parsing outside `JsonTextarea` is required to bring 500-rule raw editing under 100 ms at `4×–6×`.

## First page size budget

The login screen and the panel shell must not wait for code of screens they do not show. The panel behind the login gate is a lazy chunk (`app/ui/Panel.tsx`), and each screen is a lazy route component, so the fork schema (`shared/api/generated.ts`) loads with the panel, not with the login screen.

`pnpm --filter web check:bundle` reads the built `dist/index.html` and sums the raw bytes of the entry script and every `modulepreload` chunk. It fails when the sum is over `BUDGET_BYTES` or when a chunk from `FORBIDDEN_CHUNKS` (the fork schema) is preloaded. CI runs it after the build in the `web` job.

- The budget is `BUDGET_BYTES` in `apps/web/tools/bundleBudget.js`: 650 000 bytes, about 7% above the 606 651 the first page took when the check was introduced.
- A failure is read from the printed list: the file that grew or appeared shows which static import pulled code into the first page. Move that import behind a route or a lazy component before touching the budget.
- The budget is raised by editing the constant, with the reason and the before/after list in the PR description.
