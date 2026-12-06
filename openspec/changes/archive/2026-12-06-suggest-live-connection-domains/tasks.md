# Tasks

## 1. Design approval and implementation

- [x] 1.1 AC-132. Demonstrate Domain and Domain and subdomains in the mock editor at 1440 and 375 px. Review the full-host suggestions, update policy and empty state with the owner under the UI workflow. Record the decisions in the OpenSpec change and validate it with `pnpm --silent openspec validate suggest-live-connection-domains --strict`.
- [x] 1.2 AC-132. Read bounded hosts from the shared snapshot and use the existing TokenInput UI for both fields with English and Russian copy. Cover direct entry, unavailable data, duplicates, chips, filtering and updates. Map the scenarios to their checks in `docs/Verification.md`. Run the RuleEdit, Connection and TokenInput tests with `pnpm --filter web test --maxWorkers=1 RuleEdit Connection TokenInput` and `pnpm --filter web test:browser --maxWorkers=1 RuleEdit TokenInput`.

## 2. Browser acceptance and user documentation

- [x] 2.1 AC-132. Exercise the live mock editor at 1440 and 375 px using pointer, touch and keyboard. Run `pnpm --filter web test:e2e ruleCondition --workers=1`, Break UI on long domains, dense lists and changing snapshots, and an independent Impeccable critique. Record the findings, fixes and retests. Run `pnpm --filter web exec tsc -b`, `pnpm exec oxlint --threads=1 apps/web` and `pnpm --filter web check:design` sequentially.
- [x] 2.2 AC-132 and NFR-2. Measure typing with the existing 5,000-connection frame fixture on the production React mock stand with `METABOX_E2E_STAND=load pnpm --filter web test:e2e ruleDomainLoad --workers=1` and record the longest main-thread task and input timing.
- [x] 2.3 AC-132. Document the rule condition suggestions in English and Russian. Publication of the derived Russian specification is tracked in [#495](https://github.com/mderkach/metabox/issues/495). Validate with `pnpm --silent openspec validate suggest-live-connection-domains --strict` and `make trace-check`.
