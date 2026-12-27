# ADR-0110. Gate cache snapshots by committed size, a 32 MiB default limit and RAM headroom

- Status: Accepted
- Date: 2026-12-27
- Deciders: repository owner
- Supersedes (as to the static 64 MiB full-file cache snapshot limit): [ADR-0091](./ADR-0091-read-rule-set-check-times-from-a-checked-copy-of-the-cache-file.md), [ADR-0106](./ADR-0106-route-daemon-internet-requests-with-self-mark-or-sing-box-tools-connect.md)

## Context and problem statement

Issue [#400](https://github.com/mderkach/metabox/issues/400) asks for a low-end OpenWrt router pass over the temporary core cache copy introduced by [ADR-0091](./ADR-0091-read-rule-set-check-times-from-a-checked-copy-of-the-cache-file.md) (`AC-108` and `AC-110`, acceptance criteria 108 and 110 in [`openspec/specs/rule-sets/spec.md`](../../openspec/specs/rule-sets/spec.md)) and reused by [ADR-0106](./ADR-0106-route-daemon-internet-requests-with-self-mark-or-sing-box-tools-connect.md) (`AC-81` in [`openspec/specs/setup/spec.md`](../../openspec/specs/setup/spec.md)).

Confirmed facts in the repository and in the pinned `sing-box-extended` `v1.14.10-extended-2.7.6` / `bbolt` sources:

- **Temporary copies land in Random-Access Memory (RAM).** OpenWrt mounts `/tmp` on `tmpfs`, typically sized to 50% of total RAM (64 MiB on a 128 MiB router, 128 MiB on a 256 MiB router) with no swap. Every byte written to a `/tmp` snapshot allocates `tmpfs` pages directly from system RAM outside `metaboxd`'s own resident set size (`NFR-4`, non-functional requirement 4 in [`openspec/specs/non-functional/spec.md`](../../openspec/specs/non-functional/spec.md)).
- **`bbolt` preallocates up to twice the committed database size.** When `bbolt` grows `cache.db`, it extends the file ahead of its committed page high-water mark (`meta.pgid * meta.pageSize`) with zero-filled slack so later commits avoid `ftruncate`. In local benchmarks, 16 MiB of stored binary rule sets produced a 32.16 MiB `cache.db` on disk while committed pages occupied 16.14 MiB. Copying `0 .. info.Size()` into `/tmp` wrote 16.02 MiB of unused trailing zeros into `tmpfs` RAM and counted that preallocated slack against the size limit. Both `go.etcd.io/bbolt` (`ReadOnly: true`) and `sagernet/bbolt` (read-write in `sing-box tools connect`) require only `0 .. newest.pgid * newest.pageSize`.
- **Two uncoordinated snapshot slots existed.** `main.go` passed `cachefile.NewSnapshotter()` to `internal/egress` (`outbound` request staging) while `ruleset.CachedReader` (`GET /api/rule-sets/cached` and diagnostic bundle export) called `cachefile.ReadRuleSets` directly outside that `Snapshotter`, allowing two simultaneous `/tmp` copies.
- **Static 64 MiB ceiling with no configuration or RAM check.** [ADR-0091](./ADR-0091-read-rule-set-check-times-from-a-checked-copy-of-the-cache-file.md) stated that _"a cache file above 64 MiB is not copied; the limit is a value the owner can lower"_, but `maxSnapshotSize = 64 << 20` remained an unconfigurable constant and checked neither `/proc/meminfo` (`MemAvailable`) nor `/tmp` free capacity (`statfs`). When a user enables FakeIP (`store_fakeip`) or Domain Name System (`store_dns` / `store_rdrc`) caching, `cache.db` can grow to tens of megabytes; copying 32–64 MiB into `/tmp` on a 128–256 MiB router risks filling `/tmp` or triggering the Linux out-of-memory (OOM) killer on `sing-box`.

In scope: how `internal/cachefile` bounds, serializes, and gates `/tmp` cache snapshots, and how the operator configures the byte ceiling in CLI flags and OpenWrt Unified Configuration Interface (UCI). Out of scope: changing `bbolt` lock semantics in `sing-box-extended`, or reading rule-set entries inside `SavedBinary.Content` (rejected in [ADR-0091](./ADR-0091-read-rule-set-check-times-from-a-checked-copy-of-the-cache-file.md)).

## Decision drivers

- Protect 128–256 MiB OpenWrt routers from `/tmp` exhaustion and OOM kills during rule-set metadata reads, diagnostic bundle exports, and `outbound` transport staging.
- Never copy uncommitted trailing `bbolt` preallocation slack into `tmpfs`.
- Enforce one temporary `cache.db` copy at a time across the entire `metaboxd` process, releasing the slot only after any temporary rule-set snapshot file is unlinked.
- Degrade gracefully within existing contracts (`cache_unavailable` for `AC-108`/`AC-110`; explicit `connect_failed` without silent fallback for `AC-81`) and recover automatically once memory pressure subsides.
- Let operators lower (including `0` to disable) or raise the byte ceiling through standard `metaboxd` CLI flags and UCI (`metabox.main`), without adding Go dependencies.

## Considered options

1. **Copy only committed `bbolt` pages (`newest.pgid * pageSize`) through one shared `Snapshotter`, lower the default ceiling to 32 MiB (`-cache-copy-limit` / UCI `cache_copy_limit`), and preflight `/tmp` (`+16 MiB`) and `MemAvailable` (`+32 MiB`) headroom before writing.**
   - _Advantages_: cuts `tmpfs` RAM use and copy time by up to 50% on `bbolt`-preallocated files; prevents concurrent copies across `CachedReader` and `egress`; adapts dynamically to real RAM and `/tmp` pressure on small routers while keeping the largest catalog rule set (`geosite-ru-blocked-all.srs`, 11.9 MB) within the 32 MiB default; zero new dependencies and zero custom B+tree parsing.
   - _Drawbacks_: still writes committed `cache.db` pages (up to the active ceiling) to `/tmp` for the duration of one read; routers whose `cache.db` grows past 32 MiB via large FakeIP/DNS caches report `cache_unavailable` unless the owner raises `cache_copy_limit` or disables bloated caches.
   - **Chosen.**

2. **Walk `bbolt` B+tree pages directly on the live `cache.db` via `ReadAt` without copying to `/tmp` or opening `go.etcd.io/bbolt`.**
   - _Advantages_: eliminates `/tmp` file creation for `GET /api/rule-sets/cached`.
   - _Drawbacks_: requires maintaining a custom parser for `bbolt` internal branch pages, leaf pages, overflow spans, and inline sub-buckets across `sagernet/bbolt` updates; a multi-step tree walk over a live file can observe reused pages if two core transactions commit mid-walk unless retried across every page read; still cannot eliminate the `/tmp` file copy required by the external `sing-box tools connect` process in [ADR-0106](./ADR-0106-route-daemon-internet-requests-with-self-mark-or-sing-box-tools-connect.md).
   - **Rejected.**

3. **Keep the unconfigurable 64 MiB full-file copy with no RAM or `/tmp` headroom check.**
   - _Advantages_: no new flag or preflight check.
   - _Drawbacks_: copies tens of megabytes of zero-filled `bbolt` preallocation slack into RAM, allows two concurrent copies (`CachedReader` + `egress`), leaves [ADR-0091](./ADR-0091-read-rule-set-check-times-from-a-checked-copy-of-the-cache-file.md)'s configurable limit unimplemented, and can exhaust `/tmp` or RAM on 128–256 MiB devices.
   - **Rejected.**

## Decision outcome

- **Committed-extent bounded copy:** before copying `cache.db`, `internal/cachefile` reads and validates both `bbolt` meta pages (`0` and `1`), identifies the newest valid meta page by transaction ID (`txid`), rejects files without a valid meta page or shorter than `need = newest.pgid * newest.pageSize` (`ErrUnreadable`), verifies `need <= MaxBytes`, and copies only `0 .. need` bytes. After copying, it re-verifies file identity, live file size, and both meta pages, retrying up to three times on concurrent core commits.
- **Lowered default ceiling and operator knob:** the default ceiling `cachefile.DefaultMaxSnapshotSize` is lowered from `64 MiB` to **`32 MiB`** (`33554432` bytes). `metaboxd` exposes `-cache-copy-limit <bytes>` (default `33554432`; `0` or negative disables cache snapshots with `ErrSnapshotDisabled`), wired from UCI `metabox.main.cache_copy_limit` in [`apps/metaboxd/package/etc/init.d/metaboxd`](../../apps/metaboxd/package/etc/init.d/metaboxd) and documented in [`apps/metaboxd/package/etc/config/metabox`](../../apps/metaboxd/package/etc/config/metabox). Non-numeric UCI values fall back to `33554432` in the init script so a typo never blocks daemon startup.
- **Dynamic RAM and `/tmp` headroom preflight:** before writing `need` bytes into the destination directory, `Snapshotter` checks filesystem free space via `device.FilesystemAvailable` (`avail >= need + 16 MiB`, `DefaultTmpHeadroom`) and, on Linux (or when `/proc/meminfo` is present), system available memory via `device.MemAvailable` (`avail >= need + 32 MiB`, `DefaultMemoryHeadroom`). Insufficient capacity fails before writing data with `ErrInsufficientHeadroom`.
- **Single process-wide snapshot slot:** `main.go` constructs one `cachefile.Snapshotter` and wires it to both `egress.New` and `ruleset.NewCachedReader(...).WithSnapshotter(...)`. `Snapshotter.ReadRuleSets` holds the single slot until `bbolt` closes the snapshot and `os.RemoveAll` deletes the `/tmp` directory, so consecutive reads never overlap in `tmpfs`.
- **Graceful degradation without sticky failure:** when `Snapshotter` refuses a copy (`ErrSnapshotDisabled`, `ErrInsufficientHeadroom`, or `ErrUnreadable`), `ruleset.CachedReader` returns `state: "cache_unavailable"` for remote rule sets without caching the failed read, recovering automatically when memory frees up or `cache.db` shrinks. `egress` `outbound` mode returns an explicit `RouteError` (`ReasonConnectFailed`) without falling back to `direct`.

### Scope and boundaries

`apps/metaboxd/internal/cachefile/`, `apps/metaboxd/internal/device/`, `apps/metaboxd/internal/ruleset/`, `apps/metaboxd/internal/update/`, `apps/metaboxd/internal/locale/`, `apps/metaboxd/main.go`, `apps/metaboxd/package/etc/init.d/metaboxd`, `apps/metaboxd/package/etc/config/metabox`, and `apps/metaboxd/docs/guides/DeviceIO.md`.

## Consequences

### Positive

- Peak `tmpfs` RAM consumption per cache read drops by up to half on `bbolt`-preallocated databases (32.16 MiB to 16.14 MiB and 3.3x faster in `BenchmarkReadRuleSets16MiB`) and is strictly serialized to one snapshot across all daemon subsystems.
- Routers with 128–256 MiB RAM refuse oversized `/tmp` copies cleanly (`cache_unavailable`) instead of exhausting `/tmp` or triggering OOM kills, and ultra-constrained devices can set `cache_copy_limit '0'` for zero `tmpfs` copies.

### Negative

- Configurations whose committed `cache.db` pages sit between 32 MiB and 64 MiB (for example, heavy FakeIP or DNS caches) report `cache_unavailable` by default unless the operator raises `metabox.main.cache_copy_limit` in UCI.
- Under transient high memory pressure (`MemAvailable < need + 32 MiB`), `outbound` mode release or catalog checks fail until memory frees up or the operator switches the shared route to `direct`.

### Neutral or deferred

- Extracting `device.FilesystemAvailable` into `internal/device` shares the platform `statfs` check with `internal/update`.

## Risks and mitigations

| Risk                                                                                      | Likelihood and impact                            | Mitigation                                                                                                                                              |
| ----------------------------------------------------------------------------------------- | ------------------------------------------------ | ------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Trimmed `0 .. newest.pgid*pageSize` copy rejected by `bbolt` read-only or read-write open | Low; snapshot read or `tools connect` would fail | Verified against `go.etcd.io/bbolt` and `sagernet/bbolt` sources and tested by opening trimmed snapshots in both read-only and read-write `bbolt` modes |
| Transient RAM dip permanently hides remote rule-set check times                           | Low if memoized; medium UX annoyance             | `CachedReader` memoizes `r.last` only after a successful `readRecords` call; tested for automatic recovery once `MemAvailable` rises                    |
| Typo in UCI `metabox.main.cache_copy_limit` prevents `metaboxd` from starting             | Low; high impact (panel unreachable)             | Init script validates decimal digits with `case` and falls back to `33554432`, matching the existing `lang` safeguard                                   |

## Compatibility, migration and rollback

No HTTP, Server-Sent Events (SSE), Model Context Protocol (MCP), or saved-config schema changes. Existing installations without `option cache_copy_limit` in `/etc/config/metabox` automatically receive the `33554432` (32 MiB) default from `/etc/init.d/metaboxd` and `-cache-copy-limit`. Rolling back removes `-cache-copy-limit` from the binary and init script; `/etc/config/metabox` ignores unknown UCI options on older packages.

## Validation

- `cd apps/metaboxd && go test -race ./...`:
  - `internal/cachefile`: `TestSnapshotterCopiesOnlyCommittedPagesAndEnforcesLimitsAndHeadroom` verifies trimmed committed-page copying on a 4 MiB preallocated `cache.db`, read-write `bbolt.Open` compatibility, committed-size limit rejection, `MaxBytes: 0` disablement, `MemAvailable` and `/tmp` headroom refusals, and zero leftover `/tmp` directories;
  - `internal/ruleset`: `TestCachedRuleSetsDegradesOnLowHeadroomAndRecoversWhenMemoryFrees` verifies graceful `cache_unavailable` degradation under low RAM and automatic recovery;
  - `internal/locale` and `main_test.go`: `TestCatalogueMatchesSources` and `TestHelpFollowsUCILang` verify the `-cache-copy-limit` CLI help in English and Russian.
- `make lint` and `make trace-check` pass.
- Governed files: [`apps/metaboxd/internal/cachefile/rulesets.go`](../../apps/metaboxd/internal/cachefile/rulesets.go), [`apps/metaboxd/internal/device/statfs_linux.go`](../../apps/metaboxd/internal/device/statfs_linux.go), [`apps/metaboxd/internal/device/statfs_bsd.go`](../../apps/metaboxd/internal/device/statfs_bsd.go), [`apps/metaboxd/internal/ruleset/cached.go`](../../apps/metaboxd/internal/ruleset/cached.go), [`apps/metaboxd/internal/update/preflight.go`](../../apps/metaboxd/internal/update/preflight.go), [`apps/metaboxd/main.go`](../../apps/metaboxd/main.go), [`apps/metaboxd/package/etc/init.d/metaboxd`](../../apps/metaboxd/package/etc/init.d/metaboxd), [`apps/metaboxd/package/etc/config/metabox`](../../apps/metaboxd/package/etc/config/metabox), [`apps/metaboxd/docs/guides/DeviceIO.md`](../../apps/metaboxd/docs/guides/DeviceIO.md).

## Links

- Issue [#400](https://github.com/mderkach/metabox/issues/400);
- `AC-108` and `AC-110` in [`openspec/specs/rule-sets/spec.md`](../../openspec/specs/rule-sets/spec.md), `AC-81` and `AC-82` in [`openspec/specs/setup/spec.md`](../../openspec/specs/setup/spec.md), `NFR-4` in [`openspec/specs/non-functional/spec.md`](../../openspec/specs/non-functional/spec.md);
- [ADR-0088](./ADR-0088-repair-the-sing-box-cache-file-in-the-daemon-with-bbolt.md), [ADR-0091](./ADR-0091-read-rule-set-check-times-from-a-checked-copy-of-the-cache-file.md), [ADR-0106](./ADR-0106-route-daemon-internet-requests-with-self-mark-or-sing-box-tools-connect.md).
