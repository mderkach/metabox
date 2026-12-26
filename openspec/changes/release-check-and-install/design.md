# Release check and installation design

## Context

See [proposal.md](proposal.md) for motivation and [specs/setup/spec.md](specs/setup/spec.md) for AC-81 and AC-82. Current facts in `main` that constrain the design:

- **Package dependency and post-upgrade.** `.devcontainer/target/Dockerfile` builds `metaboxd.apk` ([ADR-0011](../../../docs/adr/ADR-0011-ship-the-daemon-as-an-apk-package.md)) with `depends:sing-box-extended>=<fork>` (derived from `sing-box-extended.sha256`, with `-extended-` mapped to `.`) and `--script post-upgrade:apps/metaboxd/package-scripts/post-upgrade`, which runs `/etc/init.d/metaboxd restart` when `metaboxd` is running.
- **Release assets and feed layout.** `.github/scripts/publish-release.sh` and `.github/scripts/release-bundle.py` publish four files per GitHub Release (`metaboxd-<ver>.apk`, `metaboxd-<ver>.apk.sha256`, `metabox-release.pem`, `install.sh`) ([ADR-0051](../../../docs/adr/ADR-0051-publish-releases-from-a-tag-workflow-and-sign-the-apk.md), [ADR-0068](../../../docs/adr/ADR-0068-persist-the-verified-release-bundle-before-publication.md)). `.github/workflows/apk-repo.yml` builds signed `packages.adb` indexes for `site/apk/stable` and `site/apk/testing` ([ADR-0057](../../../docs/adr/ADR-0057-publish-the-apk-repository-on-github-pages-rebuilt-from-releases.md)). `install.sh` writes `/etc/apk/keys/metabox-release.pem` and `/etc/apk/repositories.d/metabox.list` ([ADR-0058](../../../docs/adr/ADR-0058-install-on-a-clean-router-with-a-script-on-top-of-the-apk-repository.md)). `sing-box-extended.sha256` at the repository root pins the fork version and per-architecture hashes ([ADR-0082](../../../docs/adr/ADR-0082-count-seven-schema-registries-and-pin-the-bench-sing-box-by-file.md)), but is not yet attached to GitHub Releases or copied to the Pages channels.
- **Router filesystems and clock.** On OpenWrt `/var` is a symlink to `/tmp` (`tmpfs` in RAM, cleared on every reboot), and the router has no real-time clock ([ADR-0002](../../../docs/adr/ADR-0002-apply-protocol-and-config-ownership.md)). A `sing-box-extended` `.apk` is ~33 MB compressed (~70 MB unpacked); `metaboxd` is ~5.5 MB.
- **Router-originated traffic and core cache lock.** When interception is active, `metabox_output_redir` in `apps/metaboxd/package/etc/init.d/metabox-singbox` redirects router-originated TCP into the core unless the socket carries `SO_MARK = self_mark` (`apps/metaboxd/internal/diag/mark_linux.go`). The pinned fork's Clash API has no generic proxy-tunneling endpoint, and most router configs have no local `socks` or `http` inbound per outbound. The fork has `sing-box tools connect -c <cfg> -D <dir> -o <tag> <host:port>`, whose `Box.PreStart()` opens `experimental.cache_file` with an exclusive bbolt lock (`10 × 1s` timeout) that collides with the running core unless pointed at a separate copy of `cache.db`.
- **Panel shell and SPA caching.** `apps/metaboxd/internal/webui/webui.go` serves `index.html` with `Cache-Control: no-cache` and Vite hashed chunks as `immutable`. `apps/web/src/features/Daemon/DaemonControl/api/DaemonControl.api.ts` already detects a restarted daemon by `Status.Instance`, and `apps/metaboxd/internal/auth/auth.go` persists cookie sessions in `<state-dir>/sessions.json` ([ADR-0052](../../../docs/adr/ADR-0052-protect-the-panel-with-an-optional-password-and-a-cookie-session.md)).

