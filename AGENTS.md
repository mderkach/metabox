# metabox project rules

## What this is

A GUI editor for sing-box configs on OpenWrt: a Go daemon (`apps/metaboxd`) serves an embedded SPA (`apps/web`) and owns the config files. The config schema is generated from the sing-box fork by reflection (`tools/schemagen`).

Requirements: [`docs/PRD.md`](./docs/PRD.md) for the product, [`openspec/specs/`](./openspec/specs/) for built behaviour, [`openspec/changes/`](./openspec/changes/) for behaviour that is not built yet. A mismatch between code and a requirement is treated as a code bug until the requirement is changed explicitly.

## Projects

Each project owns its folder: code, manifest, `AGENTS.md` and guides. A project's rules are read when you work in its folder, not earlier. The root keeps what is shared across the repository: requirements, decisions, process, workspace tooling.

| Project           | Folder             | Rules                                    | Guides                                                |
| ----------------- | ------------------ | ---------------------------------------- | ----------------------------------------------------- |
| Daemon `metaboxd` | `apps/metaboxd/`   | [AGENTS.md](./apps/metaboxd/AGENTS.md)   | [docs/guides/](./apps/metaboxd/docs/guides/README.md) |
| Frontend          | `apps/web/`        | [AGENTS.md](./apps/web/AGENTS.md)        | [docs/](./apps/web/docs/README.md)                    |
| Schema generator  | `tools/schemagen/` | [AGENTS.md](./tools/schemagen/AGENTS.md) | the daemon guides, sections "Style" and "Tools"       |

Shared infrastructure outside project folders: test bench (`.devcontainer/`) and `install.sh` → [`docs/Development.md`](./docs/Development.md); packaging (`apps/metaboxd/package/`), releases and fork updates → [`docs/Maintaining.md`](./docs/Maintaining.md); Git hooks, commit format and PR checks → [`CONTRIBUTING.md`](./CONTRIBUTING.md).

## Rule sources and their priority

The canonical sources are this file, the projects' `AGENTS.md`, `docs/PRD.md` and the project guides. `CLAUDE.md`, `.claude/*`, `.codex/*`, `.agents/plugins/*`, `.cursor/*`, `.vscode/*` and files of other AI products are **adapters only**: tool settings, access permissions, entry points. Do not put separate development rules in them and do not duplicate the text of the canonical sources.

On conflict, apply in this order:

1. Explicit instructions of the current task and environment constraints.
2. Code, configs and actual conventions of the affected part of the repository.
3. `docs/PRD.md`, then `AGENTS.md` (the project one before the root one), then the project guides.
4. Personal agent settings and external plugins, only where they do not weaken the repository rules.

Client-specific plugins and orchestration adapters apply only when their runtime is available and they do not contradict the canonical sources. Keep their setup in the client adapter; they do not override PRD requirements.

## Order of studying the project

1. At session start, read this file and the root `AGENTS.local.md` if present. Then read the parts of `docs/PRD.md` relevant to the task.
2. Before editing files, running checks or accessing devices for a project, read its `AGENTS.md`, its `AGENTS.local.md` if present, and the guides or sections its condition table requires. Read the scope named in the table row (in full unless the row names specific sections).
3. Check the conclusions against the source code, manifests, build configs, linter rules and the actual directory structure.

Conclusions about architecture, commands and rules come from the repository files, not from knowledge of the stack. Not sure: open the file.

If a document disagrees with the actual code, config or linter rule, report the contradiction and agree on a decision; do not migrate the code silently.

## Where technical knowledge lives

One fact, one home; everywhere else, a link. The layer is chosen by the cost of the knowledge in context:

| Layer     | Where it lives                                                            | Cost                             | What goes there                                                     |
| --------- | ------------------------------------------------------------------------- | -------------------------------- | ------------------------------------------------------------------- |
| Contract  | types, signatures, schemas, tests; TSDoc/godoc                            | always at hand, next to the code | behaviour and constraints that cannot be derived from the signature |
| Rule      | this file and the projects' `AGENTS.md`                                   | always in context                | a standing requirement for the repository or a part of it           |
| Document  | guides in each project's `docs/`                                          | by condition from the table      | large topical rules                                                 |
| Decision  | `docs/adr/*`; requirements and decisions already made: `docs/PRD.md`      | by link                          | why the system is built this way, which options were rejected       |
| Spec      | `openspec/specs/*` built behaviour; `openspec/changes/*` work in progress | by link, per domain              | what the system does, with scenarios; the contract of a change      |
| Procedure | `.agents/skills/*`; client-specific skills in `.claude/skills/*`          | by trigger                       | a repeatable scenario that is not always needed                     |

