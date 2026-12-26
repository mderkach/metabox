# ADR-0109. Drop the PRD section 5 requirement table, group published specs, and enforce the ADR–OpenSpec boundary

- Status: Accepted
- Date: 2026-12-26
- Deciders: repository owner
- Supersedes (as to the section 5 domain and proposal table in `docs/PRD.md`): [ADR-0081](./ADR-0081-keep-behaviour-specs-and-changes-in-openspec.md)

## Context and problem statement

[ADR-0081](./ADR-0081-keep-behaviour-specs-and-changes-in-openspec.md) moved acceptance criteria (`AC-N`) and non-functional requirements (`NFR-N`) from the product requirements document (PRD, [`docs/PRD.md`](../PRD.md)) into `openspec/specs/<domain>/spec.md` and `openspec/changes/<name>/`, while [ADR-0104](./ADR-0104-build-the-docs-site-with-vitepress-and-verify-spec-translations.md) published those domains through VitePress (`apps/docs/`). After 33 archived changes and 28 post-`ADR-0081` architecture decision records (ADRs), four boundary problems accumulated:

- **Duplicate design prose and low ADR threshold.** Eleven of the 28 post-`ADR-0081` ADRs (39%) cover pure continuous integration (CI), test bench, lint, or agent harness choices with no OpenSpec change, confirming that `docs/adr/` remains necessary. Conversely, feature changes sometimes duplicated architectural comparisons across `design.md` and ADRs (for example, `2026-12-26-release-check-and-install/design.md` plus [ADR-0106](./ADR-0106-route-daemon-internet-requests-with-self-mark-or-sing-box-tools-connect.md) and [ADR-0107](./ADR-0107-self-update-metaboxd-with-a-detached-procd-service-and-apk-rollback.md) totaled 87 KB) or recorded change-local screen layout choices as separate ADRs.
- **Unchecked ADR links and index drift.** `check_links()` in [`.github/scripts/trace-check.py`](../../.github/scripts/trace-check.py) checked only `openspec/`, leaving 19 broken links from ADRs to archived `openspec/changes/<name>/` folders, 6 broken links to moved source files, 5 fragile links to unarchived `openspec/changes/<name>/` folders, 2 delivered ADRs stuck in `Proposed` ([ADR-0089](./ADR-0089-keep-outbound-labels-and-server-norms-in-the-daemon-state-and-rule-names-in-the-config.md), [ADR-0092](./ADR-0092-prove-applied-rule-links-from-the-managed-core-startup-snapshot.md)), and 6 ADRs missing from [`docs/adr/README.md`](./README.md).
- **Stale `docs/PRD.md` section 5 table.** `ADR-0081` kept a manual table of domains, built criteria, and open proposals in [`docs/PRD.md`](../PRD.md) section 5. Because `openspec archive` updates only `openspec/specs/` and `openspec/changes/archive/`, the manual table missed 6 domains, 35 built criteria, and 3 open proposals while still linking to 2 archived changes.
- **OpenSpec root and flat site navigation.** In [`docs/Verification.md`](../Verification.md), 23 of the 28 built specification domains (82%) and all 11 open changes span both `apps/metaboxd` and `apps/web` (4 are frontend-only, 1 is daemon/infrastructure, 0 are daemon-only), and `@fission-ai/openspec` `2.1.0` (`core/openspec-root.js`) resolves a single `openspec/` store root per run. Meanwhile, `apps/docs/.vitepress/config.ts` rendered all 28 domains as one ungrouped alphabetical list.

In scope: the rule and automated gates separating `docs/adr/` from `openspec/`, replacement of the manual `docs/PRD.md` section 5 table, and single-source capability grouping for VitePress specification navigation. Out of scope: rewriting or deleting historical ADRs, merging existing published `openspec/specs/<domain>/` directories, or splitting `openspec/` across `apps/*`.

## Decision drivers

