**English** · [Русский](./Development.ru.md)

# Development

How to build metabox from source, run the test bench and run the checks. How to send a change: [`CONTRIBUTING.md`](../CONTRIBUTING.md). Releases and other maintainer tasks: [`Maintaining.md`](./Maintaining.md).

## Quick start

```sh
pnpm install
make dev-mock
```

`pnpm install` installs the dependencies and the git hooks. `make dev-mock` starts the Vite dev server on mock data: the panel works without a router, a daemon or sing-box. Open the address Vite prints.

## Shared agent harness

Rules and requirements are shared across clients: root and project `AGENTS.md` files, `docs/PRD.md`, the behaviour specs in `openspec/specs/` and project guides. Claude Code, Codex and Antigravity get the same rules, skills and MCP servers. Each of them has one home; a client that cannot read it there gets a link or a generated copy:

| What           | Home                                            | Claude Code                                                                          | Codex                                                                | Antigravity                                                          |
| -------------- | ----------------------------------------------- | ------------------------------------------------------------------------------------ | -------------------------------------------------------------------- | -------------------------------------------------------------------- |
| Rules          | `AGENTS.md`, root and project                   | `CLAUDE.md` imports it                                                               | reads it                                                             | reads it                                                             |
| Personal rules | `AGENTS.local.md`, root and project, not in git | the rule in `AGENTS.md`; `@AGENTS.local.md` in a matching `CLAUDE.local.md` loads it | the rule in `AGENTS.md` makes the agent read it                      | the rule in `AGENTS.md` makes the agent read it                      |
| Skills         | `.agents/skills/`                               | links in `.claude/skills/`                                                           | reads it                                                             | reads it                                                             |
| MCP servers    | [`.mcp.json`](../.mcp.json)                     | reads it                                                                             | `[mcp_servers.*]` in `.codex/config.toml`, written by `make harness` | `.agents/plugins/metabox/mcp_config.json`, written by `make harness` |

To change an MCP server, edit `.mcp.json`, run `make harness` and commit the three files together. `make harness-check` runs on pre-push and in CI: it runs the harness tests and fails on MCP drift, a skill in `.agents/skills/` missing `SKILL.md` or a working link in `.claude/skills/`, or a broken link or anchor in a project `AGENTS.md`. Skills in `.agents/skills/` come from three sources: repo-authored (`create-adr`, `frontend-lint`), generated (`openspec-*`, rebuilt by `pnpm openspec update`) and imported/adapted skills whose provenance is recorded in [`skills-lock.json`](../skills-lock.json) (`skills-lock.json` records provenance, not identity after local edits). Skills that need Claude live in `.claude/skills/` only.

For frontend work, use the condition table in [`apps/web/AGENTS.md`](../apps/web/AGENTS.md), which routes to the design system and relevant guides. Lint-rule tests run in the Node `tooling` project; ordinary `pnpm --filter web test` already includes it. For work on those rules alone, run `pnpm --filter web exec vitest run --project tooling`.

After updating a branch, check ADR number uniqueness. Permissions, authentication and hooks remain client-specific; matching MCP declarations do not prove server connectivity. Plugin installation and personal configuration changes are outside the shared harness.

OpenSpec, the tool that keeps the specs and the changes in progress, is a dev dependency: run it as `pnpm --silent openspec <command>`. The script turns off its anonymous usage telemetry, which is on by default; CI turns it off by itself. To turn it off for calls that bypass the script, run `pnpm --silent openspec config set telemetry.enabled false` once: the setting is stored in the user's OpenSpec config, not in the repository.

## Claude Code

Claude Code reads [`CLAUDE.md`](../CLAUDE.md) (which imports `AGENTS.md`), [`.mcp.json`](../.mcp.json) directly and the shared skills through symlinks in `.claude/skills/`. Tool permissions and generated-file edit denials live in [`.claude/settings.json`](../.claude/settings.json).

Set `CONTEXT7_API_KEY` in your ignored `.claude/settings.local.json`:

```json
{ "env": { "CONTEXT7_API_KEY": "your-key" } }
```

To load a root or project `AGENTS.local.md` eagerly, put `@AGENTS.local.md` in a matching `CLAUDE.local.md` (ignored by `*.local.*` in `.gitignore`).

## Codex

Open the repository or its worktree in Codex, or run `codex` from its root. Codex reads the root and project `AGENTS.md` files directly. Trust the project to load [`.codex/config.toml`](../.codex/config.toml); personal model and plugin choices remain in your user configuration.

`make harness` generates the `[mcp_servers.*]` tables from [`.mcp.json`](../.mcp.json). Edit settings above those tables by hand. Playwright and Chrome DevTools use `pnpx` with `@latest`, so Node.js and `pnpx` must be on the Codex process's PATH. Chrome DevTools launches an installed Chrome when the first browser tool needs it.

