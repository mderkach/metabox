## Why

Updating the panel and the core takes SSH today; the router owner needs to see when a new release is out and install it from the panel with verification and automatic rollback.

Issue: #367.

## What Changes

Neither criterion has code beyond showing the installed versions. To build:

- **Release pin publication (AC-81, AC-82):** ship `sing-box-extended.sha256` in each GitHub Release, per channel (`stable`, `testing`) on the `apk` repository site, and embedded in `metaboxd`. Latest core is the version pinned in metabox; a newer fork release reaches the panel only with a new metabox release.
- **Shared daemon request route (AC-81):** one stored setting for all daemon requests to the internet (release checks, package downloads and the rule set catalog): `direct` (default) or through a chosen configured outbound.
- **Release checker (AC-81, daemon):** check `metaboxd` from the router's subscribed `apk` channel feed with GitHub Releases as fallback, and read the latest core version from the metabox release's `sing-box-extended.sha256`, once a day and on request; off by default; state kept across restarts.
- **Release status and controls (AC-81, panel):** expand the Versions card in Settings → System into Updates showing installed and latest versions side by side, the opt-in check switch, the shared request-route selector and Check now.
- **Space and memory preflight (AC-82, daemon):** check available memory and free space with a safety margin before any download or `.apk` upload; refuse on shortage with the bytes needed and available.
- **Core installation and rollback (AC-82, daemon):** download `sing-box-extended` to `/tmp` (never `/overlay`), verify its SHA-256 against the metabox release pin, and install it as an Apply transaction with backup, restart, healthcheck, confirmation window, rollback and start replay.
- **`metaboxd` installation and rollback (AC-82, daemon):** install `metaboxd` from the subscribed `apk` feed, GitHub Release assets or a browser `.apk` upload — always through `apk` with the project feed key check — via a detached `procd` helper that waits for the new panel to answer and otherwise reinstalls the previous cached package through `apk`.
- **Install flow, draft gate and reload (AC-82, panel):** disable update actions while an unapplied config draft exists ("apply or discard your changes first"); drive the core confirmation window, manual `.apk` upload, and reconnection across `metaboxd`'s restart so the session and open screen stay and a reload loads the new assets.

## Capabilities

### Modified Capabilities

- `setup`: AC-81 and AC-82.

## Impact

- Release pipeline and packaging: `.github/scripts/release-bundle.py`, `.github/scripts/publish-release.sh`, `.github/tests/test_release_publish.py`, `.github/workflows/apk-repo.yml`, `.devcontainer/target/Dockerfile` and `Makefile` (`sing-box-extended.sha256` shipped with the release, channel index and `metaboxd`).
- `apps/metaboxd`: a new package for release checks, preflight and installation; a shared outbound HTTP transport wired into both the release client and `internal/ruleset` (`github.go`, `updater.go`); `internal/apply` (core binary transaction and start replay); `internal/config` (stored update settings/state and helper result); `internal/clashapi` (bounded config projection if needed for the outbound transport, documented in `apps/metaboxd/docs/guides/Architecture&Style.md`); `internal/contract`, `internal/httpapi`, `internal/locale` and `main.go`; a helper script in `apps/metaboxd/package/lib/metabox/` launched under `procd`.
- `apps/web`: `pages/Settings` (`SettingsSystem.tsx`), `entities/Daemon`, a new update feature slice, `src/test/handlers.ts` (mock stand parity), English and Russian slice dictionaries, and `shared/api/daemon.generated.ts` via `make schema-daemon`.
- `.devcontainer`: OpenWrt bench scenarios for core healthcheck rollback and `metaboxd` self-update + rollback under `procd`.
- `docs/adr/` (architecture decision records for the shared daemon outbound transport and detached `procd` self-update with `apk` rollback), `docs/Verification.md`, `install.sh`, `README.md`, `README.ru.md`, `docs/Maintaining.md` and `docs/Maintaining.ru.md`.

## Already built

Nothing of the release check or package installation. Pieces the change stands on:

- Installed versions and schema drift: `Status.Version`, `Status.Core.Version` and `version.Schema` in `apps/metaboxd/internal/contract/contract.go` and `apps/metaboxd/internal/version/version.go`; `SettingsSystem.tsx` renders the Versions card alongside service controls and `DataplaneSettings` (`apps/web/src/pages/Settings/ui/SettingsSystem.tsx`), and `schemaDrift` compares the core binary version with `SCHEMA_FORK_VERSION` (`apps/web/src/entities/Daemon/model/Daemon.version.ts`).
- Daily GitHub checker and persistent state store: `apps/metaboxd/internal/ruleset/updater.go` and `github.go` run a 24-hour refresh with 1-hour retry and atomic cache writes through `config.Store` (`apps/metaboxd/internal/config/config.go`), currently without a route choice.
- Direct socket mark and lock-free `cache.db` copy: `apps/metaboxd/internal/diag/mark_linux.go` marks direct router sockets with `self_mark` to bypass `metabox_output_redir`; `apps/metaboxd/internal/ruleset/cached.go` and `apps/metaboxd/internal/cachefile` make a verified copy of the running core's `cache.db` in `/tmp` without taking the bbolt lock ([ADR-0091](../../../docs/adr/ADR-0091-read-rule-set-check-times-from-a-checked-copy-of-the-cache-file.md)).
- Config draft detection: `selectConfigDirty` in `apps/web/src/entities/Config/model/Config.selectors.ts` tracks unapplied config and rule-set list edits.
- Apply protocol and honest rollback: `apps/metaboxd/internal/apply` runs config and dataplane transactions with confirmation windows, healthcheck after rollback and non-blocking start replay via `Manager.Settle`.
- Daemon restart and session survival: `apps/metaboxd/internal/auth/auth.go` persists sessions across restarts; `apps/metaboxd/internal/restart/restart.go` and `apps/web/src/features/Daemon/DaemonControl/api/DaemonControl.api.ts` (`waitForNewInstance` by `Status.Instance`, paired with `DaemonBanner.tsx`) wait for a new `metaboxd` process; `apps/metaboxd/internal/webui/webui.go` serves `index.html` with `Cache-Control: no-cache` and hashed assets as `immutable`.
- Signed packages, channels and core pin: `sing-box-extended.sha256` at the repository root ([ADR-0082](../../../docs/adr/ADR-0082-count-seven-schema-registries-and-pin-the-bench-sing-box-by-file.md)), `keys/metabox-release.pem` ([ADR-0051](../../../docs/adr/ADR-0051-publish-releases-from-a-tag-workflow-and-sign-the-apk.md)), `.github/workflows/apk-repo.yml` (`stable` and `testing` channels, [ADR-0057](../../../docs/adr/ADR-0057-publish-the-apk-repository-on-github-pages-rebuilt-from-releases.md)), `install.sh` ([ADR-0058](../../../docs/adr/ADR-0058-install-on-a-clean-router-with-a-script-on-top-of-the-apk-repository.md)) and `apps/metaboxd/package-scripts/post-upgrade`.

## Out of scope

- Feed sources and adapters for other cores: roadmap item 1, named in AC-82.
- Updating the embedded schema independently of `metaboxd`, or offering fork releases newer than the metabox release pin: latest core is strictly the metabox pin, and runtime schema drift stays governed by [ADR-0044](../../../docs/adr/ADR-0044-catch-schema-drift-in-ci-and-at-runtime.md).
- Release pipeline and sysupgrade follow-ups outside shipping `sing-box-extended.sha256`: key rotation (issue #257) and feed survival across OpenWrt `sysupgrade` (issue #230).
- Promoting Updates into a separate Maintenance section of Settings: deferred until a Recovery group also ships ([archived `settings-screen` design](../archive/2026-12-06-settings-screen/design.md)).
- Automatic background installation without an explicit user action.

## Open questions

None. The owner answered every open question on 2026-11-19 in issue #367; the decisions are recorded in [design.md](design.md).
