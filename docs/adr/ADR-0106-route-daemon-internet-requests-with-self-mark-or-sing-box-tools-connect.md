# ADR-0106. Route daemon internet requests directly with self_mark or through sing-box tools connect

- Status: Accepted
- Date: 2026-12-25
- Deciders: repository owner
- Superseded by (as to the static 64 MiB full-file cache snapshot limit): [ADR-0110](./ADR-0110-gate-cache-snapshots-by-committed-size-and-ram-headroom.md)

## Context and problem statement

Issue [#367](https://github.com/mderkach/metabox/issues/367) and the [`2026-12-26-release-check-and-install`](../../openspec/changes/archive/2026-12-26-release-check-and-install/proposal.md) change introduce release checks (`AC-81`, acceptance criterion 81) and package installation (`AC-82`, acceptance criterion 82) in [`openspec/specs/setup/spec.md`](../../openspec/specs/setup/spec.md). Until this change, the only internet-bound Hypertext Transfer Protocol (HTTP) client in `metaboxd` was `ruleset.GitHub` ([`apps/metaboxd/internal/ruleset/github.go`](../../apps/metaboxd/internal/ruleset/github.go), [ADR-0034](./ADR-0034-keep-the-rule-set-catalog-in-the-daemon-and-refresh-it-daily.md)), which calls `https://api.github.com` with a default `http.Client` and unmarked Transmission Control Protocol (TCP) sockets.

With `AC-81` and `AC-82`, the daemon also downloads signed Alpine Package Keeper (`apk`) repository indexes (`packages.adb`), `sing-box-extended.sha256` pins, and `.apk` release packages from GitHub Pages (`mderkach.github.io`) and GitHub Releases (`api.github.com`, `github.com`, `objects.githubusercontent.com`). On uplinks where GitHub or GitHub Pages is blocked or throttled, direct requests fail; conversely, when a proxy outbound in the applied config is broken, the operator needs an explicit direct path to fetch an update. `AC-81` requires one shared route setting (`direct` by default, or a chosen configured outbound) governing release checks, package downloads, and the daily rule set catalog refresh.

Confirmed repository and fork facts (`sing-box-extended` `v1.14.10-extended-2.7.6`, pinned in [`tools/schemagen/go.mod`](../../tools/schemagen/go.mod)):

- **Router output interception.** When the dataplane (`metabox.dataplane` in OpenWrt Unified Configuration Interface, UCI; [`apps/metaboxd/package/etc/init.d/metabox-singbox`](../../apps/metaboxd/package/etc/init.d/metabox-singbox); [ADR-0047](./ADR-0047-set-up-lan-interception-in-the-singbox-init-script.md)) is active, the `nftables` (`nft`) output hook `metabox_output_redir` (`type nat hook output priority -105`) redirects all router-originated IPv4 TCP with `meta mark == 0` (except local and `wan_direct_cidr` sets) into `sing-box`'s `redirect_port`. Sockets carrying `SO_MARK = self_mark` (or any non-zero mark) return immediately and bypass `sing-box`. `apps/metaboxd/internal/diag/mark_linux.go` (moved by this decision to [`apps/metaboxd/internal/egress/mark_linux.go`](../../apps/metaboxd/internal/egress/mark_linux.go)) already sets `SO_MARK = model.SelfMark` under Linux `CAP_NET_ADMIN` (the daemon runs as `root` on OpenWrt) for direct reachability checks.
- **No generic proxy tunnel in the Clash API or standard router inbounds.** The fork's Clash API (`experimental/clashapi/server.go`) exposes latency probes (`/proxies/{name}/delay`) and runtime state, not an arbitrary TCP stream tunnel. Standard router configs define only `redirect`, `tproxy`, and `direct` (`dns-in`) inbounds; [`apps/metaboxd/internal/diag/probe_wire.go`](../../apps/metaboxd/internal/diag/probe_wire.go) can dial an outbound over Socket Secure version 5 (SOCKS5) or HTTP `CONNECT` only when the config happens to expose an unauthenticated loopback `socks`, `mixed`, or `http` inbound deterministically routed to that outbound, returning `method_unavailable` otherwise.
- **`sing-box tools connect` and `Box.PreStart()`.** The fork ships `sing-box tools connect [-c <cfg>] [-D <dir>] [-o <tag>] <host:port>` (`cmd/sing-box/cmd_tools_connect.go`, `cmd_tools.go`). It calls `box.New` and `Box.PreStart()` (`box.go`), looks up `<tag>` in `instance.Outbound()` (supporting direct outbounds, endpoints, proxy groups such as `selector`, `urltest`, and `fallback`, and `<provider-tag>/<outbound-tag>` members created by `remote`, `local`, and `inline` `providers`), dials `<host:port>` (passing domain names through `M.ParseSocksaddr` without pre-resolving them in the caller), and copies between `os.Stdin`/`os.Stdout` and the dialed `net.Conn`. `Box.PreStart()` runs `StartStateInitialize` for internal services and components, then `StartStateStart` only for `outbound`, `provider`, `dns-transport`, `network`, `connection`, `httpClient`, `router`, and `dns-router`. It does not start `inbound`, `service`, `endpoint`, `ntpService`, or the Clash API HTTP listener (`clashapi.Server.Start` binds its TCP port only at `StartStateStarted`), so `tools connect` does not collide with the running core's listening ports.
- **Exclusive `bbolt` lock on `cache.db` during `Box.PreStart()`.** `cachefile.CacheFile.Start` opens `experimental.cache_file` (`cache.db` by default) during `StartStateInitialize` — inside `Box.PreStart()` — with `bbolt.Open` in read-write mode (`10 × 1 s` timeout, `experimental/cachefile/cache.go`). Because the running `metabox-singbox` process holds an exclusive `flock` on the live `cache.db`, running `sing-box tools connect` against the live cache path blocks for 10 seconds and exits with a lock timeout whenever `experimental.cache_file.enabled` is true. [ADR-0091](./ADR-0091-read-rule-set-check-times-from-a-checked-copy-of-the-cache-file.md) (`internal/cachefile`) already creates a lock-free, meta-page-checked copy of the live `cache.db` in `/tmp` (`tmpfs`, Random-Access Memory, RAM).
- **Module and config boundaries.** [`apps/metaboxd/AGENTS.md`](../../apps/metaboxd/AGENTS.md) and [`Architecture&Style.md`](../../apps/metaboxd/docs/guides/Architecture&Style.md) keep `apps/metaboxd/go.mod` limited to the Model Context Protocol (MCP) Go SDK and `go.etcd.io/bbolt`, and treat the `sing-box` config as opaque bytes outside narrow read-only projections in `internal/clashapi`.

In scope: the shared outbound HTTP transport for internet requests originated by `metaboxd`, its `direct` and `outbound` modes, staging rules for `cache.db` and the config, and failure semantics. Out of scope: Local Area Network (LAN) client traffic, dataplane diagnostics (`internal/diag`), and loopback requests to the local Clash API or `/healthz`.

## Decision drivers

- One persisted route setting governs release checks, package/checksum downloads, and the rule set catalog updater with identical behavior (`AC-81`).
- `direct` requests bypass `metabox_output_redir` on OpenWrt even when router output interception is active or the running core's proxy route is broken.
- `outbound` requests work with every outbound protocol, endpoint, proxy group (`selector`, `urltest`, `fallback`), and `providers[]` entry (`remote`, `local`, `inline`) supported by `sing-box-extended`, without requiring user-configured local proxy inbounds or adding proxy libraries to `apps/metaboxd/go.mod`.
- Outbound requests never contend for the live `cache.db` lock, collide with listening ports, or restart `metabox-singbox`.
- Failures are explicit: a missing outbound tag or failed proxy dial returns a typed error and never falls back silently to `direct`.
- Temporary files live only in `/tmp` (`tmpfs`) for the duration of one check or download batch, and steady-state resident memory stays within the 64 MB daemon budget (`NFR-4` in [`openspec/specs/non-functional/spec.md`](../../openspec/specs/non-functional/spec.md)).

## Considered options

1. **Shared daemon HTTP transport using `SO_MARK = self_mark` sockets in `direct` mode and `sing-box tools connect` over stdin/stdout pipes against a `/tmp`-staged config and lock-free checked `cache.db` copy in `outbound` mode, without fallback.**
   - _Description_: extract a shared outbound transport package in `apps/metaboxd/internal/`. In `direct` mode on Linux, mark sockets with `SO_MARK = model.SelfMark` when `dataplane.Model` is active. In `outbound` mode, stage a private `/tmp` directory containing a lock-free checked copy of `cache.db` and a byte-edited copy of the applied config pointing `experimental.cache_file.path` at that copy (with `inbounds` and `services` stripped), then dial each HTTP connection through `sing-box tools connect -c <staged-config> -D <config-dir> -o <tag> <host:port>` while reusing HTTP keep-alive connections across the batch.
   - _Advantages_: zero new Go dependencies; supports every fork outbound type, group selection, and cached remote subscription; bypasses `metabox_output_redir` cleanly in `direct` mode; touches neither the running core's `bbolt` lock nor its ports.
   - _Drawbacks_: `outbound` mode spawns one short-lived `sing-box tools connect` child process per TCP connection in a batch (mitigated by HTTP keep-alive across the batch and infrequent daily/manual execution) and temporarily copies `cache.db` (capped at 64 MiB) into `/tmp` RAM for the batch duration.
   - **Chosen.**

2. **Keep unmarked `net.Dialer` sockets (`http.DefaultTransport`) and rely on `metabox_output_redir`.**
   - _Description_: leave daemon HTTP clients unmarked, as `ruleset.GitHub` works today.
   - _Advantages_: no socket options or child processes.
   - _Drawbacks_: gives no per-outbound choice (`AC-81`); when `metabox_output_redir` is enabled, router TCP is redirected into `sing-box` and follows general routing rules instead of an explicit setting, failing even for `direct` recovery when the default proxy route is down; when interception is disabled or in a state where router output is not redirected, proxy routing is unavailable altogether.
   - **Rejected.**

3. **Route `outbound` mode through a local SOCKS5 or HTTP `CONNECT` inbound on the running core.**
   - _Description_: either require a bound loopback `socks`/`mixed`/`http` inbound in the user's config (the `findBoundProxyInbound` approach in [`apps/metaboxd/internal/diag/probe_wire.go`](../../apps/metaboxd/internal/diag/probe_wire.go)) or inject temporary loopback inbounds into the running core's config.
   - _Advantages_: reuses the already-running `sing-box` process without spawning `tools connect`.
   - _Drawbacks_: standard router configs only define `redirect`, `tproxy`, and `direct` (`dns-in`) inbounds, so requiring a user inbound fails out of the box; injecting temporary inbounds into the live config violates config ownership ([ADR-0002](./ADR-0002-apply-protocol-and-config-ownership.md)) and would require reloading or restarting `metabox-singbox` just to run a release or catalog check.
   - **Rejected.**

4. **Import `sing-box-extended` outbound dialers into `apps/metaboxd/go.mod`.**
   - _Description_: link the fork's outbound packages directly into `metaboxd` and dial in-process.
   - _Advantages_: avoids spawning an external process.
   - _Drawbacks_: pulls the fork's 200+ transitive packages and `replace` block into `apps/metaboxd/go.mod`, adds several megabytes to `/usr/bin/metaboxd` ([ADR-0091](./ADR-0091-read-rule-set-check-times-from-a-checked-copy-of-the-cache-file.md)), and breaks the two-module separation documented in [`Architecture&Style.md`](../../apps/metaboxd/docs/guides/Architecture&Style.md).
   - **Rejected.**

5. **Run `sing-box tools connect` with `experimental.cache_file` disabled instead of copying `cache.db`.**
   - _Description_: disable `experimental.cache_file` in the staged config so `Box.PreStart()` opens no `bbolt` file.
   - _Advantages_: avoids copying `cache.db` into `/tmp`.
   - _Drawbacks_: outbounds defined inside remote subscription `providers` (`store_subscriptions: true`) either fail when their subscription URL is unreachable or trigger an extra network fetch on every batch, and `selector` groups fall back to their default member instead of the active selection stored in `cache.db`.
   - **Rejected.**

## Decision outcome

- Create a shared internal outbound HTTP transport package in `apps/metaboxd/internal/` and wire all internet-bound daemon HTTP clients to it: `internal/ruleset` (`github.go`, `updater.go`), the release checker, and package/hash downloaders. Move the Linux `SO_MARK` socket helper from `apps/metaboxd/internal/diag/` into [`apps/metaboxd/internal/egress/mark_linux.go`](../../apps/metaboxd/internal/egress/mark_linux.go) (and [`mark_other.go`](../../apps/metaboxd/internal/egress/mark_other.go)) so both `internal/diag` and the shared transport use one implementation.
- Persist the shared route setting (`mode`: `"direct"` or `"outbound"`, plus `outbound` tag when `mode == "outbound"`) in `config.Store` (`<state-dir>/updates.json`, mode `0600`, atomic write per [`DeviceIO.md`](../../apps/metaboxd/docs/guides/DeviceIO.md)), defaulting to `"direct"`. Updating the setting through the daemon HTTP API applies immediately to both release/package clients and `ruleset.Updater`.
- **`direct` mode rules:**
  - Read `dataplane.Model` on Linux before creating the batch dialer. When `model.Enabled` is true (or `model.SelfMark > 0` is readable under `CAP_NET_ADMIN`), set `SO_MARK = uint32(model.SelfMark)` on every dialed TCP socket via `net.Dialer.Control` so `metabox_output_redir` (`meta mark $dp_self_mark counter return`) lets the connection bypass `sing-box`.
  - On non-Linux hosts or when interception is disabled and `CAP_NET_ADMIN` is absent (local development and unprivileged tests), dial with a standard `net.Dialer`. If `model.Enabled` is true on Linux and `SO_MARK` cannot be applied, return a typed route error rather than dialing an unmarked socket into `metabox_output_redir`.
- **`outbound` mode rules:**
  - Validate the configured `outbound` tag against the applied config on disk via `clashapi.ReadEgress` (registered in the bounded read-only config projections table in [`Architecture&Style.md`](../../apps/metaboxd/docs/guides/Architecture&Style.md)):
    - Top-level `outbounds[]` (excluding `block`) and `endpoints[]` match by exact `tag`.
    - `providers[]` in `sing-box-extended` (`box.go`, `adapter/provider/adapter.go`) feed proxy groups and register individual member outbounds in `instance.Outbound()` under `<provider-tag>/<outbound-tag>` (defaulting `<provider-tag>` to the provider's zero-based array index when `tag` is omitted, and `<outbound-tag>` to the member's index or `#N` deduplicated suffix). `inline` providers without `remove_emojis` are checked statically by exact `<provider-tag>/<outbound-tag>` (excluding `block` members) before spawning `sing-box`; `remote` and `local` providers (whose member lists live in `cache.db`/remote subscriptions or local files under `-D <config-dir>`) and `inline` providers with `remove_emojis` are pre-checked by configured `<provider-tag>/` prefix before spawning `sing-box` and verified by `sing-box tools connect` at `Box.PreStart()` (mapping `outbound not found:` to `outbound_missing`). If there is no applied config or the tag matches neither a static entry nor a configured dynamic `<provider-tag>/` prefix, fail with `outbound_missing` before spawning `sing-box`.
  - Create a private staging directory in `/tmp` (`0700`, `os.MkdirTemp`) per check or download batch:
    1. When `experimental.cache_file.enabled` is true and the live cache file exists (resolved from the service `-D` working directory, bounded by the 64 MiB limit of [ADR-0091](./ADR-0091-read-rule-set-check-times-from-a-checked-copy-of-the-cache-file.md)), make a lock-free meta-page-verified copy of `cache.db` in the staging directory without taking `flock` on the live file.
    2. Write `<staged-config>` in the staging directory by narrow byte edits on the applied config bytes: strip `inbounds` and `services`, preserve `route` (including `route.default_mark`, so upstream sockets opened by `tools connect` carry the configured mark and do not loop into `metabox_output_redir`), and rewrite `experimental.cache_file.path` to the staged `cache.db` copy (or set `experimental.cache_file.enabled` to `false` when no live cache file exists on disk). Never serialize a Go config struct or write staged bytes back to `/etc/sing-box`.
  - Dial each TCP connection in the batch `http.Transport` (`DialContext`) by launching `<singbox-binary> tools connect -c <staged-config> -D <config-dir> -o <tag> <host:port>` via `exec.CommandContext` with explicit arguments (never `sh -c`), `WaitDelay = 5 * time.Second`, bounded `stderr` capture, and a `net.Conn` wrapper over the child's `stdin`/`stdout` pipes. Pass the real `<config-dir>` to `-D` so relative paths to `rule-sets/`, certificates, and keys resolve identically to the managed service ([ADR-0046](./ADR-0046-check-the-candidate-the-way-the-service-runs.md)).
  - Reuse one `http.Transport` with HTTP keep-alive across a single check or download batch (for example, four GitHub tree requests in `ruleset.Updater`, or `packages.adb` plus `sing-box-extended.sha256` in a release check), then close idle connections and remove the `/tmp` staging directory when the batch finishes.
- **No silent fallback:** any failure in `outbound` mode (missing config, unknown outbound tag, `cache.db` copy error, non-zero `sing-box tools connect` exit, dial timeout, or Transport Layer Security (TLS) or HTTP failure) fails the request with a typed route error naming the outbound failure. The transport MUST NOT retry over `direct`.
- **Dependencies and non-goals:** no new external module in [`apps/metaboxd/go.mod`](../../apps/metaboxd/go.mod); no User Datagram Protocol (UDP) tunneling (all daemon internet requests use HTTPS over TCP); no fork patches.

### Scope and boundaries

`apps/metaboxd/internal/` (shared outbound HTTP transport package, `internal/ruleset`, `internal/diag`, `internal/clashapi`, `internal/config`, `internal/contract`, `internal/httpapi`, and the new release check/download package).

## Consequences

### Positive

- Release checks, package downloads, and daily rule set catalog refreshes obey one operator-controlled route setting (`AC-81`) without duplicating transport logic.
- `direct` mode works reliably while LAN and router output interception is active, giving the operator an escape hatch when a configured proxy outbound breaks.
- `outbound` mode supports all `sing-box-extended` outbound protocols, `selector`/`urltest`/`fallback` group choices, and `remote`, `local`, and `inline` subscription `providers` without altering the running `metabox-singbox` config or contending for its `cache.db` lock.
- `apps/metaboxd/go.mod` gains no third-party dependencies and the daemon binary size does not grow by the fork's dependency tree.

### Negative

- Each `outbound` batch copies `cache.db` (up to 64 MiB) into `/tmp` RAM for the lifetime of the batch and spawns at least one short-lived `sing-box tools connect` helper process (~70 MB binary mapped from `/usr/bin/sing-box`, sharing read-only text pages with the running core in the kernel page cache).
- In `direct` mode, TCP sockets bypass `metabox_output_redir`, while hostname resolution still goes through the system Domain Name System (DNS) resolver (`dnsmasq`). If interception is active and `metabox-singbox` has crashed (`fail-closed` dataplane, [ADR-0047](./ADR-0047-set-up-lan-interception-in-the-singbox-init-script.md)), `dnsmasq` forwards to an unanswered `dns_port` until the core starts or interception is stopped; offline recovery in that state uses manual `.apk` browser upload (`AC-82`, [ADR-0107](./ADR-0107-self-update-metaboxd-with-a-detached-procd-service-and-apk-rollback.md)).
- `net.Conn` over child `stdin`/`stdout` pipes does not expose TCP half-close or kernel socket options to `net/http`, so connection teardown relies on pipe closure, context cancellation, and `WaitDelay`.

### Neutral or deferred

- `internal/diag` keeps its read-only diagnostic probes (`GET /proxies/{name}/delay` and bound-inbound wire probes in [`apps/metaboxd/internal/diag/probe_wire.go`](../../apps/metaboxd/internal/diag/probe_wire.go)), sharing only the extracted `SO_MARK` socket helper.
- Adapting the `outbound` dialer to non-`sing-box` cores belongs to roadmap item 1 (`Second core` in [`docs/PRD.md`](../PRD.md)).

## Risks and mitigations

| Risk                                                                                                                | Likelihood and impact                                                     | Mitigation                                                                                                                                                                                                                     |
| ------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| `sing-box tools connect` hangs on shutdown or leaves pipes open                                                     | Low; leaked goroutine and `/tmp` directory if unbounded                   | Enforce per-request `context.Context` deadlines, `cmd.WaitDelay = 5 * time.Second`, explicit `stdin`/`stdout` closure in `Conn.Close()`, and `defer os.RemoveAll(stageDir)` when the batch closes                              |
| Concurrent `outbound` batches (manual release check during daily `ruleset.Updater` refresh) multiply `/tmp` RAM use | Low; two `cache.db` copies in `/tmp` simultaneously                       | Give each batch its own `0700` `os.MkdirTemp` directory, bound concurrent `cache.db` copies to one at a time under the 64 MiB ceiling, and check `MemAvailable` and `/tmp` free space before package downloads                 |
| `tools connect` upstream sockets loop back into `metabox_output_redir` when router interception is active           | Medium if `route.default_mark` were stripped; connection loop and timeout | Preserve `route` (including `route.default_mark`) in `<staged-config>`, and when `dataplane.Model` is enabled without `route.default_mark` in the config, set `route.default_mark` to `model.SelfMark` in the staged copy only |
| Future fork bump changes `tools connect` flags or `PreStart()` cache initialization                                 | Low on minor bumps; `outbound` mode fails closed                          | Pin test in `tools/schemagen` / daemon fake-binary and integration tests exercising `tools connect -c ... -D ... -o ...` while an exclusive lock is held on the live `cache.db`                                                |

## Compatibility, migration and rollback

Existing installations upgrade without manual steps. When `<state-dir>/updates.json` does not exist yet, the route defaults to `direct`, preserving current direct internet access for `ruleset.Updater` while fixing router-output interception interference by applying `SO_MARK = self_mark` on Linux. Applied `sing-box` configs in `/etc/sing-box` are never modified.

Rollback of this decision reverts `ruleset.GitHub` to a plain `http.Client` and removes the shared transport package; `<state-dir>/updates.json` is ignored by older daemon builds.

## Validation

- `cd apps/metaboxd && go test -race ./...`:
  - unit tests for `direct` mode verifying `SO_MARK = model.SelfMark` attachment on Linux, plain dialing when interception is disabled, and refusal without unmarked fallback when `SO_MARK` fails under active interception;
  - unit tests for `outbound` mode verifying unknown-tag rejection, byte-edited `<staged-config>` generation (original `/etc/sing-box` bytes untouched, `inbounds`/`services` stripped, `experimental.cache_file.path` rewritten to `/tmp`), lock-free `cache.db` copying while an exclusive `flock` is held on the live file, `net.Conn` streaming and HTTP keep-alive reuse over a child process, process cleanup on `Close()`/context cancellation, staging directory removal, and absence of fallback to `direct` on failure;
  - `internal/ruleset` tests confirming `Updater` and `GitHub` route tree requests through the shared transport and pick up live route changes from `PUT /api/updates/settings`.
- `make lint`, `make schema-daemon`, and `make trace-check` pass, and [`apps/metaboxd/go.mod`](../../apps/metaboxd/go.mod) still requires only the MCP Go SDK and `go.etcd.io/bbolt`.
- Governed files: [`apps/metaboxd/internal/egress/mark_linux.go`](../../apps/metaboxd/internal/egress/mark_linux.go), [`apps/metaboxd/internal/egress/mark_other.go`](../../apps/metaboxd/internal/egress/mark_other.go), [`apps/metaboxd/internal/ruleset/github.go`](../../apps/metaboxd/internal/ruleset/github.go), `apps/metaboxd/internal/ruleset/updater.go`, [`apps/metaboxd/internal/cachefile/`](../../apps/metaboxd/internal/cachefile/), [`apps/metaboxd/internal/clashapi/`](../../apps/metaboxd/internal/clashapi/), [`apps/metaboxd/docs/guides/Architecture&Style.md`](../../apps/metaboxd/docs/guides/Architecture&Style.md), and the shared outbound transport and updates packages under `apps/metaboxd/internal/`.

## Links

- Issue [#367](https://github.com/mderkach/metabox/issues/367);
- [`openspec/specs/setup/spec.md`](../../openspec/specs/setup/spec.md) (`AC-81`, `AC-82`), and archived [`2026-12-26-release-check-and-install` proposal](../../openspec/changes/archive/2026-12-26-release-check-and-install/proposal.md) and [`design.md`](../../openspec/changes/archive/2026-12-26-release-check-and-install/design.md);
- [`docs/PRD.md`](../PRD.md) and [`openspec/specs/non-functional/spec.md`](../../openspec/specs/non-functional/spec.md) (`NFR-4`);
- [ADR-0002](./ADR-0002-apply-protocol-and-config-ownership.md): config byte ownership and state directory rules;
- [ADR-0034](./ADR-0034-keep-the-rule-set-catalog-in-the-daemon-and-refresh-it-daily.md): daily rule set catalog refresh in `internal/ruleset`;
- [ADR-0046](./ADR-0046-check-the-candidate-the-way-the-service-runs.md): `-D` working directory resolution for relative config paths;
- [ADR-0047](./ADR-0047-set-up-lan-interception-in-the-singbox-init-script.md): `metabox_output_redir` and `self_mark` in the dataplane;
- [ADR-0088](./ADR-0088-repair-the-sing-box-cache-file-in-the-daemon-with-bbolt.md) and [ADR-0091](./ADR-0091-read-rule-set-check-times-from-a-checked-copy-of-the-cache-file.md): lock-free meta-page-checked `cache.db` copy in `/tmp`;
- [ADR-0107](./ADR-0107-self-update-metaboxd-with-a-detached-procd-service-and-apk-rollback.md): `metaboxd` self-update and rollback using this transport for package and rollback staging.