- **One fact, one home**: eliminate hand-maintained duplicate tables and repeated option comparisons across `docs/PRD.md`, `design.md`, `docs/adr/`, and `apps/docs/`.
- **Deterministic pre-push enforcement**: catch broken links, fragile ADR-to-open-change links, invalid ADR statuses, and `docs/adr/README.md` omissions in `make trace-check`.
- **Tooling and URL stability**: keep `@fission-ai/openspec` single-root command-line interface (CLI) commands (`validate`, `archive`, `update`), `make docs-check`, and published `/metabox/specs/<domain>` Uniform Resource Locators (URLs) intact.
- **Clear reader navigation**: group 28+ specification domains by product area in both English and Russian without maintaining parallel domain lists by hand.

## Considered options

1. **Keep one flat `openspec/` root and all existing domain slugs, enforce the ADR–OpenSpec boundary and ADR index in `trace-check.py`, replace the `docs/PRD.md` section 5 table with canonical pointers, and drive VitePress sidebars and overview pages from one shared capability-group manifest.**
   - _Advantages_: fixes all link, status, and index drift with automated checks; removes `docs/PRD.md` merge conflicts and staleness on every proposal or archive; preserves all published `/metabox/specs/<domain>` URLs and `@fission-ai/openspec` CLI behavior; keeps one domain grouping definition for both locales.
   - _Drawbacks_: existing 1–2-requirement domains remain on disk rather than shrinking the directory count.
   - **Chosen.**

2. **Split `openspec/` into `apps/metaboxd/openspec`, `apps/web/openspec`, and root `openspec/`, or merge small domains on disk.**
   - _Advantages_: mirrors package directories or trims 3 small domain folders.
   - _Drawbacks_: 82% of domains and 100% of open changes are cross-cutting; `@fission-ai/openspec` `2.1.0` supports only one `openspec/` root per invocation, breaking atomic `validate` and `archive`, `docs-check.py`, `[domain].paths.ts`, and `apk-repo.yml`; deleting existing domain slugs breaks published GitHub Pages URLs.
   - **Rejected.**

3. **Keep or auto-generate the `docs/PRD.md` section 5 domain and proposal table.**
   - _Advantages_: lists every `AC-N` inside `docs/PRD.md`.
   - _Drawbacks_: duplicates `openspec/specs/`, `openspec/changes/`, and the published documentation site while creating avoidable git conflicts across concurrent feature branches.
   - **Rejected.**

## Decision outcome

- **Boundary between ADRs and OpenSpec artifacts:**
  - Record a decision in `docs/adr/` only when it outlives a single change and constrains future work: module or process boundaries, device state and operating system (OS) integration (OpenWrt Unified Configuration Interface `uci`, `procd`, `nftables`, Alpine Package Keeper `apk`, `<state-dir>`), inter-project or external contracts and code generation, dependencies, security model, or CI/bench/lint infrastructure.
  - Keep feature-local choices — screen layout, disclosure/panel placement within existing guides, endpoint payloads, error codes, and rollout steps — in `openspec/changes/<name>/design.md` without an ADR. When a change also creates an ADR, `design.md` links to it and never repeats its option comparison.
  - Extend an existing capability domain in `openspec/specs/` unless a change introduces a new top-level screen or independent subsystem.
  - Active changes link to `docs/adr/`; ADRs MUST NOT link into unarchived `openspec/changes/<name>/` folders (link to `openspec/specs/<domain>/spec.md`, the GitHub issue, `openspec/changes/`, or `openspec/changes/archive/...` after archiving). When archiving a change, promote `Proposed` ADRs that were actually implemented as written to `Accepted` (or mark altered/dropped ones `Superseded`/`Rejected`).
- **Automated checks in `.github/scripts/trace-check.py`:**
  - `check_links()` validates relative Markdown links (with URL percent-decoding and fenced/inline code skipping) across `openspec/specs/`, open `openspec/changes/`, `docs/adr/*.md`, and `docs/PRD.md`, and fails on any link from `docs/adr/*.md` into an unarchived `openspec/changes/<name>/` directory.
  - `check_adrs()` verifies `ADR-NNNN-*.md` naming and uniqueness, checks the leading status token (`Proposed | Accepted | Rejected | Superseded | Deprecated`), and requires every ADR file to appear once in `docs/adr/README.md` with the same status.
