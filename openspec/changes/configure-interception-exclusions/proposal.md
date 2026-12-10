# Proposal

## Why

When Metabox shares an OpenWrt router with another network service, specific destinations (such as Telegram Web and `t.me`) need to bypass Metabox traffic interception across every intercepted local area network (LAN) device while the remaining destinations continue through the routing core ([#539](https://github.com/mderkach/metabox/issues/539)). The panel can exclude an entire device or turn interception off globally, leaving destination bypass rules without a panel editor, IP rule-set extraction, or domain-based matching.

## What Changes

- **BREAKING**: Extend the versioned dataplane configuration and preview/apply Hypertext Transfer Protocol (`HTTP`) contract (dataplane confirmation-window requirement `AC-53`) with global destination exclusions covering manual IPv4 addresses and Classless Inter-Domain Routing (`CIDR`) prefixes, geographical IP (`GeoIP`) catalog categories and imported IP rule sets, domain suffixes, regular expressions, and domain (`GeoSite`) catalog categories and imported domain rule sets, plus structured preview diagnostics reporting extracted rule counts and skipped unsupported rule-set entries.
- Add a destination exclusions editor under `Settings → System` that validates IPv4 addresses/CIDRs and regular expressions, lets the owner pick GeoIP and GeoSite categories from the rule-set catalog or import IP and domain rule sets, previews unsupported rule-set entries before writing, explains shared-IP bypass and off-router Domain Name System (`DNS`) limitations (such as browser DNS-over-HTTPS, `DoH`), and applies changes through the existing confirmation window and automatic rollback flow.
- Populate a Time to Live (`TTL`)-bounded dynamic IPv4 destination exclusion set in the router firewall from matching DNS queries handled by the router, refreshing timeouts on repeated answers, expiring idle entries when their TTL elapses, and immediately evicting removed or rolled-back learned addresses so interception is restored without waiting for TTL expiry.

## Capabilities

### New Capabilities

None.

### Modified Capabilities

- `dataplane`: add global static IPv4/GeoIP/imported-set destination exclusions (`AC-149`) and router-DNS-populated dynamic domain/regex/GeoSite/imported-set destination exclusions with TTL refresh, expiration, immediate eviction on removal or rollback, preview reporting, and user-facing limitation notices (`AC-150`).

## Impact

- Dataplane service init script (`apps/metaboxd/package/etc/init.d/metabox-singbox`), packaged defaults (`apps/metaboxd/package/etc/config/metabox`), and dataplane DNS exclusion forwarder subcommand in the packaged `metaboxd` binary (`apps/metaboxd/main.go`).
- Daemon dataplane model, rule-set extraction/compilation, DNS exclusion forwarder, preview/apply/rollback transaction state, HTTP contract, and operator localization (`apps/metaboxd/internal/dataplane`, `apps/metaboxd/internal/apply`, `apps/metaboxd/internal/contract`, `apps/metaboxd/internal/httpapi`, `apps/metaboxd/internal/locale`, and generated `apps/web/src/shared/api/daemon.generated.ts`).
- Web panel dataplane entity, destination exclusions editor in `Settings → System`, mock-stand handlers, and English and Russian dictionaries (`apps/web/src/entities/Dataplane`, `apps/web/src/features/Dataplane/DataplaneExclusions`, `apps/web/src/pages/Settings`, `apps/web/src/test/handlers.ts`).
- Disposable OpenWrt test bench verification (`make dataplane-check`, `.devcontainer/dataplane-check.sh`, `.devcontainer/target/files/usr/bin/dataplane-check`).

## Out of scope

- Coexistence based on incoming packet marks from external services (tracked separately from [#539](https://github.com/mderkach/metabox/issues/539); outgoing router packet-mark coexistence remains covered by `AC-57` in `openspec/specs/dataplane/spec.md`).
- IPv6 traffic interception and IPv6 destination bypass sets (dataplane interception remains IPv4-only per `AC-49` in `openspec/specs/dataplane/spec.md`; IPv6 prefixes inside imported or catalog rule sets are skipped and reported in preview).
- Intercepting or decrypting off-router encrypted DNS (such as browser DoH or DNS-over-TLS) to learn domain exclusions when queries bypass the router's DNS path.
- Per-device destination routing inside the routing core configuration (covered by routing rules in `openspec/specs/routing-rules/spec.md` and `openspec/specs/simple-routes/spec.md`).
- Editing OpenWrt Unified Configuration Interface (`UCI`) `dhcp` options for DNS (remains forbidden by `AC-50` in `openspec/specs/dataplane/spec.md`; only the conf-dir fragment is managed by `metabox-singbox`).

## Open questions

None.