## Goals / Non-Goals

**Goals:**

- Keep `apk`'s package database (`/lib/apk/db/installed`) and signature verification authoritative for every `metaboxd` install and rollback, regardless of whether the `.apk` came from the subscribed feed, GitHub Releases or a browser upload.
- Keep the installed core version aligned with metabox's tested pin (`sing-box-extended.sha256`), verified by SHA-256 before `apk` runs and guarded by an Apply confirmation window.
- Route all daemon internet traffic (release checks, package downloads and the daily rule set catalog refresh of [ADR-0034](../../../docs/adr/ADR-0034-keep-the-rule-set-catalog-in-the-daemon-and-refresh-it-daily.md)) through one explicit setting (`direct` or a chosen outbound), without silent fallback.
- Refuse transfers up front on low RAM or disk space, reporting exact `needed` and `available` byte counts, and never stage downloads on `/overlay`.

**Non-Goals:**

- Re-signing `sing-box-extended` into the project `apk` feed (rejected in [ADR-0058](../../../docs/adr/ADR-0058-install-on-a-clean-router-with-a-script-on-top-of-the-apk-repository.md)).
- Offering fork releases newer than the metabox release pin, or hot-updating the embedded form schema ([ADR-0044](../../../docs/adr/ADR-0044-catch-schema-drift-in-ci-and-at-runtime.md)).
- Adding third-party Go dependencies to `apps/metaboxd/go.mod`.

## Design brief

- **Job, audience and mode.** Operate, for both the router owner who knows the schema and a newcomer maintaining the router without SSH. Within Settings → System, the operator checks what versions of `metabox` and the core are running, optionally turns on daily release checks, chooses how the daemon reaches the internet (shared with the rule set catalog), and installs an available update or a manually downloaded `.apk` knowing an unresponsive update rolls back automatically.
- **Placement and visual hierarchy.** Follow the [panel design system](../../../apps/web/docs/guides/Design.md) and the growth plan in the [archived `settings-screen` design](../archive/2026-12-06-settings-screen/design.md) across two entry points:
  - **Sidebar footer badge and release-notes modal:** when a newer release is available, show a compact **`Update to <ver>`** button beside the running `metaboxd` version in the sidebar footer. Clicking it (or clicking **`Update`** in Settings → System) opens a modal with the version delta, source badge, scrollable release changelog (`notes`), brief restart/auto-rollback explanation (or the active draft/Apply block reason), a link to `Settings → System`, and **`Cancel`** / **`Update`** actions.
  - **Settings → System → Updates card:** expand the existing `Versions` card in `apps/web/src/pages/Settings/ui/SettingsSystem.tsx` (`col-start-1 row-start-2` at `@min-[100rem]/settings`, below `DaemonServiceControl` and beside `DataplaneSettings`) into **Updates** rather than adding a fourth section. Keep `Access → Agents → System` in DOM and keyboard order across breakpoints. Set version strings, hashes and byte counts in `Fira Code Variable` (`mono`), labels and explanations in `Geist Variable`. Show `Panel` (`metaboxd`) and `Core` rows with `installed` and `latest` columns side by side (a dash when checks are off and no check has run), keeping `Form schema` (with any [ADR-0044](../../../docs/adr/ADR-0044-catch-schema-drift-in-ci-and-at-runtime.md) drift note) and the read-only `Config` path below them.
