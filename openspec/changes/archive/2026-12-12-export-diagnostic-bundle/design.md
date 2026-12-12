# Diagnostic bundle and bounded reproduction trace

## Context

See [`proposal.md`](./proposal.md) for motivation and scope.

Today `Diagnostics` (`apps/web/src/pages/Diagnostics/`) renders contextual service-route checks (`DiagnosticsServiceCard`) and on-demand interception checks (`GET /api/diag`, `internal/diag.Checker`). Core logs are read separately on the `Logs` screen (`GET /api/logs`, `internal/logs.Reader`) from `log.output` or OpenWrt `logread`. Secret masking already exists in two places driven by one `tools/schemagen` secret key catalogue ([ADR-0001](../../../docs/adr/ADR-0001-generate-schema-from-fork-registries.md), [ADR-0063](../../../docs/adr/ADR-0063-serve-mcp-agents-a-field-reference-generated-from-the-fork-schema.md)): form field masking in the panel and token-level JSONC masking plus URL redaction in `internal/mcp/mask.go` and `internal/redaction/redaction.go` ([ADR-0055](../../../docs/adr/ADR-0055-embed-a-read-only-mcp-server-in-the-daemon-with-the-official-go-sdk.md)).

Three architectural constraints shape this change:

1. **No unnecessary service or firewall restarts.** Under fail-closed interception ([ADR-0047](../../../docs/adr/ADR-0047-set-up-lan-interception-in-the-singbox-init-script.md), [ADR-0069](../../../docs/adr/ADR-0069-manage-only-the-metabox-singbox-service.md)), restarting `metabox-singbox` drops active connections and interrupts LAN DNS for several seconds, while writing `debug` to `logread` floods OpenWrt's 64 KiB `logd` ring buffer.
2. **In-core observable log stream.** In the pinned `sing-box-extended` fork (`box.go` and `log/observable.go`), whenever `experimental.clash_api.external_controller` is configured (guaranteed on Apply by [ADR-0002](../../../docs/adr/ADR-0002-apply-protocol-and-config-ownership.md)) and `log.disabled` is not `true`, the core constructs its log factory with `Observable: true`. Its file and `stderr` output stay filtered at the configured `log.level`, while Clash API `GET /logs?level=debug` streams chunked HTTP JSON lines (`{"type":"debug","payload":"..."}`) on demand without a WebSocket upgrade or core restart ([ADR-0006](../../../docs/adr/ADR-0006-read-runtime-from-clash-api-and-optional-grpc.md)).
3. **Bounded daemon memory.** `metaboxd` runs for months without restarting (`apps/metaboxd/docs/guides/DeviceIO.md#resources`), so any in-memory trace buffer must enforce hard byte, line, duration, and idle time-to-live (TTL) ceilings.

## Design brief