Give the Codex process the raw Context7 key as `CONTEXT7_API_KEY`. The generated `bearer_token_env_var` setting adds the `Bearer` prefix. Set the variable before launching `codex` or the desktop app. A terminal export only reaches processes launched from that shell.

After `make harness` changes the config, start a fresh Codex chat in the same trusted worktree. From that worktree, check the registered servers and the Context7 authentication setting:

```sh
codex mcp list
codex mcp get context7
```

To verify connectivity in the new chat, call Context7's `resolve-library-id` for React, Playwright's `browser_tabs` with `action: list`, and Chrome DevTools' `list_pages`. Check that the skills list matches the shared skill directories in `.agents/skills/`.

Codex defaults to `workspace-write` with approvals on request. Claude's command allowlist and per-tool file denials do not transfer to Codex: this config does not enforce equivalent secret-file read denials or generated-file edit denials. Follow [the repository rules](../AGENTS.md), keep credentials outside the worktree and use the generators for generated files. Existing Git hooks still check staged changes. Managed permission policies and explicit client overrides can further constrain access.

Claude's OMC session hook and wiki require its own plugin runtime. They are not installed by this config. OMX is optional user tooling, and its CLI/tmux workflows require that runtime; the project setup also works with native Codex tools. Codex does not load `AGENTS.local.md` by itself; the root `AGENTS.md` tells the agent to read the root file at the start of a session and a project's file when working in its folder. Configuration and discovery details: [Codex configuration](https://learn.chatgpt.com/docs/config-file/config-basic), [MCP](https://learn.chatgpt.com/docs/extend/mcp?surface=cli) and [skills](https://learn.chatgpt.com/docs/build-skills).

## Antigravity

Open the repository or its worktree in Antigravity. It discovers the root and project `AGENTS.md` files, the shared skills in `.agents/skills/` and the workspace plugin in [`.agents/plugins/metabox/`](../.agents/plugins/metabox/plugin.json). The plugin provides the shared MCP servers for this worktree.

[`mcp_config.json`](../.agents/plugins/metabox/mcp_config.json) is written from [`.mcp.json`](../.mcp.json) by `make harness`. Playwright and Chrome DevTools use `pnpx` with `@latest`, so Node.js and `pnpx` must be on the Antigravity process's PATH; Chrome DevTools launches an installed Chrome when the first browser tool needs it. Antigravity asks for `CONTEXT7_API_KEY` when enabling the plugin and adds the `Bearer` prefix from the generated header.

1. Copy an API key from the [Context7 dashboard](https://context7.com/dashboard).
2. Enable the workspace plugin `metabox` in the interactive CLI (`/plugin` → **Installed** → `metabox`) or in Antigravity App (**Customizations → Installed**, when workspace plugins are listed).
3. Paste the raw key in the `CONTEXT7_API_KEY` field and save; Antigravity stores it outside the repository.
4. In a fresh session, verify `metabox_context7` (`resolve-library-id` for React), `metabox_playwright` (`browser_tabs` with `action: list`), `metabox_chrome-devtools` (`list_pages`), and that the skills list matches the shared skill directories in `.agents/skills/`.

The workspace plugin needs the key before enabling its MCP servers. [MCP credential setup in Antigravity](https://antigravity.google/docs/plugins/#mcp-tools-and-credential-setup)

Antigravity does not load `AGENTS.local.md` by itself; the root `AGENTS.md` tells the agent to read the root file at the start of a session and a project's file when working in its folder.

Claude's `.claude/settings.json` command allowlist and file read/edit denials do not transfer to Antigravity: follow [the repository rules](../AGENTS.md), keep credentials outside the worktree and use the generators for generated files. Existing Git hooks still check staged and pushed changes. Instructions that name Claude or Codex slash commands (`/os:*`, `$openspec-*`, `/impeccable *`) map to the corresponding skills; run independent panel critiques through a subagent.

## Repository layout

A monorepo. Each project keeps its code, manifest, rules (`AGENTS.md`) and guides in its own folder. The [`Makefile`](../Makefile) ties the build together; the JS packages are a pnpm workspace.

| Project           | Folder             | What it is                                                                      |
| ----------------- | ------------------ | ------------------------------------------------------------------------------- |
| Daemon `metaboxd` | `apps/metaboxd/`   | Go, module `metabox`. Owns the config files and serves the embedded panel       |
| Frontend          | `apps/web/`        | Vite and React, a pnpm workspace package. Built into the daemon binary          |
| Schema generator  | `tools/schemagen/` | Go, a separate module. Builds the config schema from the sing-box-extended code |

Other folders: the test bench is in `.devcontainer/`, the router package files in `apps/metaboxd/package/`, CI in `.github/workflows/`.

## Prerequisites

- Go: the version is in [`.go-version`](../.go-version).
- Node.js and pnpm: the `engines` and `packageManager` fields in [`package.json`](../package.json).
- Docker: for the test bench and the package build. The package is built with apk-tools 3, which runs only in the container.

Git hooks: `pnpm install` installs them through the `prepare` script in `package.json`; `make hooks` reinstalls them.

There is no Go module at the repository root. Run Go build, generation and lint through `make` from the root. Daemon tests can also run directly: `cd apps/metaboxd && go test ./...`.

## Commands

Run `make help` from the repository root to list all Make targets with their descriptions.

Build and generation:

| Command              | What it does                                                                                                                                                        |
| -------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `make daemon`        | builds the panel and the daemon for the current machine into `dist/metaboxd`                                                                                        |
| `make daemon-device` | builds the panel and the daemon for the router (`linux/arm64`, no cgo) into `dist/metaboxd-linux-arm64`                                                             |
| `make daemon-target` | builds the daemon inside the dev container; on macOS `make daemon` gives a darwin binary                                                                            |
| `make package`       | builds the `dist/metaboxd.apk` package                                                                                                                              |
| `make schema`        | regenerates the config schema and panel field catalog in `apps/web/src/shared/api/` and the MCP field reference in `apps/metaboxd/internal/mcp/fields.generated.go` |
| `make schema-daemon` | reprints the daemon contract for the panel into `apps/web/src/shared/api/daemon.generated.ts`                                                                       |
| `make clean`         | removes `dist/`, the frontend build and the static files copied into the daemon                                                                                     |

Frontend without the test bench:

| Command         | What it does                                          |
| --------------- | ----------------------------------------------------- |
| `make dev`      | Vite dev server using an already running daemon       |
| `make dev-mock` | dev server on mock data: no daemon or sing-box needed |

Checks:

| Command             | What it does                         |
| ------------------- | ------------------------------------ |
| `make test`         | daemon, generator and frontend tests |
| `make lint`         | golangci-lint over both Go modules   |
| `pnpm lint`         | oxlint over the whole repository     |
| `pnpm format`       | oxfmt over the whole repository      |
| `pnpm format:check` | format check without changes         |
| `make hooks`        | reinstalls the git hooks             |

`pnpm lint` runs only from the root: the Tailwind plugin looks for the frontend config relative to the current directory. The full list of checks before committing: [`CONTRIBUTING.md`](../CONTRIBUTING.md#checks-before-committing).

The config schema is generated from the sing-box-extended version pinned in the `replace` block of `tools/schemagen/go.mod`. How the pin is updated: [`Maintaining.md`](./Maintaining.md#sing-box-extended-updates).

## Test bench

The test bench is OpenWrt in a container. It runs procd, sing-box and the panel installed from the package, with wired, guest and external networks ([ADR-0023](./adr/ADR-0023-build-the-bench-from-the-device-firmware.md)).

On the bench the panel listens on port 8080; on a router it is 8088. The bench sets its own port in `.devcontainer/target/files/etc/config/metabox`.

| Command                      | What it does                                                                                                          |
| ---------------------------- | --------------------------------------------------------------------------------------------------------------------- |
| `make stand-base`            | builds the bench base from the BPI-R4 firmware image from downloads.openwrt.org                                       |
| `make up`                    | starts the bench; panel at `http://localhost:8080`, Clash API on 9090; on a Linux host at `http://192.168.210.2:9090` |
| `make up-dev`                | the same plus the Vite dev server with HMR on 5173                                                                    |
| `make down`                  | stops the bench                                                                                                       |
| `make stand-reset`           | resets the bench sing-box config to the reference from the image                                                      |
| `make sh`, `make target-sh`  | shell in the dev container and in the OpenWrt container                                                               |
| `make apply-check`           | runs the Apply cycle on the bench                                                                                     |
| `make reach-check`           | checks that the panel answers from the bench local networks and not from the external one                             |
| `make dataplane-check`       | checks LAN traffic interception; needs a privileged container and a kernel with tproxy                                |
| `make update-rollback-check` | checks core and `metaboxd` update rollback paths on the running OpenWrt test bench                                    |

On a Linux host a request to the published port 9090 reaches the bench from the guest network gateway, an address inside the guest subnet, so the bench firewall refuses it as it refuses guest clients ([ADR-0083](./adr/ADR-0083-close-the-bench-guest-zone-like-a-router-guest-network.md)); the Clash API answers on the wired network address, and from the dev container.

Bench variables are set in `.devcontainer/.env`. The file is not committed. Both docker compose and `make` read it, so `make package` builds for the same architecture the bench runs on. Without `.env`, the bench uses the public OpenWrt image, the same as CI.

| Variable             | Default                                       | Purpose                                                                           |
| -------------------- | --------------------------------------------- | --------------------------------------------------------------------------------- |
| `METABOX_BASE_IMAGE` | `openwrt/rootfs:aarch64_generic-25.12.4`      | bench base; after `make stand-base`, `metabox/openwrt-device:latest`              |
| `DEVICE_IMAGE_URL`   | BPI-R4 release image from filogic             | the device image `make stand-base` takes the root file system from                |
| `DAEMON_BINARY`      | `dist/metaboxd-linux-arm64`                   | the binary the package is built from                                              |
| `OPENWRT_PLATFORM`   | `linux/aarch64_generic`                       | image platform: the public rootfs has a non-standard one, so it is set explicitly |
| `PKG_VERSION`        | from `VERSION`: `0.1.0-rc.2` → `0.1.0_rc2-r0` | package version: apk writes a semver pre-release as an `_rcN` suffix              |
| `PKG_ARCH`           | empty: the architecture of the base image     | package architecture; the release sets the router's `aarch64_cortex-a53`          |
| `APK_SIGN_KEY`       | empty: the package is unsigned                | path to the private key that signs the package                                    |

`PKG_ARCH` and `APK_SIGN_KEY` are read only by `make`. The release sets them; the bench builds without them.

The sing-box-extended release installed on the bench is not a variable: the version and the sha256 of each architecture are pinned in [`sing-box-extended.sha256`](../sing-box-extended.sha256), a `sha256sum` file. The bench Dockerfile downloads the package for the base architecture and checks it with `sha256sum -c`; `metaboxd` depends on `sing-box-extended` of that version or newer. [`install.sh`](../install.sh) carries the same version and the router hash as literals, and `make singbox-pin-check` (also run by CI) fails if they differ from the file.

### Checking `install.sh`

Run the script in a container from the device image, never on the router. The container has no procd, so create the lock directories first. The script installs the fork and `metaboxd` from the published feed:

```sh
make stand-base
docker run -d --name install-check --platform linux/aarch64_generic -v "$PWD/install.sh:/install.sh:ro" metabox/openwrt-device:latest sleep 3600
docker exec install-check sh -c 'mkdir -p /var/lock /var/run && sh /install.sh --lang en'
```

Run it a second time with `docker exec install-check /etc/init.d/sing-box enable` before it: the script must report the enabled fork service and, without a terminal, print the stop commands instead of the plain start hint. With a terminal (`docker exec -it`) it asks before disabling the service. Remove the container with `docker rm -f install-check`.

### HTTP Apply test on the CI bench

The CI integration job also runs `go test -tags integration -run TestApplyHTTPOnEphemeralBench -count=1 -v -timeout 5m .` from `apps/metaboxd` against its disposable target. The test checks HTTP Apply, confirmation, rejection without a write, timeout rollback, daemon restart and an interrupted write.

It needs `CI=true` and `METABOX_EPHEMERAL_BENCH=1`: it changes the config and restarts the daemon, so do not enable it on your own bench. `make apply-check` stays the independent environment check. Container tests do not prove recovery from a power loss or directory `fsync` on a router's overlayfs ([ADR-0067](./adr/ADR-0067-test-http-apply-on-the-disposable-ci-bench.md)).

## Package for the router

`make package` builds the package with the same Docker stage that installs the panel on the bench, so the two cannot differ.

The package architecture comes from the bench base image. It must match `/etc/apk/arch` on the router, otherwise apk refuses the package. For mediatek/filogic routers (`aarch64_cortex-a53`), build the base from the firmware image first. Without `METABOX_BASE_IMAGE` the package is built for `aarch64_generic`.

```sh
pnpm install
make stand-base
make package METABOX_BASE_IMAGE=metabox/openwrt-device:latest
```

The package version comes from the [`VERSION`](../VERSION) file in semver: `0.1.0-rc.2` becomes `0.1.0_rc2-r0` ([ADR-0050](./adr/ADR-0050-version-releases-by-semver-and-derive-the-apk-version.md)).

Copy `dist/metaboxd.apk` and a [sing-box-extended](https://github.com/shtorm-7/sing-box-extended/releases) package of the same architecture to the router. dropbear on OpenWrt has no sftp server, so `scp` needs `-O`:

```sh
scp -O dist/metaboxd.apk sing-box-extended_1.14.10-extended-2.7.6_openwrt_aarch64_cortex-a53.apk root@192.168.1.1:/tmp/
```

On the router (the same for updates):

```sh
apk add --allow-untrusted /tmp/sing-box-extended_*.apk /tmp/metaboxd.apk
```

`--allow-untrusted` is needed because a package from `make package` is not signed. A package installed from a file is pinned to it; how to switch back to the repository is in the README, "Update and removal".
