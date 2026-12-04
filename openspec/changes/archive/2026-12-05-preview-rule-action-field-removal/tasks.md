# Tasks

## 1. Routing rule form

- [x] 1.1 Deliver AC-130 with a schema-based preview, confirmation, cancellation and draft Undo, translated to English and Russian. Cover the paths in the RuleEdit tests and record the cases in `docs/Verification.md`. Run `pnpm --filter web test --maxWorkers=2` and `pnpm --filter web test:browser --maxWorkers=2 RuleEdit`.

## 2. Routes Editor verification and user documentation

- [x] 2.1 Verify AC-130 in the expanded Routes Editor on a phone with `pnpm --filter web test:e2e routesInlineEditor --workers=1`. Inspect the warning at desktop and 375 px widths and run `pnpm --filter web check:design`. Record the browser check in `docs/Verification.md` and update the English and Russian README.

## Workflow follow-up

- Validate and archive the change. Run `pnpm spec:check` and `make trace-check` before merging.
