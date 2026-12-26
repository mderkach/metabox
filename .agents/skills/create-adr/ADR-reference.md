# ADR: canonical reference

The normative source on ADR structure, statuses, template, naming and quality for the `create-adr` skill. The template and the checklist are edited only here.

## Essence

An ADR records a significant technical or infrastructure decision: the context in which it was made, the options considered, the consequences. It answers "why is the system built this way and which trade-offs were accepted", not "how is the code organised".

An ADR is not: a transcript of research; a product specification; an implementation plan; a replacement for contracts, tests and public API documentation; a way to document every local change.

## Relation to the PRD, OpenSpec and guides

`docs/PRD.md` holds product scope, personas, principles and constraints; `openspec/` holds observable behaviour and work in progress. Appendix A of the PRD held the decisions made before ADRs were introduced; its sections moved to `docs/adr/`, and the PRD keeps headings with links. A decision already recorded in an ADR is not recorded again: a new ADR or OpenSpec `design.md` links to it without repeating its option comparison.

| Kind of knowledge                                                                      | Home                                |
| -------------------------------------------------------------------------------------- | ----------------------------------- |
| Architectural boundaries, state ownership, security, dependencies, CI/bench/lint infra | `docs/adr/`                         |
| Screen layout, element interaction, endpoint payloads and rollout of a single feature  | `openspec/changes/<name>/design.md` |
| Observable product behaviour and acceptance criteria                                   | `openspec/specs/<domain>/spec.md`   |
| Repeatable development rules for a project                                             | Project guides (`apps/*/docs/`)     |
| Mapping between a requirement and the check that confirms it                           | `docs/Verification.md`              |

## When it is needed

The deciding question is **whether the decision keeps its force after the specific change finishes**.

Create or propose an ADR if the decision: changes module, process or layer boundaries or the direction of dependencies; defines device state ownership or OS integration (`uci`, `procd`, `nftables`, `apk`, `<state-dir>`); introduces a new architectural, security or CI/bench/lint pattern; adds or replaces a third-party dependency or external integration; changes an inter-project contract, code generation pipeline or storage format; requires a migration, a transition period or supporting several approaches; has several realistic options with long-term trade-offs whose reason cannot be reliably recovered from the code.

Not needed: a feature-local screen layout, disclosure/panel/sheet placement within existing guides (`Design.md`, `Styles.md`), endpoint field wiring or step ordering of a single OpenSpec change (keep these in `openspec/changes/<name>/design.md`); a local bug fix, an obvious refactoring without contract changes, formatting, a rename, or a decision already set by the PRD, a project guide or an existing ADR.

## Lifecycle

- `Proposed`: a draft is prepared, the decision is not confirmed in built code yet;
- `Accepted`: the decision is implemented as written and holds;
- `Rejected`: the option was considered or tried and not accepted;
- `Superseded`: the **entire** ADR no longer governs live code and is replaced by a new ADR; add a link to the replacing one;
- `Deprecated`: no longer recommended; there may be no direct replacement.

An accepted ADR is not rewritten after the fact: when a new decision replaces all of it, record a separate ADR and set `- Status: Superseded` on the old one; when only one part changes while the rest still governs live code, keep `- Status: Accepted` on the old ADR and add `- Superseded by (as to <part>): [ADR-NNNN](...)` with the matching `- Supersedes` link in the new ADR. Only editorial changes that keep the meaning are allowed in an accepted ADR.

Every new ADR and every status change updates [`docs/adr/README.md`](../../../docs/adr/README.md) in the same commit (`make trace-check` checks both the leading status token and index completeness). When archiving an OpenSpec change, review linked `Proposed` ADRs: promote to `Accepted` **only** decisions that were actually implemented as written; if implementation diverged or dropped the approach, update or mark `Superseded` / `Rejected` instead of promoting blindly.

## Who makes the decision

The agent studies the code and documentation, identifies constraints, prepares and compares options, writes a `Proposed` draft, checks links and template compliance, and sets `Accepted` once the decision holds. The repository owner delegated acceptance to the agent and reads the summary that comes with the hand-in.