Following [`apps/web/docs/guides/Design.md#ui-workflow`](../../../apps/web/docs/guides/Design.md#ui-workflow) and [ADR-0078](../../../docs/adr/ADR-0078-gate-panel-design-with-the-impeccable-detector-a-brief-and-an-independent-critique.md):

- **User question.** What exact router state, masked configuration, and recent or traced logs am I saving to report a problem, and which addresses or identifiers are still visible in that file?
- **Placement and hierarchy.** Add a **Diagnostic bundle** surface card below the existing **Interception checks** card on `DiagnosticsPage`. Keep contextual service-route diagnostics and interception checks above it unchanged so the screen reads top-to-bottom: check a specific service or interception first, then capture a trace or export a bundle if the issue needs reporting.
- **Controls and flow.**
  1. **Optional reproduction trace bar** at the top of the card: a duration select (`15 s`, `60 s` default, `180 s`, `300 s`), a **Start trace** button (switches to **Stop trace** while recording), a live status badge with tabular figures (`tabular-nums`) showing remaining seconds and buffered size (`Recording · 42 s · 84 KiB / 512 KiB` or `Captured · 310 entries`), and a **Clear trace** ghost button once a trace is captured.
  2. **Preview and export bar**: a **Prepare bundle** button (relabeled **Refresh preview** once loaded), an **Include reproduction trace** checkbox when a captured trace is available (checked by default), and a **Download JSON** button that remains disabled until the preview matching the current toggle state is loaded. Downloading saves the exact previewed JSON string locally as `metabox-diagnostics-<YYYY-MM-DDTHH-mm-ss>.json`.
  3. **Privacy and retained-identifiers disclosure**: a persistent two-column notice inside the card (stacking to one column on narrow viewports) contrasting **Masked or omitted** items (catalogued configuration secrets as `••••••`, URL paths and queries after `scheme://host`, non-rule-name JSON comments, panel password hashes and sessions, Model Context Protocol (MCP) tokens, Transport Layer Security (TLS) private keys, raw custom rule-set bodies) against **Visible in this bundle** items (proxy server hosts and ports, TLS Server Name Indication (`server_name`) and `public_key` values, subscription and remote rule-set hosts, LAN interface names and subnets, listed or excluded device IPv4 and MAC addresses, outbound tags, rule names and conditions, routing and `metabox_*` firewall counters, and plain-text destination domains or IP addresses inside core log messages).
  4. **Exact content viewer**: section navigation pills (`Summary & versions`, `Settings & interception`, `Routes & firewall`, `Configuration`, `Log tail`, `Reproduction trace` when included, and `Exact file (JSON)`) with per-section status badges (`ok`, `skipped`, `unavailable`). The `Exact file (JSON)` view renders the complete pretty-printed JSON payload in `Fira Code Variable` (`fontFeature: "'calt' 0"`) inside a bounded vertical and horizontal scroll container so the user can inspect every byte before saving.
- **States and responsive stability.**
  - **Idle**: explains that preparing a bundle is read-only, sends nothing outside the LAN, and produces a troubleshooting file that cannot be restored as a backup.
  - **Loading**: `SkeletonRows` inside the preview body without shifting the toolbar.
  - **Active trace**: live countdown and byte meter use fixed-width tabular numbers so ticks do not shift neighboring controls; screen readers receive polite status announcements on trace start, completion, and buffer truncation.
  - **Degraded subsystems**: when the core is stopped, `config.json` is missing, `nft` is absent, or `log.disabled` prevents core trace streaming, the bundle still renders and marks only the affected section or core trace stream as unavailable with its localized reason rather than presenting it as empty (`UX-8`).
  - **Narrow widths (`375 px` / `320 px` and `200%` text resize)**: action buttons and selects wrap cleanly with `44 px` minimum touch height (`max-md:min-h-11 pointer-coarse:min-h-11`), disclosure columns stack, and monospace JSON scrolls within its card container without horizontal page overflow.

## Goals / Non-Goals

**Goals:**

- Guarantee byte-for-byte identity between the text inspected in the panel preview and the locally downloaded file.
- Reuse one generated secret key catalogue across panel forms, MCP tools, and diagnostic bundles without violating the `internal/mcp` SDK boundary ([ADR-0055](../../../docs/adr/ADR-0055-embed-a-read-only-mcp-server-in-the-daemon-with-the-official-go-sdk.md)) or introducing a Go config schema model.
- Capture verbose reproduction traces across both core and daemon in bounded memory with zero config writes, zero core or dataplane restarts, and automatic verbosity restoration across expiry, shutdown, and crashes.

**Non-Goals:**

- Multi-file `.tar.gz` or `.zip` archive packaging (reserved for the full installation backup in issue #558).
- Active network probes during bundle assembly that mutate core `urltest` delay history or send external traffic unexpectedly.
- Persisting trace buffers across daemon restarts.

## Decisions

### 1. Single structured JSON envelope serialized identically in preview and download

The bundle is a single UTF-8 JSON document (`contract.DiagnosticBundle`) with top-level marker fields:

- `kind`: `"metabox.diagnostic-bundle"`
- `bundle_version`: `1`
- `restorable`: `false`
- `generated_at`: router clock timestamp in RFC 3339 (paired with `daemon_uptime_seconds` because the router has no real-time clock before Network Time Protocol synchronization)
- `privacy`: structured lists of `masked_or_omitted` categories and `retained_identifiers` present in the snapshot
- Named section objects (`system`, `settings`, `diagnostics`, `network`, `config`, `logs`, and optional `trace`), each carrying `status` (`ok`, `skipped`, or `unavailable`), optional `reason` / `detail`, and section data

The panel formats the validated response deterministically (2-space indentation) for the `Exact file (JSON)` tab and creates the download `Blob` from that exact string (`URL.createObjectURL`), matching `ConnectionExport.download.ts`.

To enforce the non-backup contract at the daemon boundary, `internal/clashapi` adds a minimal one-field read-only projection `IsDiagnosticBundle(data []byte) bool` (checking whether top-level `kind` equals `"metabox.diagnostic-bundle"`, recorded in `Architecture&Style.md#bounded-read-only-config-projections`), and `apply.Manager.Start` rejects it with `422` `diagnostic_bundle_not_config` ([ADR-0021](../../../docs/adr/ADR-0021-print-contract-enumerations-as-value-lists.md)) before running `sing-box check` or touching disk.

- _Alternative considered_: Exporting a `.tar.gz` or `.zip` archive of separate text files. Rejected because binary archives cannot be inspected byte-for-byte in the panel or pasted directly into an issue comment, and they blur the boundary with the restorable installation archive in issue #558.

### 2. Shared token-level redaction in `internal/redaction` without importing the MCP SDK

Move `maskConfig` and `maskRuleName` from `internal/mcp/mask.go` into `internal/redaction` as `MaskConfig(data []byte, isSecretKey func(string) bool) []byte` and `MaskRuleName(name string) string`. `internal/mcp` keeps `fields.generated.go` (`make schema` output) and exports `IsSecretKey(key string) bool`, which `main.go` passes into the diagnostic bundle assembler.

- **Configuration masking**: `redaction.MaskConfig` scans JSON/JSONC tokens byte-by-byte without decoding into `map[string]any`, masks every string inside any key matched case-insensitively by `IsSecretKey` with `••••••`, masks `url` and `download_url` values after `scheme://host` via `redaction.URL`, and strips `//` and `/* */` comments so commented-out outbounds holding passwords cannot leak. Rule names are extracted beforehand via `clashapi.ReadRuleNames` and sanitized with `redaction.MaskRuleName` (control/format runes stripped, URLs masked after host).
- **Daemon state and Unified Configuration Interface (UCI) boundaries**: the bundle assembler never reads `auth.json`, `sessions.json`, `mcp.json`, TLS key files (`tls/*.key` or `-https-key`), or raw custom rule-set bodies (`rule-sets/*.json`). Instead, `settings` reports boolean flags (`auth_enabled`, `mcp_enabled`, `https_enabled`, `custom_https_cert` without key paths), `lang`, `log_level`, `confirm_window_seconds`, and the normalized `dataplane.Model` ([ADR-0052](../../../docs/adr/ADR-0052-protect-the-panel-with-an-optional-password-and-a-cookie-session.md), [ADR-0056](../../../docs/adr/ADR-0056-serve-the-panel-over-https-with-a-root-the-daemon-issues.md)). Custom rule-set files are summarized by filename, byte size, and SHA-256 digest alongside `ruleset.CachedReader` metadata.
- **Log and error URL redaction**: `redaction.URLs` runs over `service.lastError`, every `logs` tail entry, and every `trace` entry.

- _Alternative considered_: Moving `fields.generated.go` to `internal/redaction` by modifying `tools/schemagen`. Rejected because `fields.generated.go` also contains the MCP field graph (`fieldNodes`), and passing `mcp.IsSecretKey` from `main.go` shares the generated secret list with zero generator churn and zero cross-package SDK dependency.

### 3. Zero-restart bounded reproduction trace via Clash API `/logs` and an atomic `slog` sink

A dedicated `diag.Tracer` owns at most one active or retained trace in daemon memory:

- **Core verbose stream without restarts**: when a trace starts (`POST /api/diag/trace` with `duration_seconds` in `15..300`, default `60`), `Tracer` reads `clashapi.ReadBlockedLog` and `clashapi.Read` from the applied config. If `log.disabled` is `true`, core stream status is recorded as `core_log_disabled`. Otherwise `Tracer` opens a context-bound HTTP request to Clash API `GET /logs?level=debug` with the controller `Bearer` secret and decodes streamed JSON lines (`{type, payload}`), masking URLs with `redaction.URLs` and stamping daemon receipt time. If the controller does not answer, core stream status is `runtime_unavailable`; no core restart is attempted.
- **Daemon verbose capture without flooding `logd`**: `main.go` combines the existing `stdout` `slog.TextHandler` (which stays fixed at the startup `-log-level` flag so OpenWrt `logd` is never flooded) with a lightweight `Tracer.LogHandler()` (`slog.NewMultiHandler` in Go 1.26). `LogHandler().Enabled` performs one atomic load of the active trace flag: `false` when idle (zero hot-path allocations), and `level >= slog.LevelDebug` while a trace is recording. Formatted daemon records pass through `redaction.URLs` into the trace buffer (`source: "daemon"`). Errors and attributes already exclude secrets and request bodies per `ErrorsAndLogging.md`.
- **Hard memory and time ceilings**: each line is clamped to `4 KiB` (`logs.lineLimit`). The ring buffer holds at most `2,000` entries and `512 KiB` of UTF-8 message bytes; when full, it evicts the oldest entries, sets `truncated: true`, and increments `dropped_entries`.
- **Automatic restoration and cleanup**: a `time.AfterFunc` / context deadline cancels the Clash API stream and flips the atomic `slog` trace flag off when `duration_seconds` elapses, on `POST /api/diag/trace/stop`, on `DELETE /api/diag/trace`, or on `Tracer.Close()` during daemon shutdown. Once stopped or expired, an idle timer releases the backing slice after `15 minutes` if not cleared earlier. Because neither `config.json` nor `/etc/config/metabox` is modified on disk, `kill -9` or power loss leaves normal verbosity untouched on the next start.

- _Alternative considered_: Editing `log.level` to `"debug"` in `config.json` (or via a private launcher snapshot) and restarting `metabox-singbox`, then restarting again to restore. Rejected because two core restarts under fail-closed interception cut LAN traffic and DNS twice around the exact intermittent issue the owner is trying to reproduce, and write verbose lines into the 64 KiB `logd` ring.

### 4. Side-effect-free bundle assembly with bounded device reads

`GET /api/diag/bundle` (`diag.Bundler.Assemble`) only reads state and runs under a request context with per-collector timeouts (`5 s`):

- **Interception checks**: calls `diag.Checker.Observe(ctx, proxy)` rather than `Checker.Run`, reporting last-recorded Clash API server latency without triggering active external probes or erasing `urltest` delay history (`diag.go`).
- **Routes, network inventory, and `nftables`**: reuses `dataplane.Reader.Networks(ctx)` ([ADR-0103](../../../docs/adr/ADR-0103-discover-interception-networks-from-openwrt.md)), `dataplane.Reader.Chains(ctx)`, and `singbox.Client.ReadDataplaneCheck(ctx)`, supplemented by explicit-argv `singbox.Exec` calls (never `sh -c`) for `ip rule list`, `ip -4 route show`, `ip route show table <route_table>` (each capped at `32 KiB`), and `nft` listings scoped strictly to `metabox_*` chains and sets plus the `dstnat`, `mangle_prerouting`, and `mangle_output` jump rules in `inet fw4` (capped at `64 KiB`). Scoping `nft` output to `metabox_*` and its jump hooks avoids dumping unrelated firewall tables or comments while preserving packet and byte counters needed to debug interception.
- **Core revision proof and proxy summary**: includes `route.RuleVerifier` / `singbox.Client.LoadedRevision` status ([ADR-0092](../../../docs/adr/ADR-0092-prove-applied-rule-links-from-the-managed-core-startup-snapshot.md)) and a bounded Clash API `/proxies` group selection summary when the runtime is reachable.
- **Bounded log tail**: reads `logs.Reader.Tail(ctx, lines, level)` (`lines` `1..1000`, default `200`, `redaction.URLs` applied).

### 5. HTTP API and contract surface

Declare all wire shapes in `internal/contract` (copying domain types per [ADR-0085](../../../docs/adr/ADR-0085-copy-domain-types-into-the-daemon-contract.md) and localized fallback errors per [ADR-0062](../../../docs/adr/ADR-0062-translate-operator-texts-with-an-english-keyed-catalogue-chosen-in-uci.md)) and regenerate `apps/web/src/shared/api/daemon.generated.ts` via `make schema-daemon`:

| Endpoint                    | Purpose                                                                                                                                                  |
| --------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `GET /api/diag/bundle`      | Assemble and return `contract.DiagnosticBundle` (`query`: `lines`, `level`, `proxy`, `trace=true\|false`); `Cache-Control: no-store`                     |
| `GET /api/diag/trace`       | Return `contract.DiagnosticTraceStatus` (state `idle`, `recording`, `captured`; remaining/elapsed seconds; entry/byte counts; `truncated`; stream state) |
| `POST /api/diag/trace`      | Start a bounded trace (`{duration_seconds}`); returns `409 trace_in_progress` if already recording so accidental double-clicks preserve an active run    |
| `POST /api/diag/trace/stop` | Stop an active trace immediately and transition to `captured`, restoring normal verbosity                                                                |
| `DELETE /api/diag/trace`    | Stop if active, zero and free the trace buffer, and return `204`                                                                                         |

All routes live under `/api/diag/*` inside the standard `checkHost`, `redirectToTLS`, `checkOrigin`, and `requireSession` middleware chain ([ADR-0041](../../../docs/adr/ADR-0041-run-v1-without-authentication-behind-network-and-origin-checks.md), [ADR-0052](../../../docs/adr/ADR-0052-protect-the-panel-with-an-optional-password-and-a-cookie-session.md)), and every new route gets a matching handler in `apps/web/src/test/handlers.ts` (`mockStand.test.js`, [ADR-0075](../../../docs/adr/ADR-0075-run-end-to-end-scenarios-with-playwright-test-on-the-mock-stand-and-the-live-daemon.md)).

## Risks / Trade-offs

- **[Plain-text destination hosts or IPs in core logs]** → `sing-box` debug and info lines print connected domains and IP addresses outside `scheme://...` URLs. Attempting heuristic regex masking of every domain or IPv4 literal would destroy the routing evidence needed for troubleshooting (such as DNS answers, matched rules, and port numbers). Mitigation: mask all `scheme://...` URL paths/queries/credentials, highlight retained plain-text log identifiers in the privacy disclosure, and require loading the exact preview before enabling download.
- **[High connection churn during a `debug` trace]** → Busy routers can emit thousands of `debug` lines within seconds. Mitigation: clamp each line to `4 KiB`, cap the ring buffer at `2,000` entries and `512 KiB`, cap duration at `300 s`, keep verbose output off `logd` and disk, and auto-release idle captured buffers after `15 minutes`.
- **[Unrecognized custom credential keys outside the fork schema]** → Handwritten JSON with an arbitrary non-schema key name not matching the generator suffixes (`*key`, `*password`, `*secret`, `*token`, `*psk`, `*passphrase`, `*uuid`, `auth`, `auth_str`, `url`, `download_url`) would not match `IsSecretKey`. Mitigation: strip non-rule-name comments and let the owner inspect the full `Exact file (JSON)` preview before local download.
- **[Core started with `log.disabled: true`]** → `sing-box` uses `nopFactory` when `log.disabled` is `true`, so Clash API `GET /logs` returns `204` with no entries. Mitigation: detect `log.disabled` via `clashapi.ReadBlockedLog`, report `core_log_disabled` explicitly in the trace status so missing core entries are distinguished from silence (`UX-8`), and still capture daemon debug trace entries without restarting the core.

## Migration Plan

All HTTP routes and contract types are additive, and no persistent files are written to `/etc/metabox` or `/etc/sing-box`. Existing `GET /api/diag`, `GET /api/logs`, and MCP tools continue unchanged. Rolling back removes the `/api/diag/bundle` and `/api/diag/trace*` routes and the `Diagnostic bundle` card on `Diagnostics` without any on-disk cleanup. Derived Russian documentation translations follow [ADR-0081](../../../docs/adr/ADR-0081-keep-behaviour-specs-and-changes-in-openspec.md) and [ADR-0104](../../../docs/adr/ADR-0104-build-the-docs-site-with-vitepress-and-verify-spec-translations.md) when the change is archived.
