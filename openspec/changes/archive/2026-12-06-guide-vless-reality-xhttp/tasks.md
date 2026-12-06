# Tasks

Start after the owner approves the scope and design brief in the proposal.

## 1. Guided creation

- [x] 1.1 Deliver AC-135 creation in Outbounds through the existing manual entry. Use the catalog for field help and the schema editor for advanced settings. Validate a new node before insertion, including its tag, REALITY values, and XHTTP mode and download combination. Add the creation, error recovery, and preserved import checks to `docs/Verification.md`. Verify with `pnpm --filter web test:e2e --project=chromium --workers=1 manualVlessXhttp.e2e.test.ts` and verify a minimum fixture with the pinned `sing-box check -c <fixture>` in an isolated bench.

## 2. Guided editing

- [x] 2.1 Deliver AC-135 editing in Form and JSON using the current draft text. Add round-trip tests for edited and removed values, configured TLS and XHTTP settings, dial settings, and JSON comments. Check the existing renderer on a different VLESS transport and on an unrecognized node. Add these checks to `docs/Verification.md`. Verify with `pnpm --filter web test:e2e --project=chromium --workers=1 manualVlessXhttp.e2e.test.ts nodePanelTabs.e2e.test.ts configFieldMetadata.e2e.test.ts`.

## 3. Review and documentation

- [x] 3.1 Verify AC-135 with the frontend UI workflow, including `pnpm --filter web check:design`, `pnpm --filter web test --maxWorkers=1`, and `pnpm --filter web build`. Compare with the approved prototype on the mock stand at desktop and 375 px in both languages with keyboard, long values and both themes. Check 320 px and 200% text resize. Record the scenarios and independent review in `docs/Verification.md` and the pull request.
- [x] 3.2 Document AC-135 in the English and Russian README. The derived Russian specification is part of the documentation site workflow deferred by [ADR-0081](../../../../docs/adr/ADR-0081-keep-behaviour-specs-and-changes-in-openspec.md). After verifying the first form, record the design decision as an ADR. Verify with `pnpm spec:check` and `make trace-check`.

## Workflow follow-up

- Record the approved profiles on #266 and create a separate issue for each agreed follow-up type.