## Location and naming

Path: `docs/adr/ADR-NNNN-short-decision-title.md`. The number is sequential and immutable, starting from `0001`. Before creating, look at the numbers taken in the directory and take the next free one.

The title is the accepted or proposed decision, not a topic:

- good: `Run procd directly instead of /sbin/init in the target container`;
- bad: `devcontainer setup`.

## Template

Remove optional sections when they objectively do not apply. Do not remove: "Context and problem statement", "Decision drivers", "Considered options", "Decision outcome", "Consequences".

```md
# ADR-<NNNN>. <Short decision title>

- Status: Proposed | Accepted | Rejected | Superseded | Deprecated
- Date: YYYY-MM-DD
- Deciders: <repository owner or team>
- Supersedes: <link to the previous ADR, if applicable>
- Superseded by: <link to the new ADR, if applicable>

## Context and problem statement

Current state, the problem and the boundaries of the decision: why the decision is needed now; which requirements affect it; what is in and explicitly out of scope; which constraints are already set by code, infrastructure or other decisions. Do not describe the chosen decision in the context.

## Decision drivers

Criteria that matter for the decision: compliance with PRD and `openspec/` requirements; fit with the architecture; complexity of implementation and maintenance; reproducibility; reliability and observability; testability; backward compatibility; migration cost and the possibility of rollback. Keep only the applicable ones.

## Considered options

1. **<Option A>**: description, advantages, drawbacks, risks. **Chosen / Rejected** and why.
2. **<Option B>**: the same.
3. **Keep the current approach**: consequences of not changing anything, if applicable.

The options are realistic and compared by the same criteria. Do not add a deliberately weak option to justify a choice made in advance.

## Decision outcome

The chosen option in a verifiable form: what exactly is done; which implementation rules are mandatory; which dependencies are allowed and forbidden; what is deliberately deferred and what is a non-goal.

### Scope and boundaries

Optional: the specific directories, layers, images or contracts the decision applies to.

## Consequences

### Positive

- <consequence>.

### Negative

- <accepted drawback, tech debt, operational complexity>.

### Neutral or deferred

- <non-goal or decision deferred to another ADR>.

Consequences describe the result of the decision; they do not repeat its wording.

## Risks and mitigations

Optional, for significant risks:

| Risk   | Likelihood and impact | Mitigation                    |
| ------ | --------------------- | ----------------------------- |
| <risk> | <estimate>            | <how we prevent or detect it> |

## Compatibility, migration and rollback

Impact on existing data, configs and clients; migration stages; support for the old behaviour; conditions and method of rollback. If not required, state `Not applicable` explicitly and why.

## Validation

How to check compliance and the result: commands (`make test`, `make apply-check`, `pnpm lint`), tests, linter constraints, observable signs at runtime, manual acceptance scenarios. Name the files the decision governs: code does not name the ADR, so this is the only link between them.

## Links

- <PRD and the relevant requirements in `openspec/`>;
- <related ADRs>;
- <key implementation files>;
- <external sources: documentation, issue, release>.
```

## Quality checklist

Before review, make sure that:

- the title reflects the decision, not the area of discussion;
- the context explains the problem and does not substitute the decision for it;
- the decision drivers are formulated before comparing options;
- at least two realistic options are considered, or it is explained why there are no alternatives;
- the decision is unambiguous and verifiable;
- negative consequences are listed too;
- migration, compatibility and rollback are described or explicitly not applicable;
- the validation contains observable methods, not intentions;
- all external claims have links; missing sources are not invented; relative links resolve and **never** point into an unarchived `openspec/changes/<name>/` folder (link to `openspec/specs/<domain>/spec.md`, the issue, `openspec/changes/`, or `openspec/changes/archive/...` after archiving);
- the status, "Deciders" and the row in `docs/adr/README.md` match the actual state of approval and pass `make trace-check`;
- the ADR does not duplicate the PRD, an OpenSpec `design.md`, code or another ADR.
