## 1. Catalog and MCP

- [x] 1.1 Generate the shared catalog from the pinned fork and manual layer (AC-76, AC-133, AC-134). Retain variant identity, port existing notes and labels, update generated-file consumers and freshness checks, and test source priority, missing text, omit and deprecation markers, platform and scoped key collisions with `make schema` and `GOFLAGS=-p=2 GOMAXPROCS=2 make test-schemagen`. Map these checks in `docs/Verification.md`.
- [x] 1.2 Preserve the read-only MCP contract and consume the shared metadata (AC-76). Test the SDK path for localized and ambiguous results with `GOMAXPROCS=2 go -C apps/metaboxd test -p=2 -parallel=2 ./internal/mcp`. Update the MCP guide, the verification map and the catalog ADR, and reconcile ADR-0035 and ADR-0063.

## 2. Editor

- [x] 2.1 Apply the approved field label and keyboard/touch help design (AC-133). Audit raw JSON keys across the panel and migrate option captions in generated and hand-written views to the same help pattern, including read-only summaries. Verify concise localized names in dense views. Keep keys in JSON, diffs and diagnostic references. Verify key placement, help without a description, language fallback, desktop and narrow layouts with `pnpm --filter web test --maxWorkers=2` and the targeted browser scenarios. Update `docs/Verification.md`.
- [x] 2.2 Use JSON key presence to show and edit legacy settings, with an explicit per-field removal (AC-134). Cover empty cases, zero and false, nested fields, remote rule-set `download_detour`, the live provider field and Form/JSON synchronization. Verify with `pnpm --filter web test --maxWorkers=2` and add the component and browser cases to `docs/Verification.md`.

## 3. Acceptance

- [x] 3.1 Exercise the agreed scenarios on the working mock stand in English and Russian, including a long Russian description, keyboard-operated help and 375 px (AC-133, AC-134). Use `pnpm --filter web test:e2e --workers=1` for the targeted cases and record the independent Impeccable critique and its recheck. Run `pnpm --filter web check:design` and record the accessibility and responsive review in `docs/Verification.md`.
- [x] 3.2 Run a compatible legacy config through a disposable stand with the pinned core (AC-134). Confirm core acceptance and compare JSON and the Apply diff after a neighbouring edit. Record the fixture and commands in `docs/Verification.md`.
- [x] 3.3 Update English and Russian user documentation (AC-76, AC-133, AC-134). Run `make lint`, the frontend TypeScript build check, `make trace-check` and `pnpm spec:check`. Run heavy checks in sequence with explicit worker limits on the Mac.

## Workflow follow-up

- Archive in the final pull request once the implementation checks and owner review are complete.
- The documentation site will derive the Russian spec pages when that separate change is available, as recorded in [ADR-0081](../../../../docs/adr/ADR-0081-keep-behaviour-specs-and-changes-in-openspec.md).
