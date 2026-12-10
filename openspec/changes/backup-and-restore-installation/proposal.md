## Why

Configuration version history (`AC-15`) restores an earlier routing configuration and its custom rule-set lists on the same router. Reinstalling metabox after a reset or moving it to replacement OpenWrt hardware still requires copying router settings, daemon state, Transport Layer Security (`TLS`) trust material and referenced files over Secure Shell (`SSH`) by hand, and fixing router-specific network interfaces before traffic interception or the panel can start safely.

Issue: #558.

## What Changes

Add a manual installation backup and restore workflow under `Settings → System`:

- **Versioned installation backup export (`AC-145`, daemon and panel):** export a portable archive with a verified manifest of Secure Hash Algorithm 256-bit (`SHA-256`) file digests, the active routing configuration, managed custom rule-set lists, referenced local files in the core configuration directory, persistent daemon state (custom device names, outbound labels and usual latency norms, the panel password hash, the Model Context Protocol (`MCP`) token hash, and the daemon-issued TLS root certificate authority (`CA`)), and portable OpenWrt Unified Configuration Interface (`UCI`) settings for metabox. Warn before download that credentials and private keys are included unmasked, and exclude active browser sessions, leaf server certificates, runtime caches, logs, configuration version history and recovery archives.
- **Format migration and archive validation (`AC-146`, daemon):** validate archive limits, path confinement and per-entry digests before staging; migrate older backup format versions forward sequentially; and reject unsupported newer format versions, raw configurations and shareable diagnostic bundles (`#559`) with specific error codes.
- **Exact restore preview and cross-router resolution (`AC-146`, daemon and panel):** stage an uploaded archive or the saved pre-restore recovery archive without writing live files; display secret-masked (`AC-66`) item-by-item changes and core validation results; and block restore until the owner resolves any missing, inactive, unresolved, unknown or uplink network interfaces ([ADR-0103](../../../docs/adr/ADR-0103-discover-interception-networks-from-openwrt.md)) across interception, panel listeners and core configuration bindings, as well as missing external HTTPS certificate paths.
- **Pre-restore recovery copy and transactional Apply (`AC-146`, daemon and panel):** disable restore while an unapplied configuration draft or another Apply transaction is active; save one atomic pre-restore recovery archive before modifying live state; run routing and interception changes through the Apply healthcheck, confirmation window, automatic rollback and startup replay; close stale target sessions while keeping the restoring operator authenticated for confirmation; and defer any panel listener or HTTPS restart until after confirmation succeeds.

## Capabilities

### Modified Capabilities

- `setup`: `AC-145` and `AC-146`.

## Impact

- `apps/metaboxd`: a new `internal/backup` package (archive writer/reader, `manifest.json` validator, sequential format migrator, `/tmp` preview staging, single-slot pre-restore recovery archive); `internal/apply` (unified restore transaction, confirmation window, rollback from the recovery archive and startup replay in `Manager.Settle`); `internal/config` (atomic enumeration and replacement of `<config-dir>` referenced files and `<state-dir>` state files under `os.Root`); `internal/uci` and `internal/dataplane` (`metabox.main` portable snapshot/restore alongside `metabox.dataplane` and `Reader.Networks` validation); `internal/clashapi` (bounded read-only projection for host interface references in `config.json`, documented in `apps/metaboxd/docs/guides/Architecture&Style.md`); `internal/auth`, `internal/mcp`, `internal/cert` and `internal/devices` (in-memory reload hooks and single-caller session continuity on `auth.json` restore); `internal/contract`, `internal/httpapi`, `internal/locale` and `main.go`. No new third-party Go dependencies (`archive/tar` and `compress/gzip` from the standard library).
- `apps/web`: `pages/Settings` (`SettingsSystem.tsx`), `features/Daemon/DaemonBackup`, `entities/Daemon` (active restore transaction tracking in `Status`), `entities/Config` (byte-preserving JSON with Comments (`JSONC`) token rewrite when remapping a core configuration host interface), `src/test/handlers.ts` (mock stand parity), English and Russian slice dictionaries, and `shared/api/daemon.generated.ts` via `make schema-daemon`.
- `.devcontainer`: OpenWrt bench checks covering export, cross-router interface mismatch resolution, confirmation-window rollback and SSH inspection of `recovery-backup.tar.gz`.
- `docs/adr/` (architecture decision record for the installation backup format, secret/certificate rules and single-slot recovery copy), `docs/Verification.md`, `docs/Recovery.md` and `docs/Recovery.ru.md`, `README.md` and `README.ru.md`, and the derived Russian translation of `openspec/specs/setup/spec.md` on the documentation site.

