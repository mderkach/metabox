# ADR-0107. Self-update metaboxd through a detached one-shot procd service with apk rollback

- Status: Accepted
- Date: 2026-12-25
- Deciders: repository owner

## Context and problem statement

Issue [#367](https://github.com/mderkach/metabox/issues/367) and the [`2026-12-26-release-check-and-install`](../../openspec/changes/archive/2026-12-26-release-check-and-install/proposal.md) change (`AC-82`, acceptance criterion 82, in [`openspec/specs/setup/spec.md`](../../openspec/specs/setup/spec.md)) require installing `metaboxd` releases from the web panel — fetched from the subscribed Alpine Package Keeper (`apk`) channel feed, downloaded from GitHub Releases as a fallback, or uploaded from the browser as a `.apk` file — with cryptographic signature verification, automatic rollback when the new daemon does not answer, and preservation of the active login session and open screen.

Updating `sing-box-extended` leaves `metaboxd` running, so core upgrades fit inside `apply.Manager` ([`apps/metaboxd/internal/apply/`](../../apps/metaboxd/internal/apply/), [ADR-0002](./ADR-0002-apply-protocol-and-config-ownership.md)). Updating `metaboxd` itself replaces and restarts the very process serving the Hypertext Transfer Protocol (HTTP) API and embedded single-page application (SPA).

Confirmed repository, OpenWrt, and prior-art facts:

- **Single signed `.apk` with embedded SPA and `post-upgrade` restart.** `metaboxd` ships as one Go binary embedding the compiled SPA via `go:embed` ([ADR-0003](./ADR-0003-embed-the-spa-from-a-staging-directory.md), [ADR-0040](./ADR-0040-ship-the-panel-as-one-go-daemon-with-an-embedded-spa.md)), packaged as a ~5.5 MB `.apk` (`apk-tools` `3.0.5`) signed with [`keys/metabox-release.pem`](../../keys/metabox-release.pem) ([ADR-0011](./ADR-0011-ship-the-daemon-as-an-apk-package.md), [ADR-0051](./ADR-0051-publish-releases-from-a-tag-workflow-and-sign-the-apk.md), [ADR-0057](./ADR-0057-publish-the-apk-repository-on-github-pages-rebuilt-from-releases.md), [ADR-0058](./ADR-0058-install-on-a-clean-router-with-a-script-on-top-of-the-apk-repository.md)). [`.devcontainer/target/Dockerfile`](../../.devcontainer/target/Dockerfile) registers [`apps/metaboxd/package-scripts/post-upgrade`](../../apps/metaboxd/package-scripts/post-upgrade), which runs `/etc/init.d/metaboxd restart` inside `apk add` when `metaboxd` is running while leaving `metabox-singbox` untouched. An in-process `apk add` call therefore receives `SIGTERM` mid-upgrade before it can verify the new daemon or roll back.
- **Detached execution on OpenWrt (`procd` vs raw `Setsid`).** [`apps/metaboxd/internal/restart/restart.go`](../../apps/metaboxd/internal/restart/restart.go) detaches `/etc/init.d/metaboxd restart` into its own session (`Setsid: true`). For a multi-step upgrade supervisor (`apk add` → `/healthz` poll → conditional `apk` downgrade + restart), an untracked background shell is invisible in `ubus call service list`, does not automatically pipe `stdout`/`stderr` to OpenWrt `logd`, and has no `procd`-enforced single-instance slot. OpenWrt's `procd` supports registering transient one-shot services over `ubus` (`ubus call service set` without `respawn`, removed via `ubus call service delete`).
- **Core version dependency (`depends:sing-box-extended>=<fork>`).** [`.devcontainer/target/Dockerfile`](../../.devcontainer/target/Dockerfile) stamps `metaboxd.apk` with `depends:sing-box-extended>=<fork>` derived from [`sing-box-extended.sha256`](../../sing-box-extended.sha256) ([ADR-0082](./ADR-0082-count-seven-schema-registries-and-pin-the-bench-sing-box-by-file.md)). Installing a `metaboxd.apk` that bumps `<fork>` before `sing-box-extended` is upgraded fails `apk` dependency resolution; installing it while the core's Apply confirmation window is still open would prevent `apk` from downgrading the core on rollback.
- **Ephemeral `/tmp` and flash constraints.** On OpenWrt `/var` is a symlink to `/tmp` (`tmpfs` in Random-Access Memory, RAM, cleared on every reboot), so `/var/cache/apk` is empty after a reboot. Writing multi-megabyte `.apk` backups to `/overlay` (`overlayfs` on flash) wears flash and risks filling small root partitions.
- **Session persistence and SPA asset caching.** [`apps/metaboxd/internal/auth/auth.go`](../../apps/metaboxd/internal/auth/auth.go) persists sessions in `<state-dir>/sessions.json` ([ADR-0052](./ADR-0052-protect-the-panel-with-an-optional-password-and-a-cookie-session.md)); [`apps/metaboxd/internal/webui/webui.go`](../../apps/metaboxd/internal/webui/webui.go) serves `index.html` with `Cache-Control: no-cache` and hashed assets as `immutable`; [`apps/web/src/features/Daemon/DaemonControl/api/DaemonControl.api.ts`](../../apps/web/src/features/Daemon/DaemonControl/api/DaemonControl.api.ts) detects a restarted process via `Status.Instance`.
- **Comparison baseline (`DanielLavrushin/b4`).** [`DanielLavrushin/b4`](https://github.com/DanielLavrushin/b4) is a Go router daemon with an embedded React web UI that supports self-update and offline archive upload from its web UI on OpenWrt and other Linux routers (`install.sh --update`). `b4` ships full release archives (daemon + embedded UI together, with no binary deltas and no hot-update of web static assets independent of the daemon), stages a backup before stopping the service, runs the replacement out of process so stopping the old daemon does not kill the updater, rolls back on failure, and keeps web login sessions across the restart. However, because `b4` targets firmware without a shared package manager (Asuswrt-Merlin, Keenetic/Entware, generic Linux alongside OpenWrt), its updater unpacks `.tar.gz` binaries directly into `/usr/bin` outside `apk`, checks optional Secure Hash Algorithm 256-bit (SHA-256) hashes rather than an `apk` signing key, and has no external core package dependency analogous to `depends:sing-box-extended>=<fork>`.

In scope: `metaboxd` self-update verification, rollback staging, `procd` helper lifecycle, dependency ordering with `sing-box-extended`, and comparison with `DanielLavrushin/b4`. Out of scope: core installation inside `apply.Manager` (covered in [`design.md`](../../openspec/changes/archive/2026-12-26-release-check-and-install/design.md)), non-OpenWrt/Docker self-update, and unattended background updates.

## Decision drivers

- Keep `apk` (`/lib/apk/db/installed`, `/etc/config/metabox` conffile protection, and signature verification against `/etc/apk/keys/metabox-release.pem` without `--allow-untrusted`) authoritative for every install and rollback, regardless of whether the `.apk` came from the feed, GitHub Releases, or a browser upload.
- Isolate the upgrade and rollback supervisor from `metaboxd`'s process lifecycle under `procd`, with output captured in `logd`.
- Require a verified rollback `.apk` in `/tmp` before stopping the running daemon, without staging `.apk` binaries on `/overlay` flash.
- Preserve compile-time coupling between the daemon HTTP contract ([ADR-0012](./ADR-0012-generate-daemon-contract-schemas-from-sources.md)), the embedded fork schema ([ADR-0001](./ADR-0001-generate-schema-from-fork-registries.md), [ADR-0044](./ADR-0044-catch-schema-drift-in-ci-and-at-runtime.md)), and the SPA bundle, and respect `depends:sing-box-extended>=<fork>`.
- Keep `metabox-singbox` and active Local Area Network (LAN) routing uninterrupted while `metaboxd` restarts or rolls back.

## Considered options

1. **Full `.apk` replacement and rollback through a detached one-shot `procd` service (`metabox-update` → `/lib/metabox/self-update`), `/healthz` target-version verification, and a signed `previous.apk` staged in `/tmp`.**
   - _Description_: adapt `DanielLavrushin/b4`'s full-artifact + staged-backup + detached-updater + rollback architecture to OpenWrt `apk` and `procd`. Stage `candidate.apk` and `previous.apk` in `/tmp/metabox-self-update/` (`0700`), verify both with `apk verify` against `/etc/apk/keys`, enforce `installedCore >= requiredCore` first, register a transient one-shot `procd` service running `/lib/metabox/self-update`, install via `apk add` (without `--allow-untrusted`), poll `/healthz` for `"version": "<target>"`, and automatically reinstall `previous.apk` via `apk` if `apk add` fails or `/healthz` times out.
   - _Advantages_: `/lib/apk/db/installed` and feed key verification stay intact across installs, manual uploads, and rollbacks; `procd` owns the updater and routes its logs to `logd`; `/overlay` never holds staged `.apk` backups; daemon contract and embedded SPA assets always match.
   - _Drawbacks_: requires ~11 MB of `/tmp` RAM during the update (`candidate.apk` + `previous.apk`, checked by preflight); after a router reboot wipes `/tmp`, an offline manual `.apk` upload has no cached `previous.apk` unless fetched online first or supplied/opted in explicitly.
   - **Chosen.**

2. **Raw binary `.tar.gz` extraction and file-copy backup (`DanielLavrushin/b4` `install.sh --update` approach, bypassing `apk`).**
   - _Description_: copy `/usr/bin/metaboxd` to `/tmp/metaboxd.bak`, unpack a release archive directly over `/usr/bin/metaboxd`, restart `/etc/init.d/metaboxd`, and copy `/tmp/metaboxd.bak` back on `/healthz` failure.
   - _Advantages_: rollback backup can always be copied from `/usr/bin/metaboxd` even offline after a reboot; works on Linux systems without `apk`.
   - _Drawbacks_: leaves `/lib/apk/db/installed` out of sync with `/usr/bin/metaboxd` (`apk info` and subsequent `apk upgrade` report stale versions and checksum mismatches), bypasses `/etc/apk/keys/metabox-release.pem` signature enforcement and `apk` conffile handling, and ignores `depends:sing-box-extended>=<fork>`. `b4` accepts this trade-off to support non-`apk` router firmware, whereas `metabox` targets OpenWrt with `apk` ([ADR-0011](./ADR-0011-ship-the-daemon-as-an-apk-package.md), [ADR-0042](./ADR-0042-target-the-bpi-r4-pro-and-build-for-aarch64-only.md)).
   - **Rejected.**

3. **In-process `apk add` or an untracked `Setsid` background shell without `procd` registration.**
   - _Description_: invoke `apk add` from a goroutine or spawn a detached shell via `Setsid: true` as [`apps/metaboxd/internal/restart/restart.go`](../../apps/metaboxd/internal/restart/restart.go) does for plain restarts.
   - _Advantages_: avoids calling `ubus call service set`.
   - _Drawbacks_: an in-process call is killed by [`post-upgrade`](../../apps/metaboxd/package-scripts/post-upgrade) before `/healthz` or rollback can run; an untracked `Setsid` shell is invisible to `procd`/`ubus`, loses automatic `logd` capture on `stdout`/`stderr`, and lacks `procd`'s named service slot preventing concurrent helper runs.
   - **Rejected.**

4. **Binary delta patches or hot-updating web static assets separately from `metaboxd`.**
   - _Description_: distribute binary diffs (`bsdiff` / `zstd` patch) to shrink transfers, or download updated SPA static files into `/etc/metabox` or `/tmp` and serve them from disk instead of `go:embed`.
   - _Advantages_: smaller download payload for UI-only changes; avoids restarting `metaboxd` when only frontend assets change.
   - _Drawbacks_: `metaboxd.apk` is ~5.5 MB compressed, which fits comfortably in `/tmp` with preflight checks; binary deltas cannot be verified directly as signed `.apk` packages by `apk` and require extra patch tooling on the router; serving hot-updated SPA bundles from disk breaks the single-binary invariant ([ADR-0003](./ADR-0003-embed-the-spa-from-a-staging-directory.md), [ADR-0040](./ADR-0040-ship-the-panel-as-one-go-daemon-with-an-embedded-spa.md)) and risks version skew between frontend TypeScript schemas and the running daemon's HTTP contract ([ADR-0012](./ADR-0012-generate-daemon-contract-schemas-from-sources.md)) or embedded fork schema ([ADR-0044](./ADR-0044-catch-schema-drift-in-ci-and-at-runtime.md)). `DanielLavrushin/b4` likewise rejects binary deltas and separate UI hot-updates in favor of full-artifact replacement.
   - **Rejected.**

5. **Browser confirmation window for `metaboxd` updates (same as config Apply) instead of automatic `/healthz` polling.**
   - _Description_: require the operator to click Confirm within `-confirm-window` after `metaboxd` restarts, rolling back if unconfirmed.
   - _Advantages_: guards against broken browser rendering that still passes `/healthz`.
   - _Drawbacks_: unlike config or core changes, `metaboxd` updates never touch `metabox-singbox` or `nftables` routing; meanwhile the browser must wait for a new `Status.Instance` and run `window.location.reload()` to fetch new hashed JavaScript (JS) chunks, so a slow reload, closed browser tab, or mobile backgrounding would roll back a healthy daemon upgrade.
   - **Rejected.**

## Decision outcome

- **Pre-install gates and `/tmp` preflight:**
  - Refuse panel installation in the UI while an unapplied config draft exists (`selectConfigDirty`) or while an Apply transaction (`apply.Manager`) is active (`AC-82`).
  - Before streaming any `.apk` download or browser upload to `/tmp/metabox-self-update/` (`0700`), check `/tmp` free space (`syscall.Statfs`), `MemAvailable` (`/proc/meminfo`), and root-filesystem headroom (`syscall.Statfs` on `/usr/bin`) with safety margins, returning `insufficient_space` with `needed_bytes` and `available_bytes` on shortage. Never stage downloads or uploads on `/overlay`.
- **Single `apk` verification path and core dependency order:**
  - Stage the target package at `/tmp/metabox-self-update/candidate.apk` from the subscribed feed (`/etc/apk/repositories.d/metabox.list`), GitHub Releases (`mderkach/metabox`) fallback, or raw authenticated browser upload (`POST /api/updates/panel`), using the shared daemon outbound transport ([ADR-0106](./ADR-0106-route-daemon-internet-requests-with-self-mark-or-sing-box-tools-connect.md)) for network fetches.
  - Run `apk verify` against `/etc/apk/keys` on `candidate.apk` synchronously before launching the helper, and verify at the daemon boundary (`POST /api/updates/panel`) that the currently installed `sing-box-extended` package satisfies `candidate.apk`'s `depends:sing-box-extended>=<fork>` constraint. In the panel UI, the operator sees a single `Update` action rather than separate core and panel update buttons: when a release bumps `<fork>`, the panel runs the core Apply transaction first, waits for the operator to confirm the core confirmation window, and immediately chains `POST /api/updates/panel` without a second manual click.
- **Staging signed `previous.apk` in `/tmp`:**
  - Ensure `/tmp/metabox-self-update/previous.apk` holds the `apk verify`-checked `.apk` of the currently running `version.Version` before launching the helper: reuse an existing verified copy in `/tmp`, or fetch `metaboxd-<current>.apk` from the subscribed feed or GitHub Releases via [ADR-0106](./ADR-0106-route-daemon-internet-requests-with-self-mark-or-sing-box-tools-connect.md).
  - If `previous.apk` cannot be staged (for example, an offline browser upload after a reboot cleared `/tmp`, or a local development build), refuse by default with `rollback_package_unavailable` unless the request explicitly opts in without rollback or provides the previous signed `.apk`.
- **Detached one-shot `procd` service (`metabox-update` → `/lib/metabox/self-update`):**
  - Ship `/lib/metabox/self-update` (`0755`, POSIX `sh`) in `apps/metaboxd/package/lib/metabox/self-update`.
  - Atomically write `<state-dir>/update.json` (`0600`) with `phase: "applying"`, target version, previous version, and timestamp, register transient one-shot `procd` service `metabox-update` via `ubus call service set` (no `respawn`, `stdout` and `stderr` routed to `logd`, explicit argv with no shell string interpolation), and return HTTP `202 Accepted`.
  - `/lib/metabox/self-update` performs:
    1. Run `apk add /tmp/metabox-self-update/candidate.apk` **without** `--allow-untrusted` (enforcing `/etc/apk/keys/metabox-release.pem`; `post-upgrade` restarts `metaboxd`, or the helper runs `/etc/init.d/metaboxd restart`).
    2. Poll the local `/healthz` endpoint (HTTP or HTTPS matching the daemon's configured listener) for up to 30 seconds until it returns HTTP `200` with `"version": "<target>"`.
    3. If step 1 fails or step 2 times out: reinstall `/tmp/metabox-self-update/previous.apk` through `apk` (using the downgrade invocation verified on OpenWrt `apk-tools 3.0.5`, still without `--allow-untrusted`), run `/etc/init.d/metaboxd restart`, poll `/healthz` for `"version": "<previous>"`, and atomically write `rolled_back` (or `rollback_failed` if `<previous>` also fails to answer) with failure details to `<state-dir>/update.json`.
    4. If step 2 succeeds: atomically write `confirmed` to `<state-dir>/update.json`, keep the newly installed `.apk` at `/tmp/metabox-self-update/previous.apk` as the cached rollback package for subsequent updates before the next reboot, remove `candidate.apk`, and delete the transient service via `ubus call service delete`.
- **Panel reconnection and asset reload:**
  - While `metaboxd` restarts, the SPA suppresses the unreachable error banner, polls `GET /api/status` via `waitForNewInstance` until `Status.Instance` changes, and calls `window.location.reload()` on the current URL. Because `<state-dir>/sessions.json` persists the session cookie and `webui.go` serves `index.html` with `Cache-Control: no-cache`, the reload keeps the logged-in session and open screen while loading the new immutable JS and Cascading Style Sheets (CSS) chunks and reading `<state-dir>/update.json` to display completion or the rollback reason.
- **Comparison with `DanielLavrushin/b4`:**

  | Aspect                             | `DanielLavrushin/b4`                                                                   | Metabox (`ADR-0107`)                                                                                                                                                                                                         |
  | ---------------------------------- | -------------------------------------------------------------------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
  | Artifact granularity               | Full binary with embedded React UI; no binary deltas; no separate static UI hot-update | Full `.apk` (`metaboxd` + `go:embed` SPA); no binary deltas; no separate static UI hot-update                                                                                                                                |
  | Package manager & trust            | Raw `.tar.gz` unpacked by `install.sh --update`; optional SHA-256 check                | Native OpenWrt `apk` without `--allow-untrusted`; verified against `/etc/apk/keys/metabox-release.pem`                                                                                                                       |
  | Detached supervisor                | Out-of-process `install.sh` execution                                                  | Transient one-shot `procd` service (`metabox-update` via `ubus call service set`, logged to `logd`)                                                                                                                          |
  | Rollback artifact                  | Backup of previous binary on disk                                                      | Signed `previous.apk` staged in `/tmp` (`tmpfs`, off `/overlay`), keeping `/lib/apk/db/installed` accurate on rollback                                                                                                       |
  | External core dependency & UI flow | None (`b4` is self-contained; single `Update` action with release notes)               | Single `Update` action (sidebar badge + release-notes modal + Settings card); when `depends:sing-box-extended>=<fork>` advances, the panel chains core Apply + confirm first and `metaboxd` self-update second automatically |

### Scope and boundaries

[`apps/metaboxd/package/lib/metabox/self-update`](../../apps/metaboxd/package/lib/metabox/self-update), [`.devcontainer/target/Dockerfile`](../../.devcontainer/target/Dockerfile), [`apps/metaboxd/package-scripts/post-upgrade`](../../apps/metaboxd/package-scripts/post-upgrade), `apps/metaboxd/internal/` (updates package, `internal/config`, `internal/contract`, `internal/httpapi`), and `apps/web/src/` (`pages/Settings`, `entities/Daemon`, update feature slice).

## Consequences

### Positive

- Every `metaboxd` installation and rollback — online from the feed, via GitHub Releases fallback, or from a manual `.apk` upload — goes through `apk` with feed-key verification, keeping `/lib/apk/db/installed` and `/etc/config/metabox` conffiles consistent with Secure Shell (SSH) `apk` usage.
- A broken `metaboxd` build that crashes on boot, fails flags, or never answers `/healthz` rolls back automatically to the previous signed `.apk` without dropping `metabox-singbox` or requiring SSH.
- No `.apk` binaries are written to `/overlay` during staging or rollback caching, avoiding flash wear.
- Shipping full `.apk` artifacts eliminates binary-delta tooling and prevents contract or schema skew between the Go daemon and the SPA.

### Negative

- Staging `candidate.apk` and `previous.apk` simultaneously in `/tmp` temporarily consumes ~11 MB of RAM (plus safety margin enforced by preflight) during the upgrade.
- Because `/tmp` is cleared on reboot, an offline browser `.apk` upload immediately after a reboot cannot stage `previous.apk` automatically and is refused by default unless the operator supplies the previous signed `.apk` or explicitly opts in without rollback.
- Restarting `metaboxd` resets in-memory uptime accumulators (per-second traffic ring, rule-hit counts since daemon start, and active log-clear timestamp; [ADR-0015](./ADR-0015-keep-traffic-history-in-the-daemon.md), [ADR-0029](./ADR-0029-count-rule-hits-in-the-daemon-from-connection-snapshots.md)), identical to a manual daemon restart.

### Neutral or deferred

- `sing-box-extended` updates continue to use `apk add --allow-untrusted` after SHA-256 verification against `sing-box-extended.sha256` inside an `apply.Manager` confirmation window, because the fork package is not signed with the project key ([ADR-0058](./ADR-0058-install-on-a-clean-router-with-a-script-on-top-of-the-apk-repository.md)).
- Key rotation (`keys/metabox-release.pem`, issue [#257](https://github.com/mderkach/metabox/issues/257)) and feed survival across OpenWrt `sysupgrade` (issue [#230](https://github.com/mderkach/metabox/issues/230)) remain separate tasks.

## Risks and mitigations

| Risk                                                                                                                       | Likelihood and impact                                                | Mitigation                                                                                                                                                                                        |
| -------------------------------------------------------------------------------------------------------------------------- | -------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `apk` downgrade flag syntax in `apk-tools 3.0.5` rejects reinstalling an older `previous.apk` over a higher failed version | Medium if untested; automatic rollback fails                         | Pin and exercise the exact `apk add` downgrade command in the OpenWrt `25.12` / `apk-tools 3.0.5` bench container (`.devcontainer`) in CI before shipping `/lib/metabox/self-update`              |
| Router loses power while `apk add` is mid-unpack                                                                           | Low; corrupted package files on `overlayfs`                          | `metabox-singbox` remains separate, and SSH `apk fix` / `apk add` recovers the daemon; keeping `/tmp`-only staging avoids half-written `.apk` archives filling `/overlay`                         |
| Browser requests a lazy-loaded route chunk while `metaboxd` is restarting or right before reload                           | Medium if the user navigates mid-restart; chunk fetch fails          | Keep the update progress view on Settings → System, suppress global error banners during expected restart, and call `window.location.reload()` immediately once the new `Status.Instance` answers |
| `/healthz` answers `200` from the old daemon before `post-upgrade` stops it                                                | High without version check; helper falsely marks upgrade `confirmed` | Require `/healthz` to return `"version": "<target>"` (and wait past `apk add` completion), not merely HTTP `200`                                                                                  |

## Compatibility, migration and rollback

Existing routers upgrade to the first release containing self-update via `apk update && apk upgrade metaboxd` (or [`install.sh`](../../install.sh)). `<state-dir>/update.json` is written only when a panel self-update runs. On non-OpenWrt development machines without `apk` or `ubus`, the daemon reports self-update as unsupported while still showing installed versions.

Rolling back this feature is an ordinary `apk` downgrade of `metaboxd` over SSH; older builds ignore `<state-dir>/update.json` and do not ship `/lib/metabox/self-update`.

## Validation

- `cd apps/metaboxd && go test -race ./...`:
  - unit tests covering space and `MemAvailable` preflight refusal (`needed_bytes`, `available_bytes`), synchronous `apk verify` rejection of unsigned or wrong-key `.apk` files, core-version dependency gate (`depends:sing-box-extended>=<fork>`), `previous.apk` staging and `rollback_package_unavailable` refusal, `ubus call service set` payload generation for `metabox-update`, and `<state-dir>/update.json` state reporting.
- OpenWrt test bench check in `.devcontainer` (CI `integration` job and local bench script):
  - happy-path self-update of `metaboxd` under `procd` where `/healthz` reports the target version, `<state-dir>/update.json` records `confirmed`, `/lib/apk/db/installed` matches the new version, and `metabox-update` is deleted from `procd`;
  - broken `metaboxd` package that fails `/healthz`, verifying that `/lib/metabox/self-update` automatically downgrades to `/tmp/metabox-self-update/previous.apk` via `apk`, `/healthz` answers with the previous version, `/lib/apk/db/installed` matches the restored version, and `<state-dir>/update.json` records `rolled_back` with the reason.
- `pnpm --filter web test` and `pnpm --filter web test:e2e`: draft gate (`selectConfigDirty`), single-button `Update` orchestration (release-notes modal, automatic core Apply → confirm → chained `metaboxd` install when `<fork>` advances, and direct `metaboxd` install otherwise), manual `.apk` upload, restart polling for a new `Status.Instance` followed by `window.location.reload()` preserving session and route, and persistent rollback notice rendering.
- `make schema-daemon`, `make lint`, `pnpm lint`, and `make trace-check` pass.
- Governed files: [`apps/metaboxd/package/lib/metabox/self-update`](../../apps/metaboxd/package/lib/metabox/self-update), [`.devcontainer/target/Dockerfile`](../../.devcontainer/target/Dockerfile), [`apps/metaboxd/package-scripts/post-upgrade`](../../apps/metaboxd/package-scripts/post-upgrade), [`apps/metaboxd/internal/restart/restart.go`](../../apps/metaboxd/internal/restart/restart.go), [`apps/metaboxd/internal/webui/webui.go`](../../apps/metaboxd/internal/webui/webui.go), [`apps/web/src/features/Daemon/DaemonControl/api/DaemonControl.api.ts`](../../apps/web/src/features/Daemon/DaemonControl/api/DaemonControl.api.ts), and the updates packages/slices in `apps/metaboxd/internal/` and `apps/web/src/`.

## Links

- Issue [#367](https://github.com/mderkach/metabox/issues/367); related follow-ups [#230](https://github.com/mderkach/metabox/issues/230) and [#257](https://github.com/mderkach/metabox/issues/257);
- [`openspec/specs/setup/spec.md`](../../openspec/specs/setup/spec.md) (`AC-82`), and archived [`2026-12-26-release-check-and-install` proposal](../../openspec/changes/archive/2026-12-26-release-check-and-install/proposal.md) and [`design.md`](../../openspec/changes/archive/2026-12-26-release-check-and-install/design.md);
- [ADR-0003](./ADR-0003-embed-the-spa-from-a-staging-directory.md) and [ADR-0040](./ADR-0040-ship-the-panel-as-one-go-daemon-with-an-embedded-spa.md): single Go binary with embedded SPA;
- [ADR-0009](./ADR-0009-read-service-state-from-procd.md) and [`DeviceIO.md`](../../apps/metaboxd/docs/guides/DeviceIO.md): `procd` and `ubus` service boundaries;
- [ADR-0011](./ADR-0011-ship-the-daemon-as-an-apk-package.md), [ADR-0051](./ADR-0051-publish-releases-from-a-tag-workflow-and-sign-the-apk.md), [ADR-0057](./ADR-0057-publish-the-apk-repository-on-github-pages-rebuilt-from-releases.md), and [ADR-0058](./ADR-0058-install-on-a-clean-router-with-a-script-on-top-of-the-apk-repository.md): `apk` packaging, `metabox-release.pem` signing, and Pages channel feeds;
- [ADR-0012](./ADR-0012-generate-daemon-contract-schemas-from-sources.md), [ADR-0044](./ADR-0044-catch-schema-drift-in-ci-and-at-runtime.md), and [ADR-0082](./ADR-0082-count-seven-schema-registries-and-pin-the-bench-sing-box-by-file.md): compile-time contract/schema coupling and `sing-box-extended.sha256` pin;
- [ADR-0052](./ADR-0052-protect-the-panel-with-an-optional-password-and-a-cookie-session.md): persistent cookie sessions across daemon restarts;
- [ADR-0106](./ADR-0106-route-daemon-internet-requests-with-self-mark-or-sing-box-tools-connect.md): shared daemon outbound HTTP transport;
- Prior art: [`DanielLavrushin/b4`](https://github.com/DanielLavrushin/b4) and [`b4/install.sh`](https://github.com/DanielLavrushin/b4/blob/main/install.sh).