- **Interaction and boundaries.**
  - **Check and route controls:** an opt-in switch for daily automatic checks (off by default), a Check now secondary button (available even while automatic daily checks stay off), and one shared `Daemon internet requests` selector (`Direct` or a configured proxy outbound/group from the applied config, with help text stating that it governs both release checks/downloads and the rule set catalog).
  - **Draft and transaction gates:** while `selectConfigDirty` (`apps/web/src/entities/Config/model/Config.selectors.ts`) is true, all install buttons and manual `.apk` upload are disabled with inline explanation `"Apply or discard your changes first"` (and a link back to the active editor/Apply bar). Competing config or dataplane Apply transactions also disable install actions.
  - **Single `Update` action with automatic dependency-safe orchestration:** neither the modal nor the Updates card splits installation into separate "Update core" and "Update panel" buttons — both expose one primary **`Update`** button (alongside secondary **`Upload .apk…`** in the Updates card for offline/manual `metaboxd` packages). Under the hood, when a newer `metabox` release also bumps the pinned core version (`depends:sing-box-extended>=<fork>`), confirming **`Update`** installs the core first, opens the `confirm_window_seconds` countdown (`Confirm`; automatic rollback runs if the window expires unconfirmed), and immediately upon **`Confirm`** chains `POST /api/updates/panel` and reconnects across the daemon restart without a second manual click; when the installed core already satisfies the target `metaboxd` dependency, **`Update`** installs `metaboxd` directly.
  - **Core update lifecycle:** reuses the Apply confirmation bar and `confirm_window_seconds` countdown ([ADR-0002](../../../docs/adr/ADR-0002-apply-protocol-and-config-ownership.md)), surviving page reloads via `GET /api/status`.
  - **Panel self-update lifecycle:** confirms that the panel will restart briefly (resetting in-memory traffic and rule-hit counters, the same behavior as a daemon restart), tracks upload/download → install → waiting for new `Status.Instance`, and on detecting the new daemon reloads the current route (`window.location.reload()`) so the session and open screen stay while the browser loads the new hashed assets. If the detached helper rolled back to the previous package, the reconnected old daemon surfaces the persistent rollback notice with the failure detail.