## Already built

Nothing of the installation backup archive or restore flow. Pieces the change stands on:

- Sysupgrade persistence paths: `apps/metaboxd/package/lib/upgrade/keep.d/metaboxd` identifies `/etc/config/metabox` and `/etc/metabox/` as metabox's persistent router state alongside `/etc/sing-box`.
- Confinement and atomic writes: `apps/metaboxd/internal/config` (`config.go`, `atomic.go`, `lists.go`, `outbounds.go`) reads, stages (`StageCandidate`) and atomically writes `<config-dir>` and `<state-dir>` files through `os.Root` without following escaping symlinks.
- Apply transactions, rollback and startup replay: `apps/metaboxd/internal/apply` (`apply.go`, `plane.go`) coordinates exclusive configuration and dataplane transactions, healthchecks, confirmation windows and `Manager.Settle` startup replay ([ADR-0002](../../../docs/adr/ADR-0002-apply-protocol-and-config-ownership.md)).
- OpenWrt network discovery and UCI snapshots: `apps/metaboxd/internal/dataplane` (`networks.go`, `write.go`) discovers and classifies `local`, `uplink` and `unknown` networks from `netifd` and `fw4` ([ADR-0103](../../../docs/adr/ADR-0103-discover-interception-networks-from-openwrt.md)) and snapshots/restores UCI sections via `uci -q batch` with read-back verification.
- Authentication, MCP, TLS and device registries: `apps/metaboxd/internal/auth` (Password-Based Key Derivation Function 2 (`PBKDF2-HMAC-SHA256`) hash in `auth.json`, separate `sessions.json`, caller session re-issuance on password change; [ADR-0052](../../../docs/adr/ADR-0052-protect-the-panel-with-an-optional-password-and-a-cookie-session.md)), `apps/metaboxd/internal/mcp` (`SHA-256` token hash in `mcp.json`; [ADR-0055](../../../docs/adr/ADR-0055-embed-a-read-only-mcp-server-in-the-daemon-with-the-official-go-sdk.md)), `apps/metaboxd/internal/cert` (local root CA `tls/ca.{crt,key}` with automatic `server.{crt,key}` issuance for current listen addresses; [ADR-0056](../../../docs/adr/ADR-0056-serve-the-panel-over-https-with-a-root-the-daemon-issues.md)), and `apps/metaboxd/internal/devices` (`devices.json`; [ADR-0048](../../../docs/adr/ADR-0048-keep-device-names-in-the-daemon-state-and-list-devices-from-dhcp.md)).
- Secret masking and Settings layout: `tools/schemagen` prints the secret field catalogue (`AC-66`), and `apps/web/src/pages/Settings/ui/SettingsSystem.tsx` implements the `Settings → System` grid where the approved Settings plan reserves a Recovery group ([archived `settings-screen` design](../archive/2026-12-06-settings-screen/design.md)).

## Out of scope

- Automatic scheduled backups and rolling retention of multiple recovery archives on flash storage: deferred by issue #558 until storage and flash-write limits are defined; only manual export/restore and one overwritten pre-restore recovery slot (`recovery-backup.tar.gz`) are built here.
- Shareable redacted diagnostic bundles and bounded debug traces: covered separately in Diagnostics (issue #559, roadmap item 15); diagnostic bundles mask secrets and are rejected by the backup restore endpoint.
- Configuration version history (`versions/`, `AC-15`): remains a local per-installation history for quick routing rollbacks and is neither exported into installation backups nor replaced by `recovery-backup.tar.gz`.
- OpenWrt system configuration outside metabox (`uci network`, `uci firewall`, `uci wireless`, static Dynamic Host Configuration Protocol (`DHCP`) leases of `AC-80` in `uci dhcp`, and external Automatic Certificate Management Environment (`ACME`) or `uhttpd` certificates outside `<config-dir>` and `<state-dir>`): owned by OpenWrt `sysupgrade` backups and LuCI/UCI.
- Encrypting the downloaded backup archive with a separate passphrase, or restoring over MCP: deferred to dedicated security-scoped changes if requested later.
- Reorganizing `Settings` to move Updates and Recovery into a fourth `Maintenance` section: deferred until both groups ship and are evaluated together ([archived `settings-screen` design](../archive/2026-12-06-settings-screen/design.md)).

## Open questions

None.
