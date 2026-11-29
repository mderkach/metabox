# ADR-0097. Keep one home per agent setting and generate the client MCP configs from `.mcp.json`

- Status: Accepted
- Date: 2026-11-29
- Deciders: repository owner

## Context and problem statement

The repository is worked on from three agent clients: Claude Code, Codex and Antigravity. Rules live in `AGENTS.md`, skills in `.agents/skills/`. The development MCP servers (Playwright, Context7, Chrome DevTools) were declared by hand in each client's own format: `.mcp.json` for Claude Code, `.codex/config.toml` for Codex and, since Antigravity was added, `.agents/plugins/metabox/mcp_config.json`. The only guard against the copies drifting was a manual "check MCP launch settings" step in the development guide. The Antigravity plugin also carried its own rule file that restated parts of `AGENTS.md` and was the only place telling an agent to read the personal `AGENTS.local.md`, so Codex and Antigravity followed different instructions.

There is no cross-client standard for MCP declarations, permissions or hooks. Antigravity reads project MCP servers only from a workspace plugin and prompts for secret variables declared in `variables`. Codex expands bearer tokens via `bearer_token_env_var` and has no import of another instruction file.

Out of scope: permissions and hooks, which stay client-specific.

## Decision drivers

- Every client sees the same rules, personal rules, skills and MCP servers.
- One file to edit per setting; a drifted copy, broken skill link or broken `AGENTS.md` route fails a check instead of being found by hand.
- Personal API keys never enter committed configs.
- No new dependency and no new abstraction beyond what the clients force.

## Considered options

1. **Keep hand-written copies and a manual check.** Nothing to build. The three MCP copies drift silently, and client-specific rule files keep growing. **Rejected.**
2. **A third-party rules and config synchroniser that renders every client's files from its own manifest.** Covers more clients. Adds a dependency, a manifest format in its own syntax and a fourth place to learn, for three clients and three servers. **Rejected.**
3. **`.mcp.json` as the source, a stdlib Python script that writes the other two configs and checks harness integrity, and every rule in `AGENTS.md`.** `.mcp.json` is already read by Claude Code unchanged. The script follows the existing `.github/scripts` pattern of pin and link checks. **Chosen.**

## Decision outcome

- `.mcp.json` is the only hand-edited MCP declaration. `make harness` writes `.agents/plugins/metabox/mcp_config.json` and the `[mcp_servers.*]` tables at the end of `.codex/config.toml`; settings above those tables stay hand-written.
- For Streamable HTTP headers containing `${VAR}` placeholders (such as `Authorization: Bearer ${CONTEXT7_API_KEY}`):
  - Codex receives `bearer_token_env_var = "CONTEXT7_API_KEY"` (or `env_http_headers` for non-Bearer whole-variable headers).
  - Antigravity receives the `headers` map unchanged plus a generated `variables` list (`[{ "name": "CONTEXT7_API_KEY" }]`), so Antigravity prompts for the key and stores it outside the repository.
- The generator fails instead of guessing on what a client cannot express: an unknown server key, a transport other than stdio or Streamable HTTP, a variable inside `env`, or a header pattern Codex cannot express.
- `make harness-check` runs the unit tests (`.github/tests/test_agent_harness.py`) and fails on MCP drift, a skill in `.agents/skills/` missing `SKILL.md` or a working symlink in `.claude/skills/`, or a broken relative link or anchor in a project `AGENTS.md` router. It also emits non-blocking size-budget warnings when a project `AGENTS.md` chain exceeds 24 KiB or an editable `SKILL.md` exceeds 12 KiB (generated `openspec-*` skills are reported separately). It runs on pre-push and in CI.
- `make prepare` (invoked by `pnpm install` locally and skipped when `CI` is set) installs Git hooks and syncs the MCP configs.
- The Antigravity plugin holds only `plugin.json` and the generated MCP config. Shared rules live in `AGENTS.md`: read the root and project `AGENTS.local.md` if present, read the guide sections named in the project's condition table, do not read or edit `.env*` and `.claude/settings.local.json`, and use the `openspec-propose` skill in clients without `/os:` or `$openspec-` commands.
- Neither Codex nor Antigravity loads `AGENTS.local.md` automatically; the rule in root `AGENTS.md` covers both root and project `AGENTS.local.md` files. Claude Code can additionally load them eagerly via `@AGENTS.local.md` in a matching personal `CLAUDE.local.md`.

## Consequences

### Positive

- An MCP change is one edit in `.mcp.json` plus `make harness`; forgotten regeneration, broken skill links and broken `AGENTS.md` routes fail `make harness-check`.
- All three clients authenticate to Context7 with the same `${CONTEXT7_API_KEY}` placeholder without committing any secret.
- Claude Code, Codex and Antigravity read the same rules and section-scoped guide routes; there is no client-only rule file.

### Negative

- `.codex/config.toml` is partly generated: its MCP tables must stay at the end, which the script enforces.
- Reading `AGENTS.local.md` in Codex and Antigravity depends on the agent following the rule in `AGENTS.md`, not on the client loading the file.
- Antigravity workspace plugins must be enabled per workspace (with `CONTEXT7_API_KEY` supplied on enable).

### Neutral or deferred

- Permissions and hooks are not unified; no client format exists to generate them into.
- A fourth client gets a writer in the same script when it is added.

## Compatibility, migration and rollback

Rollback: remove the `harness`, `harness-check` and `prepare` targets, the pre-push job and the CI step; `.mcp.json`, `.codex/config.toml` and `.agents/plugins/metabox/mcp_config.json` stay valid hand-written configs.

## Validation

- `make harness-check` runs `.github/tests/test_agent_harness.py` and passes on a clean tree; it fails on MCP drift, missing `SKILL.md`, broken `.claude/skills/` symlinks or broken links/anchors in project `AGENTS.md` routers.
- The governed files: [the generator](../../.github/scripts/agent-harness.py), [its tests](../../.github/tests/test_agent_harness.py), [`.mcp.json`](../../.mcp.json), [the Codex config](../../.codex/config.toml), [the Antigravity plugin config](../../.agents/plugins/metabox/mcp_config.json), the `harness`, `harness-check` and `prepare` targets in the [`Makefile`](../../Makefile), the `harness` job in [`lefthook.yml`](../../lefthook.yml) and the step in [CI](../../.github/workflows/ci.yml).
- Verified live in Codex and Antigravity: all three MCP servers (`context7` with `CONTEXT7_API_KEY`, `playwright`, `chrome-devtools`) answer read-only calls and the shared skills in `.agents/skills/` are discovered.

## Links

- [Development: shared agent harness](../Development.md#shared-agent-harness)
- [ADR-0081](./ADR-0081-keep-behaviour-specs-and-changes-in-openspec.md)