- **States and verification.** Cover checks off (never checked), checking spinner, up to date, new panel and/or core available, feed unreachable (served from GitHub Releases fallback, naming the source), both sources unreachable (retaining last checked result marked stale with timestamp and error), chosen outbound missing from applied config or core stopped, unapplied config draft disabled state, shortage refusal showing exact `needed` and `available` MB/MiB, bad signature or hash refusal, core confirmation countdown and rollback, panel restart and helper rollback notice, and unsupported platform (no `apk` binary on dev machine: read-only versions and explanation). Verify per [`Design.md#ui-workflow`](../../../apps/web/docs/guides/Design.md#ui-workflow): owner approval of the brief/prototype before UI coding, `pnpm --filter web check:design`, `web-design-guidelines`, `break-ui` (long version strings, 375×812 and 320 CSS px reflow, 200% text, en/ru, light/dark, zero layout jump across polling), `pnpm --filter web test:e2e` on the mock stand, and an independent `impeccable critique` at desktop width and 375 px ([ADR-0075](../../../docs/adr/ADR-0075-run-end-to-end-scenarios-with-playwright-test-on-the-mock-stand-and-the-live-daemon.md), [ADR-0078](../../../docs/adr/ADR-0078-gate-panel-design-with-the-impeccable-detector-a-brief-and-an-independent-critique.md)).

## Decisions

### 1. Release metadata, pinned core hash and upgrade order

Each metabox release ships `sing-box-extended.sha256` in three places kept identical from the repository root pin ([ADR-0082](../../../docs/adr/ADR-0082-count-seven-schema-registries-and-pin-the-bench-sing-box-by-file.md)):

1. **Embedded in `metaboxd`:** compiled into the daemon binary so the installed daemon always knows its own pinned core version and per-architecture SHA-256 offline.
2. **GitHub Release assets:** added to `.github/scripts/release-bundle.py` and `.github/scripts/publish-release.sh` alongside `metaboxd-<ver>.apk`, `.apk.sha256`, `metabox-release.pem` and `install.sh`.
3. **Channel directory on GitHub Pages:** `.github/workflows/apk-repo.yml` copies the `sing-box-extended.sha256` of the newest release in each channel to `site/apk/stable/sing-box-extended.sha256` and `site/apk/testing/sing-box-extended.sha256`, and writes that release's Markdown `body` to `site/apk/stable/release-notes.md` and `site/apk/testing/release-notes.md` so the release-notes modal works directly from the `apk` feed without an extra GitHub API call.

**Channel discovery.** The daemon reads `/etc/apk/repositories.d/metabox.list` to learn the subscribed feed URL and channel (`stable` or `testing`). If the file is absent (a package installed by file before `install.sh`), the feed source is skipped and GitHub Releases default to `testing` when the running `version.Version` carries a pre-release suffix and `stable` otherwise ([ADR-0050](../../../docs/adr/ADR-0050-version-releases-by-semver-and-derive-the-apk-version.md)).

**Checking latest versions.** Primary source: the daemon fetches `<channel-url>/packages.adb` to a temporary file, verifies its signature with `apk verify` against `/etc/apk/keys`, reads the highest `metaboxd` version from the index, and fetches `<channel-url>/sing-box-extended.sha256` (for the latest pinned core version and hash) and `<channel-url>/release-notes.md` (best-effort changelog text; missing notes do not fail the version check). Second source (when the feed fails or is unconfigured): `GET https://api.github.com/repos/mderkach/metabox/releases` filtered by channel (`!draft`, and `!prerelease` for `stable`), taking the newest release's `.apk` asset, `sing-box-extended.sha256` asset and Markdown `body`. The daemon never queries `shtorm-7/sing-box-extended` for "latest": a newer fork release reaches the panel only when a metabox release pins it.

**Dependency order (`depends:sing-box-extended>=<fork>`).** Because `metaboxd.apk` declares `depends:sing-box-extended>=<fork>`, upgrading `metaboxd` first when the target release bumps `<fork>` would fail `apk add`, and upgrading `metaboxd` before the core confirmation window closes would block `apk` from downgrading the core on rollback. Therefore, `POST /api/updates/panel` enforces `installedCore >= requiredCore`, and when `targetCore > installedCore` the panel's single **`Update`** flow upgrades and confirms the core first (`installedCore` and `targetCore` both satisfy the currently installed `metaboxd`'s lower `>=` bound) and automatically chains the `metaboxd` upgrade second.

Alternatives rejected:

- _Querying fork releases directly:_ breaks schema compatibility ([ADR-0044](../../../docs/adr/ADR-0044-catch-schema-drift-in-ci-and-at-runtime.md)) and has no project-pinned hash list.
- _Dropping `depends:sing-box-extended>=<fork>` from `metaboxd.apk`:_ weakens `apk` dependency enforcement for CLI users running `apk add metaboxd`.

### 2. Shared route for daemon internet requests

One setting persisted in `config.Store` (`<state-dir>/updates.json`, exposed through `internal/contract`) governs every outbound HTTP client in `metaboxd` that talks to the internet: `ruleset.GitHub` (`internal/ruleset/github.go`), the release checker, and package/hash downloads.

- **`direct` (default):** on Linux when `dataplane.Model` is readable, dials TCP with `SO_MARK = model.SelfMark` (extracting the socket-mark helper from `internal/diag/mark_linux.go` into a shared internal package) so `metabox_output_redir` lets the connection bypass sing-box even when router output interception is active. Outside Linux or without `CAP_NET_ADMIN`, uses a plain `net.Dialer`.
- **`outbound` (`tag` of a configured server or group in the applied config):** dials target `host:port` through a `net.Conn` backed by `exec.CommandContext` running `sing-box tools connect -c <staged-config> -D <config-dir> -o <tag> <host:port>` over stdin/stdout pipes (with `WaitDelay` per `DeviceIO.md`). To avoid colliding with the running core's exclusive bbolt lock on `cache.db`, `<staged-config>` is written into a private `/tmp` directory with `inbounds` and `services` stripped (or left unused by `PreStart`) and `experimental.cache_file.path` rewritten via a narrow byte/projection helper to a lock-free checked copy of `cache.db` in `/tmp` ([ADR-0091](../../../docs/adr/ADR-0091-read-rule-set-check-times-from-a-checked-copy-of-the-cache-file.md)), keeping cached remote subscriptions and stored selector choices intact. For a single download or check batch, one `http.Transport` reuses keep-alive connections and cleans up the `/tmp` staging directory when done.
- **No silent fallback:** if the chosen outbound tag is absent from the applied config or dialing fails, the request fails with a typed route error so the operator sees that the proxy path failed instead of leaking traffic directly.

