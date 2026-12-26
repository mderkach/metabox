---
name: create-adr
description: Creates, updates and checks an architecture decision record (ADR) following the metabox repository rules. Use when asked to record, document or revisit an architectural or infrastructure decision, compare technical options, create an ADR after research, or link a new decision to existing ones.
---

# Creating an ADR

Prepare a verifiable architecture decision record based on facts from the repository. Do not substitute research notes, a specification or an implementation plan for an ADR.

## Workflow

1. Read `ADR-reference.md` from this skill's directory in full. It is the source of truth on structure, statuses, template, naming and quality criteria.
2. Study the task context: `docs/PRD.md`, the existing ADRs in `docs/adr/` (PRD appendix A moved there too), the affected code and configs. On a mismatch, the actual state of the code takes priority.
3. Check whether an ADR is needed at all: **does the decision keep its force after the current change finishes?** Keep feature-local screen layouts, UI disclosures within existing guides, endpoint field wiring and rollout steps in `openspec/changes/<name>/design.md` without an ADR. Do not create one for a local bug fix, formatting, a rename, or a decision already set by the PRD, a guide or an existing ADR. If the user insists, do it, but note the weak fit.
4. Collect the decision context: the problem and why it is being solved now; scope and constraints; decision drivers; realistic options; consequences, risks, migration, rollback and ways of validation.
5. Ask clarifying questions only where the answer changes the decision substantially. Otherwise proceed with explicitly named assumptions and open questions.
6. Take the next free number in `docs/adr/`; the name format is `ADR-NNNN-short-decision-title.md`. Do not reuse a number and do not overwrite someone else's ADR.
7. Create the document strictly from the template in `ADR-reference.md`, and add or update its row in `docs/adr/README.md`. Do not remove mandatory sections; keep optional ones only when they apply.
8. Check against the quality checklist and run `make trace-check`: the number is unique, `docs/adr/README.md` matches `- Status:`, all local links exist, no link points into an unarchived `openspec/changes/<name>/` folder, and the markup has no errors.

## Content rules

- Write in English.
- Phrase the title as a decision, not a topic: "Run procd directly instead of /sbin/init" is good, "devcontainer setup" is bad.
- Separate confirmed facts from conclusions, assumptions and open questions.
- Formulate the decision drivers before comparing options.
- Consider at least two realistic options, including keeping the current approach if possible. Do not add a deliberately weak option to justify a choice made in advance.
- Describe the decision so that compliance can be checked by code, tests or commands.
- Record the negative consequences too.
- Use relative links and only to existing documents. Never link from an ADR into an unarchived `openspec/changes/<name>/` folder (it moves on `openspec archive`); link to `openspec/specs/<domain>/spec.md`, the GitHub issue, `openspec/changes/`, or `openspec/changes/archive/...` after archiving. Do not invent missing sources.

## Status

- Create a new ADR with the `Proposed` status (or `Accepted` when recording an already-verified decision) and keep `docs/adr/README.md` in sync.
- The repository owner delegated acceptance: set `Accepted` only once the decision is actually implemented as written and holds (do not blindly promote a `Proposed` ADR whose implementation diverged).
- Do not rewrite the meaning of an accepted ADR after the fact: when replaced in full, write a new ADR and set `- Status: Superseded` on the old one; when replaced in part, keep `Accepted` and add `- Superseded by (as to <part>): [ADR-NNNN](...)` alongside `- Supersedes` in the new ADR. Only editorial changes are allowed in an accepted ADR.

## Result

After writing, report: the file path; the status set; key assumptions and open questions; which checks were run. Open the report with a summary for a reader without the task context: what was decided, which options were rejected and what changes for the owner, with every code and abbreviation expanded.
