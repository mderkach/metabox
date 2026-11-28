# ADR-0097. Keep one home per agent setting and generate the client MCP configs from `.mcp.json`

- Status: Accepted
- Date: 2026-11-28
- Deciders: repository owner

## Context and problem statement

The repository is worked on from three agent clients: Claude Code, Codex and Antigravity. Rules live in `AGENTS.md`, skills in `.agents/skills/`. The development MCP servers (Playwright, Context7, Chrome DevTools) were declared by hand in each client's own format: `.mcp.json` for Claude Code, `.codex/config.toml` for Codex and, since Antigravity was added, `.agents/plugins/metabox/mcp_config.json`. The only guard against the copies drifting was a manual "check MCP launch settings" step in the development guide. The Antigravity plugin also carried its own rule file that restated parts of `AGENTS.md` and was the only place telling an agent to read the personal `AGENTS.local.md`, so Codex and Antigravity followed different instructions.

There is no cross-client standard for MCP declarations, permissions or hooks. Antigravity reads project MCP servers only from a workspace plugin, and its schema has no HTTP headers. Codex has no import of another instruction file.

Out of scope: permissions and hooks, which stay client-specific.

## Decision drivers

- Every client sees the same rules, personal rules, skills and MCP servers.
- One file to edit per setting; a drifted copy fails a check instead of being found by hand.
- No new dependency and no new abstraction beyond what the clients force.

## Considered options

1. **Keep hand-written copies and a manual check.** Nothing to build. The three MCP copies drift silently, and client-specific rule files keep growing. **Rejected.**
2. **A third-party rules and config synchroniser that renders every client's files from its own manifest.** Covers more clients. Adds a dependency, a manifest format in its own syntax and a fourth place to learn, for three clients and three servers. **Rejected.**
3. **`.mcp.json` as the source, a stdlib Python script that writes the other two configs and checks them, and every rule in `AGENTS.md`.** `.mcp.json` is already read by Claude Code unchanged. The script follows the existing `.github/scripts` pattern of pin and link checks. **Chosen.**

## Decision outcome

- `.mcp.json` is the only hand-edited MCP declaration. `make harness` writes `.agents/plugins/metabox/mcp_config.json` and the `[mcp_servers.*]` tables at the end of `.codex/config.toml`; settings above those tables stay hand-written.
- The generator fails instead of guessing on what a client cannot express: an unknown server key, a transport other than stdio or Streamable HTTP, a variable inside `env`, a header that Codex cannot take from a variable, a literal header for Antigravity. A header whose whole value is a variable is dropped for Antigravity, because it carries a personal key and the server answers without it.
- `make harness-check` fails when a generated copy differs from `.mcp.json` or a skill in `.agents/skills/` has no working link in `.claude/skills/`. It runs on pre-push and in CI.
- The Antigravity plugin holds only `plugin.json` and the generated MCP config. Rules that applied to every client but sat in the plugin rule move to `AGENTS.md`: read `AGENTS.local.md` at the start of a session, do not read or edit `.env*` and `.claude/settings.local.json`, the name of the OpenSpec skill in clients without `/os:` or `$openspec-` commands.
- Automatic loading of `AGENTS.local.md` stays a personal choice: `@AGENTS.local.md` in `CLAUDE.local.md` for Claude Code, a link in `.agents/rules/` for Antigravity. The rule in `AGENTS.md` covers clients without either.

## Consequences

### Positive

- An MCP version bump is one edit plus `make harness`; a forgotten regeneration fails pre-push.
- Codex and Antigravity read the same instructions as Claude Code; there is no client-only rule file.

### Negative

- `.codex/config.toml` is partly generated: its MCP tables must stay at the end, which the script enforces.
- Context7 in Antigravity runs without a key, with anonymous rate limits.
- Reading `AGENTS.local.md` in Codex depends on the agent following a rule, not on the client loading the file.

### Neutral or deferred

- Permissions and hooks are not unified; no client format exists to generate them into.
- A fourth client gets a writer in the same script when it is added.

## Compatibility, migration and rollback

The generated files match the previous hand-written ones byte for byte, apart from a marker line in `.codex/config.toml`. Rollback: remove the `harness` targets, the pre-push job and the CI step; the files stay valid hand-written configs.

## Validation

- `make harness-check` passes on a clean tree and fails after editing a version in `.mcp.json` without `make harness`.
- The governed files: [the generator](../../.github/scripts/agent-harness.py), [`.mcp.json`](../../.mcp.json), [the Codex config](../../.codex/config.toml), [the Antigravity plugin config](../../.agents/plugins/metabox/mcp_config.json), the `harness` and `harness-check` targets in the [`Makefile`](../../Makefile), the `harness` job in [`lefthook.yml`](../../lefthook.yml) and the step in [CI](../../.github/workflows/ci.yml).
- In each client, a fresh session lists the three MCP servers and the shared skills.

## Links

- [Development: shared agent harness](../Development.md#shared-agent-harness)
- [ADR-0081](./ADR-0081-keep-behaviour-specs-and-changes-in-openspec.md)