This transport crosses daemon package boundaries and outlives this change; see [ADR-0106](../../../docs/adr/ADR-0106-route-daemon-internet-requests-with-self-mark-or-sing-box-tools-connect.md).

Alternatives rejected:

- _Letting unmarked sockets hit `metabox_output_redir`:_ gives no per-outbound choice, follows general routing rules instead of the operator's setting, and breaks when interception is in `listed` mode or off.
- _Requiring a user-configured local SOCKS5/HTTP inbound (`diag/probe_wire.go` style):_ fails on standard router configs that only define `redirect`, `tproxy` and `direct` (`dns-in`) inbounds.

### 3. Free space and memory preflight

Before writing any download or browser-uploaded `.apk` to `/tmp`, the daemon determines the package byte size `S` (from the GitHub Release asset metadata, `Content-Length` of an HTTP `HEAD`/response header, or `Content-Length` of the multipart/raw upload, bounded by `http.MaxBytesReader`) and checks three budgets:

1. **Temporary storage (`syscall.Statfs` on `/tmp`):** available bytes must cover the staged download plus any rollback `.apk` staged in `/tmp` and a fixed safety margin (for example `S_needed + 32 MiB`), so `tmpfs` never fills.
2. **Available RAM (`MemAvailable` from `/proc/meminfo` via `internal/device`):** because OpenWrt mounts `/tmp` on `tmpfs`, bytes written to `/tmp` consume RAM directly alongside the restarting core or daemon; `MemAvailable` must exceed the `/tmp` staging footprint plus a runtime margin (for example `S_needed + 64 MiB`).
3. **Target root filesystem (`syscall.Statfs` on `/usr/bin`):** when unpacked size exceeds the currently installed binary (or using `2 × S` plus a `16 MiB` margin as conservative unpack headroom on `overlayfs`), free filesystem space must cover the replacement.

On any shortage, the daemon refuses before streaming the body and returns a contract error code (`ErrInsufficientSpace` / `insufficient_space`) whose `Details` carry the resource (`memory`, `tmp`, `storage`), `needed_bytes` and `available_bytes`.

### 4. Core installation as an Apply transaction

Core installation runs under `apply.Manager`'s exclusive slot (`reserveExclusive`), so it never races with a config Apply, a dataplane Apply, or a `cache.db` repair ([ADR-0002](../../../docs/adr/ADR-0002-apply-protocol-and-config-ownership.md), [ADR-0088](../../../docs/adr/ADR-0088-repair-the-sing-box-cache-file-in-the-daemon-with-bbolt.md)):