- **`docs/PRD.md` section 5:**
  - Remove the manual domain/criteria/proposals table and stale section 5 checkbox references from [`docs/PRD.md`](../PRD.md); keep section 5 as a concise pointer to [`openspec/specs/`](../../openspec/specs/), [`openspec/changes/`](../../openspec/changes/), and [`docs/Verification.md`](../Verification.md), matching section 6.
- **Single-root OpenSpec and shared VitePress grouping:**
  - Keep one root `openspec/specs/<domain>/spec.md` layout and all 28 published domain slugs.
  - Define the 5 product capability groups (`Routing & Traffic`, `Config & Safe Apply`, `Monitoring & Diagnostics`, `System, Dataplane & Access`, `Panel Shell, Localization & Quality`, plus an automatic `Other` fallback for newly added domains) once in `apps/docs/.vitepress/` and render both the English and Russian sidebars (keeping `(EN)` links for untranslated domains) and the specification index lists from that single source.

## Consequences

### Positive

- Broken links in `docs/adr/` and `docs/PRD.md`, fragile links from ADRs to open changes, and missing `docs/adr/README.md` rows fail `make trace-check` on pre-push and in CI.
- `docs/PRD.md` section 5 no longer drifts or conflicts when proposals open or archive.
- Readers browse 28 specification domains in 5 product groups in both locales without duplicating domain lists across config and index pages.

### Negative

- Small historical specification domains (`logs`, `settings`, `route-explanation`, `dns-route-alignment`, `outbound-metadata`, `service-route-diagnostics`) remain separate files under `openspec/specs/`.

### Neutral or deferred

- Existing historical UI ADRs stay in `docs/adr/` as project history and are not deleted retroactively.

## Compatibility, migration and rollback

All `/metabox/specs/<domain>` and `/metabox/ru/specs/<domain>` URLs, `docs/Verification.md` rows, and `@fission-ai/openspec` commands remain unchanged. Rollback reverts the `trace-check.py` checks, restores the `docs/PRD.md` table, and reverts `apps/docs` sidebar grouping.

## Validation

- `python3 -I .github/tests/test_trace_check.py` and `make trace-check` pass with zero errors.
- `make docs-check` and `pnpm --filter docs run docs:build` pass with dead-link checking enabled.
- `pnpm spec:check`, `pnpm lint`, and `pnpm format:check` pass.
- Governed files: [`.github/scripts/trace-check.py`](../../.github/scripts/trace-check.py), [`.github/tests/test_trace_check.py`](../../.github/tests/test_trace_check.py), [`docs/PRD.md`](../PRD.md), [`docs/adr/README.md`](./README.md), [`openspec/config.yaml`](../../openspec/config.yaml), [`.agents/skills/create-adr/ADR-reference.md`](../../.agents/skills/create-adr/ADR-reference.md), [`.agents/skills/create-adr/SKILL.md`](../../.agents/skills/create-adr/SKILL.md), [`AGENTS.md`](../../AGENTS.md), [`CONTRIBUTING.md`](../../CONTRIBUTING.md), [`CONTRIBUTING.ru.md`](../../CONTRIBUTING.ru.md), and `apps/docs/`.

## Links

- [ADR-0076](./ADR-0076-link-requirements-to-their-checks-not-code-to-documents.md): requirement-to-check traceability;
- [ADR-0081](./ADR-0081-keep-behaviour-specs-and-changes-in-openspec.md): behaviour specifications and changes in OpenSpec;
- [ADR-0104](./ADR-0104-build-the-docs-site-with-vitepress-and-verify-spec-translations.md): VitePress documentation site and Russian translation hash check.
