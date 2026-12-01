# Proxy groups and server sources

## Context

Manual switching and diagnostic feedback already exist under AC-11. [ADR-0090](../../../docs/adr/ADR-0090-accumulate-traffic-per-outbound-and-latency-history-from-the-existing-polls.md) defines the latency history storage and calculation, and [AC-113](../../specs/proxies/spec.md#requirement-ac-113-each-servers-norm-is-edited-in-its-proxies-row) defines the compact editor and recalculation behavior.

## Design brief

**User question.** Where did my servers come from, which groups use them, and which group can I control myself?

Name the selection behavior and any known use in each group header. Selector groups show their selection control. Automatic groups show the current member, if available, and existing check and diagnosis feedback. The “Where servers come from” section distinguishes providers and manually added servers, with known group memberships or an explicit unavailable state. Keep current latency and relative-to-norm columns, with their compact phone layout and established states.

## Decisions

- Keep the display and switch capability separate. Selector groups use the existing switch operation. Other group types describe the configured behavior and retain the existing check action; remove the manual-choice wrapper/conversion control (`ProxyGroupManualChoice`) from automatic groups.
- Identify configured and observed references without inferring source or use from a tag prefix, display label, or missing telemetry alone. Resolve authoritative identities, configured and runtime distinctions, nested groups, incomplete data, and proof of absence in the panel resolver using existing endpoints (`GET /api/config`, `GET /api/clash/proxies`, `GET /api/clash/providers/proxies`) with no new daemon contract.
- Reuse the existing subscription update, compact norm control, comparison and REALITY feedback. Keep the relative-to-norm display and the existing history chart behavior.

## Technical design: Source and group reference resolver

### Authoritative inputs and draft isolation

The resolver reads only applied and runtime sources and never reads unapplied drafts from `ConfigDocumentStore`:

1. **Applied config (`GET /api/config`)**: JSONC text and parsed `ConfigDocument`. Structural reads use JSONC AST helpers so nodes with schema-unknown fields remain inspectable; invalid JSONC syntax or structural parse failure marks config evidence unavailable.
2. **Runtime proxies (`GET /api/clash/proxies`)**: runtime groups (`Selector`, `URLTest`, `Fallback`, `LoadBalance`, excluding service groups `GLOBAL`, `DIRECT`, `REJECT`) with `now` and `all`, plus runtime servers (`isLatencyServer`).
3. **Runtime providers (`GET /api/clash/providers/proxies`)**: loaded providers and their authoritative runtime `proxies` member lists.
4. **Display-only data (`GET /api/outbounds`, `GET /api/latency`)**: labels, manual norms, and latency readings for display; never used to infer source or membership.

### Tag identity, duplicate tags, and renamed tags

- **Exact tag identity**: Servers, groups, and providers are matched solely by exact `tag` / `name` strings. Tag prefixes (such as `provider/`), outbound labels, and string similarity are never used to infer source or rename equivalence.
- **Config duplicate tags**: Outbounds and endpoints in the applied config are scanned together for duplicate non-empty `tag` values; `providers[]` is scanned separately for duplicate `tag` values. Any duplicated tag is marked ambiguous (`unknown` source / unresolved references).
- **Cross-source collisions**: If the same server tag is claimed by more than one runtime provider, or by both a runtime provider and a configured `outbounds[]`/`endpoints[]` entry, its source is `unknown` (ambiguous) rather than attributed to one source.
- **Renamed tags**: A runtime server present in `/api/clash/proxies` that is absent from applied `outbounds[]`/`endpoints[]` and absent from loaded `/api/clash/providers/proxies` is reported under `unknown` source. A manual server present in applied config but absent from runtime keeps its `manual` source while its runtime membership stays `unknown`.

### Server source inventory and incomplete runtime data

The “Where servers come from” inventory includes the union of server tags across runtime providers, applied manual server outbounds/endpoints (excluding group types and utility types `direct`, `block`, `reject`, `dns`), and runtime servers:

- **Subscription (`subscription`)**: `providers` succeeded, exactly one runtime provider lists the tag, that provider tag is not duplicated in applied config, and applied config (when available) does not declare the same tag in `outbounds[]`/`endpoints[]`.
- **Added manually (`manual`)**: applied config is available, the tag appears once in `outbounds[]`/`endpoints[]` with a server type, and no runtime provider claims that tag.
- **Unknown source (`unknown`)**: any server tag that fails the above rules—including tag collisions, runtime-only servers when `/api/clash/providers/proxies` failed or is pending, servers when applied config is unavailable, or stale runtime tags dropped by a provider refresh.

### Group membership, nested groups, and proof of absence

- **Direct and nested memberships**: For each server, direct memberships are runtime groups whose `all` array contains the server tag. Cycle-safe graph traversal (`visited` set) over runtime group-in-group edges resolves nested parent groups (`via <child>`), preventing infinite loops on cyclic references.
- **Provider refresh races**: If a server appears in `/api/clash/providers/proxies` after a refresh but is not yet present in `/api/clash/proxies`, it remains under its subscription with `unknown` membership rather than being reported as outside all groups.
- **Proof of absence (“outside all groups”)**: A server is confirmed outside all groups only when:
  1. `/api/clash/proxies` succeeded;
  2. applied `/api/config` succeeded with valid JSONC;
  3. every runtime group in `/api/clash/proxies` provides its `all` array;
  4. every unambiguous configured group (`selector`, `urltest`, `fallback`, `loadbalance`) exists in runtime `/api/clash/proxies` and there are no duplicate group tags in config;
  5. the server tag itself is present in runtime `/api/clash/proxies`.
     If any condition fails, a server with zero found groups is marked `membership unknown`, and a server with some found groups is marked with those known groups plus an incomplete-evidence indicator. A confirmed “outside all groups” state never asserts that rules cannot use the server directly; direct rule/config uses remain visible.

### Group selection behavior and reference resolution

- **Selection behavior (`AC-123`)**: Each group card displays the configured selection behavior from the unambiguous applied config entry (`selector`, `urltest`, `fallback`, `loadbalance`), falling back to runtime `type` when config is unavailable or ambiguous. Manual member switching is offered only for `selector` groups (and disabled if config contradicts runtime `Selector`). Automatic groups display their configured behavior and current member (`now`) when known, with no switch or conversion action.
- **Outbound-only reference scan (`AC-124`)**: Group and direct-server references in applied config are collected only along outbound-targeting paths from `TAG_REFERENCE_PATHS` (`outbound`, `outbounds`, `default`, `final` excluding `dns.final`, `detour`, `download_detour`, `external_ui_download_detour`), excluding non-outbound namespaces (`inbound`, `rule_set`, `server`, `providers`, `certificate_provider`, `http_client`, `netns`, `domain_resolver`, `default_domain_resolver`, `stun_domain_resolver`).
- **Typed references and navigation targets**:
  - **Rules** (`route.rules[*]`, including nested logical rules): linked to Simple Routes filtered by outbound (`/config/simple?outbound=<tag>#rules`) when Simple mode is supported, else Routes Editor (`/config/?target=<tag>&targetKind=outbound`).
  - **Default route** (`route.final`, or implicit first-outbound fallback when no unconditional catch-all rule precedes it): linked to Routes Editor (`/config/`).
  - **Parent groups** (another group listing `<tag>` in configured `outbounds`/`default` or runtime `all`): linked to `/proxies?highlight=<parent>`.
  - **Other config references** (such as `dns.servers[].detour`, `dns.rules[].outbound`, `route.rule_set[].download_detour`, `providers[].download_detour`, `outbounds/inbounds/endpoints/services/http_clients[].detour`, `ntp.detour`, `experimental.clash_api.external_ui_download_detour`): linked to the corresponding config section (`/config/rule-set?set=<tag>`, `/config/<section>?node=<index>`, or `/config/<section>`).
- **Definitive unused status for a group**: A group is marked definitively unused (“not used by rules or groups”) only when applied config is available and structurally valid (`config !== null`), the group tag is not duplicated in config, zero outbound-targeting config references exist, and (when `/api/clash/proxies` is available) no runtime group with a complete `all` list includes it. Otherwise, use status is `unknown`.

## Risks and trade-offs

Providers can refresh and group memberships may change between config and runtime responses. A direct rule reference can use a server outside all groups. An absent reference is only meaningful once the chosen data sources can confirm it.