1. **Preflight and download to `/tmp`:** check architecture (`/etc/apk/arch` against `sing-box-extended.sha256`), space and memory; download `sing-box-extended_<ver>_openwrt_<arch>.apk` to `/tmp/metabox-core-update/` (0700) through the shared request-route transport while hashing the stream. On SHA-256 mismatch, delete the file and abort before touching `apk` or the running service.
2. **Stage rollback in `/tmp` and write transaction state:** copy the currently installed `/usr/bin/sing-box` binary (and, when cached or fetchable within budget, the previous `.apk`) into `/tmp/metabox-core-update/backup`, then persist `<state-dir>/core-apply.json` (`phase: applying`, target version, backup path, confirmation `window` duration). Only the small JSON state file touches `/etc/metabox`; binaries stay off `/overlay`.
3. **Install and service restart:** run `apk add --allow-untrusted /tmp/metabox-core-update/candidate.apk`, stop and disable `/etc/init.d/sing-box` if the fork package re-enabled its own init script ([ADR-0069](../../../docs/adr/ADR-0069-manage-only-the-metabox-singbox-service.md)), run `/etc/init.d/metabox-singbox restart`, and run the existing Apply healthcheck (new PID, Clash API, plus dataplane chains and DNS probe when interception is active).
4. **Confirmation window and rollback:** on a green healthcheck, move to `awaiting_confirm` (exposed in `GET /api/status`) for `-confirm-window`. Confirm removes the state file and `/tmp/metabox-core-update/`. On healthcheck failure or window expiry, restore the previous core (reinstalling the cached previous `.apk` via `apk add --allow-untrusted` when staged so `/lib/apk/db/installed` matches, or atomically restoring the backed-up `/usr/bin/sing-box` binary when offline), keep `/etc/init.d/sing-box` disabled, restart `metabox-singbox`, and verify the restored core answers before reporting `rolled_back` (or `rollback_failed` when the restored core also fails to come up).
5. **Replay on daemon start:** `Manager.Settle` replays `<state-dir>/core-apply.json` beside config and dataplane transactions. If the daemon restarted without a router reboot, `/tmp/metabox-core-update/backup` is intact and replay restores or resumes the window; if a full power cut wiped `/tmp`, replay checks whether the installed core answers and otherwise closes the transaction as `rollback_failed` (`no_backup`) rather than duplicating a 70 MB binary onto `/overlay`.

### 5. `metaboxd` self-update and rollback under `procd`

Every `metaboxd` source produces one `.apk` file in `/tmp/metabox-self-update/` (0700):

- **Subscribed `apk` feed:** downloaded from the channel directory URL in `/etc/apk/repositories.d/metabox.list`.
- **GitHub Releases fallback:** downloaded from the matching `mderkach/metabox` release asset when the feed fails.
- **Manual browser upload:** streamed from an authenticated `POST` request into `/tmp/metabox-self-update/candidate.apk`.

Before starting any install, the running daemon runs `apk verify` against `/etc/apk/keys` on `candidate.apk` (rejecting unsigned, corrupted or wrong-key packages synchronously in the HTTP response) and checks that `installedCore` satisfies the package's `sing-box-extended` dependency.

**Staging the rollback package in `/tmp`.** Because `/var` points to `/tmp` on OpenWrt, `/var/cache/apk` is empty after a reboot. Before launching the helper, the daemon ensures `/tmp/metabox-self-update/previous.apk` holds the signed `.apk` of the currently running `version.Version` (`apk verify`-checked): it reuses a copy already cached in `/tmp`, or fetches `metaboxd-<current>.apk` from the feed or GitHub Releases via the shared request-route transport. When the running version cannot be staged (for example an offline manual upload after a reboot, or a local dev build), the endpoint refuses by default with `rollback_package_unavailable` unless the request explicitly opts in or supplies the previous signed `.apk`, so the operator is never left without rollback silently.

**Detached one-shot helper under `procd`.** `apps/metaboxd/package-scripts/post-upgrade` runs `/etc/init.d/metaboxd restart` inside `apk add`, which stops the `metaboxd` `procd` instance. Instead of a child process or `/etc/init.d/metaboxd`, the daemon registers a transient one-shot `procd` service `metabox-update` via `ubus call service set` (no `respawn`, stdout/stderr routed to `logd`) running `/lib/metabox/self-update`:

1. Write `applying` state (target version, previous version, timestamp) to `<state-dir>/update.json` and return `202 Accepted` from the HTTP handler before `apk` stops the old daemon.
2. Run `apk add /tmp/metabox-self-update/candidate.apk` (no `--allow-untrusted`, enforcing `/etc/apk/keys/metabox-release.pem`; `apk` runs `post-upgrade` or the helper ensures `/etc/init.d/metaboxd restart`).
3. Poll the daemon's local `/healthz` endpoint (HTTP or HTTPS matching the running daemon flags) for up to 30 seconds until it answers `200` with `"version": "<target>"`.
4. If step 2 exits non-zero or step 3 times out: reinstall `/tmp/metabox-self-update/previous.apk` through `apk` (downgrading the package database and `/usr/bin/metaboxd` together, verified with the feed key), run `/etc/init.d/metaboxd restart`, wait for `/healthz` to answer with `<previous>`, and write `rolled_back` (or `rollback_failed`) with the `apk`/log detail to `<state-dir>/update.json`.
5. On success, write `confirmed` to `<state-dir>/update.json`, remove `candidate.apk` while keeping the winning `.apk` in `/tmp` as the next rollback cache, and delete the `metabox-update` `procd` service via `ubus call service delete`.

This self-update mechanism and its comparison with `DanielLavrushin/b4` are recorded in [ADR-0107](../../../docs/adr/ADR-0107-self-update-metaboxd-with-a-detached-procd-service-and-apk-rollback.md).

### 6. Panel draft gate, reconnection and asset reload

- **Draft gate:** while `selectConfigDirty` is true (or an active config/dataplane Apply transaction holds the daemon), the Updates card disables all install buttons and the `.apk` file trigger and displays `"Apply or discard your changes first"`.
- **Reconnection and reload:** when `metaboxd` updates, the browser tab holds the old JS bundle while the new binary serves a new `index.html` (`Cache-Control: no-cache` in `internal/webui/webui.go`) referencing new immutable chunk hashes. Reusing `waitForNewInstance` (`apps/web/src/features/Daemon/DaemonControl/api/DaemonControl.api.ts`), the panel suppresses the red unreachable banner during the expected restart (`DaemonBanner.tsx`), polls `GET /api/status` until `instance` changes, and then calls `window.location.reload()`. Because the session cookie is persisted in `<state-dir>/sessions.json` and client-side routing lives in the URL, the reload preserves both the logged-in session and the open screen while loading the new bundle and schema. On load, the panel reads the last `update.json` outcome from the daemon API and shows either completion or the helper's rollback notice.

### 7. Contract and storage summary

- **Persistent files in `<state-dir>` (owned by `config.Store`, 0600, atomic write per `DeviceIO.md`):**
  - `updates.json`: `{ enabled, route: { mode: "direct" | "outbound", outbound?: string }, checked_at?, metabox?: { latest, source, notes? }, core?: { latest, sha256 }, last_error? }`.
  - `core-apply.json`: active or terminal core Apply transaction for replay.
  - `update.json`: status written by `/lib/metabox/self-update` (`applying`, `confirmed`, `rolled_back`, `rollback_failed`, `reason`) until dismissed or superseded.
- **HTTP endpoints (`internal/httpapi`, mirrored in `internal/contract` and generated via `make schema-daemon` per [ADR-0012](../../../docs/adr/ADR-0012-generate-daemon-contract-schemas-from-sources.md), plus mock handlers in `apps/web/src/test/handlers.ts`):**
  - `GET /api/updates`: current settings (enabled switch, shared request route), installed and pinned core versions, cached latest versions/source/release notes/check time/error, last `metaboxd` self-update outcome, and any active core update transaction.
  - `PUT /api/updates/settings`: update the automatic check switch and shared daemon internet-request route (immediately applied to both the release checker and `ruleset.Updater`).
  - `POST /api/updates/check`: run an immediate release check and return the updated state.
  - `POST /api/updates/core`: start the core download + Apply transaction; `GET /api/updates/core/{id}` and `POST /api/updates/core/{id}/confirm` follow the Apply transaction contract (and `GET /api/status` carries the active core transaction reference so reloads never lose the confirmation window).
  - `POST /api/updates/panel`: install the latest `metaboxd` from the feed (with GitHub Releases fallback) or accept a raw `application/octet-stream` `.apk` body from the browser, returning `202 Accepted` once preflight, `apk verify` and `procd` helper launch succeed.