TSDoc and godoc do not retell the implementation line by line, only what the signature does not show.

A code comment is written in two cases only: a contract the signature does not show (TSDoc, godoc), or a non-obvious "why": a bug workaround, a protocol requirement, a link to an issue. One or two sentences; a longer explanation belongs in an ADR or a guide. Not allowed: retelling the neighbouring line, section headers and separators, `Note:` / `Important:`, traces of the edit ("now", "previously", "added", `v2`), a TODO without an addressee, commented-out code. A comment does not state a rule: the rule lives in `AGENTS.md` or a guide.

Links go from documents to code, not back. Code, comments included, does not name an ADR, a requirement ID (`AC-N`, `NFR-N`, `UX-N`) or the PRD: it says what breaks and why. A requirement names the check that confirms it in [`docs/Verification.md`](./docs/Verification.md), a decision names the code it governs in the "Validation" section of its ADR. `make trace-check` enforces both on pre-push and in CI ([ADR-0076](./docs/adr/ADR-0076-link-requirements-to-their-checks-not-code-to-documents.md)).

Technical decisions that outlive a single change (architectural boundaries, device state ownership, contracts, dependencies, security, test bench or CI/lint setup) are recorded as ADRs in `docs/adr/` (and indexed in `docs/adr/README.md`) with the `create-adr` skill; feature-local screen layouts and implementation wiring stay in the OpenSpec change's `design.md`, and ADRs never link into unarchived `openspec/changes/<name>/` folders ([ADR-0109](./docs/adr/ADR-0109-drop-the-prd-requirement-index-and-guard-the-adr-openspec-boundary.md)). The repository owner delegated acceptance to the agent: it creates the ADR as `Proposed` and sets `Accepted` once the decision is implemented as written. Either way, the hand-in carries a summary for a reader without the task context: what was decided, which options were rejected and what changes for the owner, with every code and abbreviation expanded. A decision that changes a requirement edits the PRD for the product sections, or goes through an OpenSpec change for behaviour.

PRD appendix A is closed to new entries: decisions made before ADRs were introduced moved to `docs/adr/`, and the appendix keeps only headings with links to them. Look for decisions in ADRs; do not add to appendix A.

Working notes made during tasks live in `.omc/plans/*`. These files are **not in git**: do not link to them from commits, documentation or code.

## Change principles

