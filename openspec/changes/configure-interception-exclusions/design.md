# Design

## Context

See [`proposal.md`](./proposal.md) for motivation ([#539](https://github.com/mderkach/metabox/issues/539)) and [`specs/dataplane/spec.md`](./specs/dataplane/spec.md) for acceptance criteria `AC-149` and `AC-150` (applying separation of review and apply `UX-2`, visible diff before apply `UX-6`, and distinction between observation and prediction `UX-8`).

This design builds on:

- [ADR-0047](../../../docs/adr/ADR-0047-set-up-lan-interception-in-the-singbox-init-script.md): `apps/metaboxd/package/etc/init.d/metabox-singbox` owns the `fw4` include, policy routing, and the `dnsmasq` conf-dir fragment from OpenWrt Unified Configuration Interface (`UCI`) `metabox.dataplane`, surviving reboots when `metaboxd` is stopped (init-script ownership requirement `AC-51`) and failing closed (fail-closed interception requirement `AC-52`).
- [ADR-0011](../../../docs/adr/ADR-0011-ship-the-daemon-as-an-apk-package.md): a single `metaboxd` Alpine Package Keeper (`apk`) package depends only on `sing-box-extended`.
- [ADR-0034](../../../docs/adr/ADR-0034-keep-the-rule-set-catalog-in-the-daemon-and-refresh-it-daily.md): the daemon embeds a rule-set catalog snapshot and refreshes it daily (rule-set catalog requirement `AC-7`).
- [ADR-0046](../../../docs/adr/ADR-0046-check-the-candidate-the-way-the-service-runs.md) and [ADR-0061](../../../docs/adr/ADR-0061-skip-the-dns-check-when-dns-already-failed-before-the-restart.md): bounded `sing-box` binary execution and post-restart Domain Name System (`DNS`) health probing (`AC-54`).
- [ADR-0075](../../../docs/adr/ADR-0075-run-end-to-end-scenarios-with-playwright-test-on-the-mock-stand-and-the-live-daemon.md), [ADR-0076](../../../docs/adr/ADR-0076-link-requirements-to-their-checks-not-code-to-documents.md), [ADR-0078](../../../docs/adr/ADR-0078-gate-panel-design-with-the-impeccable-detector-a-brief-and-an-independent-critique.md), [ADR-0103](../../../docs/adr/ADR-0103-discover-interception-networks-from-openwrt.md), and [ADR-0104](../../../docs/adr/ADR-0104-build-the-docs-site-with-vitepress-and-verify-spec-translations.md).

Codebase and target-platform constraints:

- `metabox-singbox` renders `set metabox_wan_direct_addr_v4` (`type ipv4_addr; flags interval; auto-merge`) from `wan_direct_cidr` and returns before Transmission Control Protocol (`TCP`) redirect or User Datagram Protocol (`UDP`) transparent proxy (`tproxy`) in `metabox_redirect`, `metabox_mangle_prerouting`, and `metabox_mangle_output` across both `listed` and `all` access control list (`ACL`) modes (`AC-49`).
- Both `.devcontainer/target/Dockerfile` (`openwrt/rootfs:aarch64_generic-25.12.4`) and `.devcontainer/target/device-base/Dockerfile` (`openwrt-25.12.4-mediatek-filogic-bananapi_bpi-r4-squashfs-sysupgrade.itb`) ship OpenWrt's default `DEFAULT_PACKAGES.router` `dnsmasq` variant, compiled with `-DNO_NFTSET` (`no-nftset`). Writing `nftset=/domain/4#inet#fw4#<set>` into `/tmp/dnsmasq.<section>.d/metabox.conf` causes base `dnsmasq` to exit on startup. Even `dnsmasq-full` lacks `domain_regex` support, does not apply DNS record Time to Live (`TTL`) values per `nftables` element, and would require expanding tens of thousands of domain (`GeoSite`) rules into `dnsmasq` config and restarting `dnsmasq` on every list refresh.
- `sing-box-extended@v1.14.3-extended-2.7.3` has no `nftset` DNS rule action (`option/rule_action.go`), includes `sing-box rule-set decompile <binary-path> -o <json-path>` (`cmd/sing-box/cmd_rule_set_decompile.go`), and evaluates `domain`, `domain_suffix`, `domain_keyword`, `domain_regex`, and `ip_cidr` inside a non-inverted `DefaultHeadlessRule` as one OR-group (`ruleMatchDestinationAddress` in `route/rule/rule_abstract.go`) that is ANDed with any source, port, query, network, or process conditions.
- `apps/metaboxd/go.mod` limits external dependencies to the Model Context Protocol (`MCP`) software development kit (`internal/mcp`) and `bbolt` (`internal/cachefile`); everything else uses the Go standard library (`apps/metaboxd/AGENTS.md`).

## Goals / Non-Goals

**Goals:**

- Manage static IPv4 (`wan_direct_cidr`, geographical IP `GeoIP` catalog, imported IP rule sets) and dynamic DNS-learned (`domain_suffix`, `domain_regex`, `GeoSite` catalog, imported domain rule sets) destination exclusions through the `If-Match` versioned dataplane preview, confirmation window, and automatic rollback transaction (`apply.Plane`, `AC-53`).
- Keep boot-time dataplane startup independent of a running `metaboxd` Hypertext Transfer Protocol (`HTTP`) server and independent of wide area network (`WAN`) availability (`AC-51`), fail closed when `sing-box` is down (`AC-52`), and leave `fw4` and `dnsmasq` untouched on ordinary `config.json` Apply cycles (`AC-50`).
- Populate dynamic `nftables` exclusions synchronously before returning matching DNS answers to `dnsmasq`, refresh and expire elements accurately by clamped DNS TTL, and immediately evict removed or rolled-back learned addresses without dropping addresses still matched by remaining active rules.

**Non-Goals:**

- Replacing OpenWrt's base `dnsmasq` package with `dnsmasq-full` or adding new third-party modules to `apps/metaboxd/go.mod`.
- Evaluating port-, source-, protocol-, or process-scoped headless rules in firewall destination bypass sets (these are skipped and reported in preview rather than over-excluded).

## Design brief

- **User question and task**: Answer _"Which destinations bypass Metabox interception for every intercepted device on this router?"_ and let the owner add or remove IPv4 addresses/subnets, `GeoIP` or imported IP lists, domain suffixes, regular expressions, and `GeoSite` or imported domain lists under the versioned review, confirmation window, and rollback flow.
- **Placement and layout**:
  - Render a **Destination exclusions** card (`apps/web/src/features/Dataplane/DataplaneExclusions/`) in the interception column of `Settings → System` (`apps/web/src/pages/Settings/ui/SettingsSystem.tsx`) directly beneath **Traffic interception** (`DataplaneSettings`).
  - **Read state**: four definition rows (`IPv4 addresses and subnets`, `IP lists`, `Domains and regular expressions`, `Domain lists`) displaying `None` or monospace condition chips (collapsing overflow behind a `+N` disclosure) plus last-checked metadata for catalog/remote lists, an `Edit exclusions` outline button, and a `Refresh lists` outline button when remote or catalog lists are configured.
  - **Edit state**: replaces the read rows in place with four grouped sections:
    1. _IPv4 addresses and subnets_: multi-entry input accepting IPv4 addresses and Classless Inter-Domain Routing (`CIDR`) prefixes (split on `Enter`, comma, or whitespace; normalized to canonical host or masked CIDR).
    2. _IP lists_: catalog `GeoIP` picker (`provider`, `mirror`, searchable `category` from the offline-capable daemon catalog) and an _Import IP list_ control accepting a remote `http://` or `https://` `.srs`/`.json` URL or a local `.srs`/`.json` file upload.
    3. _Domains and regular expressions_: entry input paired with an explicit mode toggle (`Domain suffix` vs `Regular expression`) so suffixes (`t.me`, matching `t.me` and `*.t.me`) and Go regular expression engine (`RE2`) patterns (`^([a-z0-9-]+\.)?telegram\.(org|me)$`) are validated by their own rules and tagged with distinct `suffix` and `regex` chip labels.
    4. _Domain lists_: catalog `GeoSite` picker (`provider`, `mirror`, searchable `category`) and an _Import domain list_ control (remote `.srs`/`.json` URL or local `.srs`/`.json` file upload).
- **Copy and limitation disclosures**:
  - All English and Russian strings follow [`Glossary.md`](../../../apps/web/docs/guides/Glossary.md) (`core` / «ядро», `interception` / «перехват», `service` / «сервис» for catalog entries, `device` / «устройство»; no forbidden terms).
  - Display a persistent, collapsible/reopenable help disclosure on the domain exclusion sections stating two operational limits in plain language:
    1. _Shared IPv4 addresses_: when an excluded domain resolves to an IPv4 address shared with other sites (such as behind a content delivery network, `CDN`), connections to that IPv4 address bypass interception for all sites sharing it until the entry expires or is removed.
    2. _Off-router and cached DNS_: only DNS queries handled by the router populate the dynamic bypass set; queries sent directly over encrypted DNS (such as browser DNS-over-HTTPS, `DoH`) or answered from a device's operating system (`OS`) DNS cache before expiry do not populate it.
- **Review dialog, states, and error recovery**:
  - Match `DataplaneSettings` loading (`SkeletonRows`), platform `unavailable`, read-only `observationUnavailable` (`appliedReason` present), and `busy` transaction lock states.
  - **Review dialog** (`DataplaneExclusionsReview`, modal focus trap returning focus to `Review changes` on close): displays the before/after diff by group, extracted rule counts per catalog or imported list, a warning summary of **skipped unsupported entries** grouped by reason and count (for example skipped IPv6 CIDRs in a `GeoIP` set, or skipped inverted/port-constrained rules), and any `AC-53` session `InterceptionImpact` status.
  - **Error recovery**: invalid IPv4/CIDR syntax, unmasked CIDR host bits, invalid regular expressions, unreadable uploads, failed remote list fetches during preview, or `412 Precondition Failed` (`stale` entity tag, `ETag`) keep all entered chips, catalog selections, and uploaded imports intact and point to the specific field or list. Confirming `Apply temporarily` starts the `AC-53` confirmation window in the global Apply bar.
  - **Responsive and accessible behavior**: single-column flow at narrow widths (`375 px` and `320 CSS px` at `200%` text zoom) with `min-w-0`, `wrap-anywhere`, `44 px` coarse touch targets, `aria-invalid` / `aria-describedby` field bindings, `role="alert"` / `role="status"` announcements, and semantic tokens in dark and light themes.

## Decisions

### 1. Keep declarations in UCI `metabox.dataplane` and pre-compile rule-set artifacts under `/etc/metabox/exclusions/`

Extend `metabox.dataplane` (`apps/metaboxd/internal/dataplane/`) with:

- `wan_direct_cidr` (existing `list`): manual IPv4 addresses and canonical CIDRs.
- `exclude_ip_set` (`list`): structured descriptors for IP rule sets:
  - `catalog:<provider>:<mirror>:<category>` (validated against `[A-Za-z0-9._!-]+` tokens and known catalog providers/mirrors),
  - `url:<srs|json>:<http(s)://...>` (validated HTTP/HTTPS URL without whitespace or control characters),
  - `file:<name>` (`[A-Za-z0-9._-]+`, stored in `/etc/metabox/exclusions/imports/<name>` through `os.Root`).
- `exclude_domain_suffix` (`list`): normalized lowercase ASCII/punycode domain suffixes without leading or trailing dots (`t.me` matches `t.me` and `*.t.me`).
- `exclude_domain_regex` (`list`): Go RE2 regular expressions validated with `regexp.Compile` and free of `\r`, `\n`, and `\x00`.
- `exclude_domain_set` (`list`): structured descriptors (`catalog:...`, `url:...`, `file:...`) for domain rule sets.
- `dns_exclude_port` (`option`, default `5334`): loopback listener port for the dataplane DNS exclusion forwarder, checked for uniqueness in `distinctPorts` alongside `redirect_port` (`5331`), `tproxy_port` (`5332`), and `dns_port` (`5333`).

During `apply.Plane.Start`, `metaboxd` compiles all active sources into `/etc/metabox/exclusions/active/` using `writeAtomic` (`0600`) and directory `fsync` (`apps/metaboxd/package/lib/upgrade/keep.d/metaboxd` preserves `/etc/metabox/` across `sysupgrade`):

- `wan_direct_sets.nft`: newline-wrapped, comma-separated canonical IPv4 prefixes extracted from `exclude_ip_set`. `metabox-singbox` verifies that the file matches `^[0-9./,[:space:]]*$` and embeds it alongside `wan_direct_cidr` in `set metabox_wan_direct_addr_v4` during `dp_render` and `dp_sets_sync`.
- `dns_exclusions.json`: normalized exact domains, suffixes, keywords, and regular expressions compiled from `exclude_domain_suffix`, `exclude_domain_regex`, and `exclude_domain_set`, plus its Secure Hash Algorithm 256-bit (`SHA-256`) digest.

_Alternatives considered:_

- _Expand `GeoIP` CIDRs directly into UCI `list wan_direct_cidr`_: A single `GeoIP` list can hold `10,000+` prefixes, which makes BusyBox `ash` `config_list_foreach` string concatenation quadratic, bloats `/etc/config/metabox`, and loses the boundary between manual CIDRs and list-derived CIDRs on removal or refresh. Rejected.
- _Compile rule sets dynamically inside `metabox-singbox` on boot_: Requires network access or `metaboxd` at `START=97`, breaking `AC-51` when the router boots offline or with `metaboxd` stopped. Rejected.

### 2. Insert a procd-managed loopback DNS forwarder (`metaboxd dns-exclude`) and a dedicated timeout nft set (`metabox_wan_direct_dyn_v4`)

In `fw4_post.nft`, declare a second destination-bypass set next to `metabox_wan_direct_addr_v4`:

```nft
set metabox_wan_direct_dyn_v4 {
	type ipv4_addr
	flags timeout
}
```

Add `ip daddr @metabox_wan_direct_dyn_v4 return` immediately after `ip daddr @metabox_wan_direct_addr_v4 return` in `metabox_redirect`, `metabox_mangle_prerouting`, and `metabox_mangle_output`.

Add a lightweight subcommand `/usr/bin/metaboxd dns-exclude` (dispatched in `apps/metaboxd/main.go` into `apps/metaboxd/internal/dataplane/` before starting the panel HTTP server, keeping all dataplane logic in one singular-noun subject package) and manage it in `metabox-singbox`:

- **Zero-overhead fast path**: When `dns_exclusions.json` has no active rules, `metabox-singbox` does not open the `dns-exclude` `procd` instance and keeps `server=127.0.0.1#<dns_port>` in `metabox.conf`.
- **Active DNS exclusion path**: When `dp_enabled=1` and DNS exclusions exist, `metabox-singbox` opens a second named `procd` instance `dns-exclude` (`procd_set_param respawn`) listening on `127.0.0.1:<dns_exclude_port>` (UDP and TCP) and forwarding raw DNS packets to `127.0.0.1:<dns_port>` (`sing-box` `dns-in`), and writes `# dns-exclusions-sha256: <digest>` plus `server=127.0.0.1#<dns_exclude_port>` to `metabox.conf`.
- **Synchronous pre-reply insertion and refresh**: When a response from `127.0.0.1:<dns_port>` answers a query whose normalized `QNAME` (lowercase, trailing dot stripped) matches any active `domain`, `domain_suffix`, `domain_keyword`, or `domain_regex`, `dns-exclude` extracts all global-unicast IPv4 `A` records from the answer section (skipping loopback, unspecified, multicast, and private prefixes covered by `metabox_local_addr_v4`), clamps each record's TTL to `[60s, 86400s]`, pipes an atomic batch to `nft -f -`:
  ```nft
  destroy element inet fw4 metabox_wan_direct_dyn_v4 { <ip> }
  add element inet fw4 metabox_wan_direct_dyn_v4 { <ip> timeout <ttl>s }
  ```
  records `(ip, qname, expires_monotonic)` in `/var/run/metabox/dns-exclude.leases` (bounded to `4096` entries with oldest-expiry eviction), and **only then** writes the DNS response back to `dnsmasq`. Using `destroy element` + `add element` in one atomic `nft -f -` transaction refreshes existing timeouts without a missing-element error (`ENOENT`) or a rule-matching micro-gap, and inserting before replying guarantees the client's first TCP `SYN` or UDP packet sees the updated set.
- **Preserving `AC-50`, `AC-51`, `AC-52`, `AC-54`, and dataplane diagnostics (`AC-68`)**:
  - `metabox-singbox restart` and `halt` target only the `sing-box` `procd` instance (`procd_kill ... sing-box`), so an ordinary `config.json` Apply restarts neither `dnsmasq`, `fw4`, nor `dns-exclude`, and preserves `metabox_wan_direct_dyn_v4` (`AC-50`).
  - When `sing-box` crashes or is halted, `127.0.0.1:<dns_port>` is closed and `dns-exclude` never falls back to WAN resolvers (`AC-52`).
  - `metabox-singbox stop` closes all `procd` instances of the service, deletes every `metabox_*` chain and set (including `metabox_wan_direct_dyn_v4`), and removes `/var/run/metabox/dns-exclude.leases` (`AC-51`).
  - `dataplane_check` verifies `metabox.conf` points to `<dns_exclude_port>` and `dns-exclude` is running and listening when DNS exclusions are active, and `apply.Plane.probeDNS` probes through `<dns_exclude_port>` whenever DNS exclusions are enabled or changed (`AC-54`, `AC-68`).

_Alternatives considered:_

- _`dnsmasq` `nftset=` directives_: Fatal on OpenWrt's default `dnsmasq` (`no-nftset`), incapable of matching `domain_regex`, ignores DNS answer TTLs, and forces `dnsmasq` restarts on GeoSite updates. Rejected.
- _Parsing `dnsmasq` `log-queries` from `logread`_: Asynchronous relative to the DNS reply (so the client's first connection races ahead into interception) and floods OpenWrt's 64 KiB `logd` ring buffer. Rejected.
- _Adding dynamic `/32` timeouts directly to `metabox_wan_direct_addr_v4`_: Mixing `flags interval; auto-merge` with `flags timeout` prevents per-host `destroy element` refresh when intervals merge. Keeping static CIDRs and dynamic `/32` hosts in separate sets avoids `nftables` interval-timeout collisions. Rejected.

### 3. Decode binary `.srs` via `sing-box rule-set decompile` and extract `ruleMatchDestinationAddress` OR-groups with preview reporting

To keep `apps/metaboxd/go.mod` free of new dependencies while staying compatible with every rule-set version `sing-box-extended` supports:

- JSON source rule sets (`format: "source"` / `{` prefix) are parsed with `encoding/json` (`version` `1..5`, `rules` tree).
- Binary `.srs` rule sets (`SRS` magic header) are decompiled to a temporary JSON file inside a private temp directory by invoking `<singbox> rule-set decompile <input.srs> -o <out.json>` via `exec.CommandContext` with `WaitDelay` and output size limits (`DeviceIO.md#calling-sing-box`), capped at `16 MiB` compressed input and `64 MiB` decompiled JSON.
- Pin `sing-box-extended`'s `rule-set decompile` output shape and `DefaultHeadlessRule` `ruleMatchDestinationAddress` OR-group behavior (`route/rule/rule_abstract.go`) in `tools/schemagen/` tests (`make test-schemagen`).

Extraction rules walk `rules[]` recursively through non-inverted `logical` `mode: "or"` rules:

- **Unsupported rule-level structures (skipped and counted in preview for both IP and domain sets)**:
  - `invert: true` → `inverted_rule`
  - `logical` with `mode: "and"` → `logical_and`
  - Any rule carrying narrowing non-destination conditions (`query_type`, `network`, `source_ip_cidr`, `source_port`, `source_port_range`, `port`, `port_range`, `process_*`, `package_*`, `wifi_*`, `network_*`, `*_interface_address`) → `narrowed_condition` (skipping prevents silently widening a port- or source-restricted rule into a whole-host bypass)
  - Binary `AdGuardDomain` rules rejected by `sing-box rule-set decompile` → reported as `adguard_unsupported`
- **Within an eligible non-inverted destination-only rule**:
  - For `exclude_ip_set`: extract IPv4 addresses/prefixes from `ip_cidr` (normalizing host bits with `.Masked()`); count skipped IPv6 `ip_cidr` items as `ipv6_cidr` and any `domain*` items as `non_ip_condition`.
  - For `exclude_domain_set`: extract `domain`, `domain_suffix`, `domain_keyword`, and valid `domain_regex` items; count invalid regex patterns as `invalid_regex` and any `ip_cidr` items as `non_domain_condition`.

`apply.Plane.Preview` and `apply.Plane.Start` return per-source extraction summaries (`extracted_count`, `skipped` breakdown by reason and count). Malformed file syntax, unreachable remote URLs, or a source with zero supported entries when explicitly added as a new list are surfaced in preview before writing.

_Alternatives considered:_

- _Re-implementing `sing/common/domain` succinct-trie `.srs` decompression in `apps/metaboxd`_: Duplicates ~600 lines of bit-level succinct-set decoding that can drift on future `.srs` versions when `/usr/bin/sing-box rule-set decompile` is shipped on the device. Rejected.

### 4. Reconcile dynamic leases and `dnsmasq` cache immediately on removal, rollback, and remote refresh

- **Snapshot and rollback**: Extend `planeRecord` (`dataplane.json`) and `apply.Plane` to snapshot `/etc/metabox/exclusions/active/` into `/etc/metabox/exclusions/previous/` before writing `active/` and UCI `metabox.dataplane`. On any step failure, confirmation-window timeout, or crash replay (`Manager.Settle`), `apply.Plane.rollback` restores `/etc/metabox/exclusions/previous/` → `active/`, restores the `dataplane.Snapshot` in UCI, and runs `/etc/init.d/metabox-singbox reload`.
- **Immediate dynamic IP eviction**: During `dp_up` (both forward Apply and rollback), `metabox-singbox` compares the previous `st_dns_excl_hash` from `/var/run/metabox/dataplane.state` with the target `dns_exclusions.json` digest:
  - When DNS exclusions become empty: stop `dns-exclude`, run `nft flush set inet fw4 metabox_wan_direct_dyn_v4`, remove `/var/run/metabox/dns-exclude.leases`, and rewrite `metabox.conf` back to `server=127.0.0.1#<dns_port>` (restarting `dnsmasq` once).
  - When the digest changes between two non-empty rule sets: reload `dns-exclude` first, run `/usr/bin/metaboxd dns-exclude -reconcile` to filter `/var/run/metabox/dns-exclude.leases` against the new `dns_exclusions.json` and execute one atomic `nft -f -` (`flush set inet fw4 metabox_wan_direct_dyn_v4` + `add element` with remaining TTLs only for leases whose `qname` still matches), and update `# dns-exclusions-sha256: <digest>` in `metabox.conf` so `dp_dnsmasq_up` restarts `dnsmasq` **once** (clearing `dnsmasq`'s random-access memory `RAM` cache of pre-change DNS answers).
  - When `st_dns_excl_hash` is unchanged (for example a device ACL edit on `Devices` or a `config.json` Apply): leave `metabox_wan_direct_dyn_v4`, `dns-exclude`, and `dnsmasq` untouched.
- **Periodic and manual remote list refresh**: Hook remote/catalog exclusion set checks (`ETag` / `If-None-Match` against `/etc/metabox/exclusions/cache/`) into the daily `s.ruleSetPeriod` timer (`DeviceIO.md#resources`, avoiding a new background polling loop) and expose `POST /api/dataplane/exclusions/refresh`. When idle (no active Apply transaction) and an upstream list changes cleanly, recompile `active/`, run `nft -f -` to sync `metabox_wan_direct_addr_v4` and reconcile `metabox_wan_direct_dyn_v4`, and signal `dns-exclude` (`SIGHUP`) to hot-reload `dns_exclusions.json` without restarting `sing-box`. On upstream fetch or parse failure, retain the existing `active/` artifacts and log a warning.

_Alternatives considered:_

- _Wait for `nftables` element timeouts to expire after removal or rollback_: Leaves removed or rolled-back domains bypassing interception for minutes or hours, violating `AC-150`. Rejected.
- _Unconditionally flush all of `metabox_wan_direct_dyn_v4` on any exclusion edit without lease reconciliation_: Drops unexpired addresses for kept exclusions that local area network (`LAN`) clients still hold in their local OS DNS caches. Reconciling `/var/run/metabox/dns-exclude.leases` evicts removed rules immediately while preserving still-matching active leases. Chosen.

### 5. Extend the daemon dataplane HTTP contract and isolate `DataplaneExclusions` in FSD

- **HTTP API (`apps/metaboxd/internal/httpapi/`, `internal/contract/`)**:
  - Extend `contract.DataplaneModel` with `dns_exclude_port`, `exclude_ip_set`, `exclude_domain_suffix`, `exclude_domain_regex`, and `exclude_domain_set`.
  - Extend `contract.DataplanePreview` (`POST /api/dataplane/preview`) and `contract.DataplaneApply` (`PUT /api/dataplane`) with `exclusions` extraction diagnostics (`ip_sets`, `domain_sets`, total extracted counts, and `skipped` reason/count items) alongside `impact`.
  - Add `POST /api/dataplane/exclusions/imports?name=<filename>` (bounded `application/octet-stream` upload up to `16 MiB` via `http.MaxBytesReader`, validated before atomic storage under `/etc/metabox/exclusions/imports/` with cleanup of unreferenced staged files) and `POST /api/dataplane/exclusions/refresh` (on-demand refresh of configured catalog/remote exclusion sets).
  - Regenerate `apps/web/src/shared/api/daemon.generated.ts` via `make schema-daemon` and mirror routes in `apps/web/src/test/handlers.ts`.
- **Panel Feature-Sliced Design (`FSD`) layout (`apps/web/src/`)**:
  - Extend `apps/web/src/entities/Dataplane/` schemas, adapters, and preview/apply hooks with the new fields and extraction summary types, reusing `@entities/RuleSet` for catalog queries.
  - Create `apps/web/src/features/Dataplane/DataplaneExclusions/` using rebase-only candidate construction (`exclusionsCandidate(current, initial, draft)`) so editing exclusions never overwrites concurrent changes to `enabled`, `dnsHijack`, `lanInterface`, or `source_*`, while `DataplaneSettings` keeps exclusion fields untouched.

_Alternatives considered:_

- _Embed all four exclusion editors inside `DataplaneSettingsEditor`_: Turns quick global interception and LAN network toggles into a long multi-section form and couples network discovery blocking (`ADR-0103`) to destination exclusion edits. Separate sibling cards in `Settings → System` keep each form focused. Rejected.

## Risks / Trade-offs

- **[Shared CDN IPv4 addresses bypass interception for co-hosted domains]** → Documented explicitly in the panel help notice (`AC-150`) and bounded by clamped DNS TTLs plus immediate eviction on rule removal.
- **[Client browsers using DoH or pre-existing OS DNS cache entries bypass router DNS]** → Documented in the panel help notice (`AC-150`); `dnsmasq` cache is cleared automatically whenever DNS exclusions change so router-resolved lookups populate `metabox_wan_direct_dyn_v4` immediately.
- **[Large `GeoIP` or `GeoSite` sets on router flash and RAM]** → Cap imported/downloaded files at `16 MiB`, keep compiled `active/` artifacts compact, load CIDRs directly via `nft -f -` (`auto-merge`) instead of shell loops, and bound `/var/run/metabox/dns-exclude.leases` to `4096` entries.
- **[`dns_exclude_port` (`5334`) collides with a custom user inbound in `config.json`]** → Check `distinctPorts` in `dataplane` and extend preflight checks in `Settings → System` to flag a port conflict with any configured core inbound before Apply.

## Migration Plan

1. Existing `/etc/config/metabox` files without `exclude_*` or `dns_exclude_port` decode with empty exclusion lists and default `dns_exclude_port` `5334`; existing handwritten `wan_direct_cidr` entries appear directly in the editor and remain effective unchanged.
2. With no DNS exclusions configured, `metabox-singbox` keeps `server=127.0.0.1#<dns_port>` and starts no `dns-exclude` process.
3. Rolling back the `metaboxd` package or running `/etc/init.d/metabox-singbox stop` removes all `metabox_*` chains and sets (including `metabox_wan_direct_dyn_v4`) cleanly.