## Risks / Trade-offs

- [`sing-box tools connect` spawns a helper core process per check/download batch] → Reuse keep-alive connections across one batch and close the helper immediately after; release checks run at most once a day plus manual triggers, and rule set checks make four conditional ETag requests a day.
- [A full router power cut during the 60-second core confirmation window wipes `/tmp` backup] → Only the JSON state lives on `/overlay` because binary downloads stay off `/overlay`; on boot `Manager.Settle` checks whether the installed core answers and reports `rollback_failed` (`no_backup`) honestly rather than filling flash with two 70 MB binaries.
- [After a router reboot, `/tmp` has no cached `metaboxd-<current>.apk` for offline manual upload] → Online upgrades fetch and `apk verify` the current version's `.apk` into `/tmp` first; offline manual upload after a reboot refuses clearly unless a rollback `.apk` is staged or provided, preventing silent loss of rollback.
- [`apk` downgrade flag syntax differs across `apk-tools` versions] → Pin and test the exact `apk add` downgrade invocation on the OpenWrt `apk-tools 3.0.5` rootfs in CI (`package-smoke.sh` / `.devcontainer`) before shipping `/lib/metabox/self-update`.
- [Lazy route chunks requested while `metaboxd` is restarting return `index.html` or fail] → The update flow stays on Settings during the poll and calls `window.location.reload()` as soon as the new `Status.Instance` answers.

## Migration Plan

1. Ship `sing-box-extended.sha256` in the release workflow and `apk-repo.yml` first (or in the first PR of the change) so the next tagged release populates `site/apk/<channel>/sing-box-extended.sha256` and the GitHub Release asset; when checking a pre-change release that lacks the asset, the checker falls back to reporting no newer core pin than the installed daemon's embedded `sing-box-extended.sha256`.
2. Existing installations upgrade to the first release with this feature via `apk update && apk upgrade metaboxd` (or `install.sh`); `updates.json` is absent on first boot, which keeps release checks off and the daemon request route on `direct` (matching today's behavior, now explicitly bypassing router output interception via `self_mark`).
3. Update `install.sh`, `README.md`, `README.ru.md`, `docs/Maintaining.md` and `docs/Maintaining.ru.md` once panel updates ship. Rollback of the feature itself is an ordinary `apk` downgrade of `metaboxd`; extra files in `<state-dir>` (`updates.json`, `update.json`, `core-apply.json`) are ignored by older daemons.

## Answered questions

The owner resolved every open question of the initial proposal on 2026-11-19 in issue #367:

- **Latest core and trusted hash:** the version pinned in metabox (`sing-box-extended.sha256`, shipped with each metabox release); a newer fork release reaches the panel only with a new metabox release.
- **Latest `metaboxd` and install sources:** subscribed `apk` channel feed first, GitHub Release assets second (same signed `.apk`), manual `.apk` upload from the browser third; every source installs through `apk` with the project feed key check.
- **Route of daemon internet requests:** one shared setting for update requests and the rule set catalog — `direct` or through a chosen outbound.
- **Rollback of `metaboxd` and the core:** `metaboxd` rolls back through a detached helper started under `procd` (install, wait for the new panel to answer, otherwise reinstall the previous package from the cache through `apk`); the core keeps an Apply transaction with healthcheck and confirmation window.
- **Unapplied config draft:** update buttons are disabled while a config draft exists ("apply or discard your changes first").
- **Free space and memory:** checked before the download with a margin; on shortage the daemon refuses with the numbers needed and available.