- Follow the architecture, naming conventions and style of the affected part of the repository; do not bring your own.
- Limit changes to the task requirements; keep the diff minimal and clear.
- No unrelated refactoring, mass renames, extra formatting or dependency updates without an explicit request.
- Do not introduce new abstractions or dependencies if the task can be solved with what the project already has.
- Keep the user's changes and do not revert them without permission. If a file changed on disk, it is usually intentional; report it instead of restoring your version.
- Speak plainly about risks, trade-offs and tech debt. Do not embellish the state of the code.
- Deferred work and a rule violation that is found but not fixed become a GitHub issue with the `techdebt` label, not a line in the reply. The repository is public: device addresses, keys and logs with personal data do not go into an issue.
- `docs/PRD.md` is the primary source of product requirements, `openspec/` of behaviour requirements. They are edited in the same commit as the change; which change edits what is described in [`CONTRIBUTING.md`](./CONTRIBUTING.md).
- Work that changes behaviour starts as an OpenSpec change (`/os:propose` in Claude Code, `$openspec-propose` in Codex, the `openspec-propose` skill in other clients), not with code; the paths for a feature, a bug fix and research are in [`CONTRIBUTING.md`](./CONTRIBUTING.md#working-by-specs); the rules for its artifacts are in [`openspec/config.yaml`](./openspec/config.yaml). Plans kept by agent plugins outside git do not replace it. The decision: [ADR-0081](./docs/adr/ADR-0081-keep-behaviour-specs-and-changes-in-openspec.md).

## Commits

Message format, scopes, branches and PRs: [`CONTRIBUTING.md`](./CONTRIBUTING.md). An agent writes the same one-line message as a person, and in addition:

- Commits, pushes, opens a PR and merges only on explicit request or when the task was delegated through an orchestrator. Even then, it confirms how far to go: a local branch, a pushed branch, a PR or a merge. Without a request, changes stay in the working tree, and the response lists what was changed.
- Works on a branch: if the current one is `main`, creates a branch first.
- Stages files by name, never by directory. Files that were already staged before the task began are not its own: it leaves them out of the commit (`git commit -- <paths>`) and reports them.
- Before committing, runs the checks of the affected part and quotes the result as is.
- Keeps one topic per commit. If the diff is mixed, proposes a split and waits for a decision.
- Does not rewrite history: `amend`, `rebase` and force-push only on direct request.

## General

- When working with libraries, frameworks and their APIs, use the Context7 MCP. `make harness` generates the project MCP configs from `.mcp.json`. Client setup and `CONTEXT7_API_KEY`: [Claude Code](./docs/Development.md#claude-code), [Codex](./docs/Development.md#codex) and [Antigravity](./docs/Development.md#antigravity). Do not write the key into any committed MCP config.

- Other MCP servers from these configs:

  | Server            | Purpose                                                           |
  | ----------------- | ----------------------------------------------------------------- |
  | `playwright`      | e2e: checking the interface and user scenarios                    |
  | `chrome-devtools` | interface performance, console, network, measurements, screenshot |

- Run linters and tests yourself and quote the result as is; do not paraphrase it.
- A new dependency only when there is no way around it; justify it.
- Dependency versions are pinned exactly, without `^` and `~`: a range gives different trees on a developer machine and in CI. `saveExact: true` in the root `pnpm-workspace.yaml` enforces this; a range typed by hand is caught by `pnpm install --frozen-lockfile` in CI, because the lockfile stores the specifier and diverges from the manifest. A version update is a separate, deliberate change.
- Generated files are not edited by hand; their generators are: `apps/web/src/shared/api/generated.ts` and `apps/metaboxd/internal/mcp/fields.generated.go` (`make schema`), `apps/web/src/shared/api/daemon.generated.ts` (`make schema-daemon`), `apps/web/src/i18n.generated.d.ts` and the colocated `i18n/*.namespace.generated.ts` files (`pnpm --filter web gen:i18n`), `.agents/skills/openspec-*` (`pnpm openspec update`), `.agents/plugins/metabox/mcp_config.json` and the `[mcp_servers.*]` tables of `.codex/config.toml` (`make harness`, from `.mcp.json`). `.claude/settings.json` blocks Claude's edits to the fully generated files; for other clients and `.codex/config.toml` the pre-commit hook and the freshness tests in `make test` catch a hand edit, and `make harness-check` on pre-push and in CI catches the MCP configs.
- The repository language is English: code, comments, commit messages, documentation, ADRs, the PRD. README, CONTRIBUTING, docs/Development, docs/Maintaining and docs/Recovery have Russian copies (`README.ru.md`, `CONTRIBUTING.ru.md`, `docs/Development.ru.md`, `docs/Maintaining.ru.md`, `docs/Recovery.ru.md`), updated in the same commit as the English file. Text shown to users lives in the i18n dictionaries, in English and Russian.
- Keep personal instructions in `AGENTS.local.md` at the repository root or in a project folder. Git ignores these files via `*.local.*`. See [client setup](./docs/Development.md#shared-agent-harness).
- Do not read or edit `.env*` and `.claude/settings.local.json`: they hold secrets. Claude Code enforces this in `.claude/settings.json`; in other clients only this rule does.

## Context hygiene

- Do not copy repository rules into the agent's global user instructions, or the other way round.
- Do not duplicate the same list of paths in several configs without need. Claude tool permissions live in `.claude/settings.json`; Codex uses its own sandbox settings in `.codex/config.toml`; Antigravity has no project permission settings. Their enforcement differs; see [Development](./docs/Development.md#codex) and [Development](./docs/Development.md#antigravity).
- Connect external plugins only when their features are actually needed; do not describe their behaviour in the canonical sources.
