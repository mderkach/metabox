# DNS and traffic path mismatch

## Context

Show an actionable DNS notice in Simple Routes and link to the relevant entries in the JSON view. Configuration may contain patterns, rule sets, DNS-specific conditions, and core-specific resolvers that the panel cannot resolve statically. Analysis runs strictly over the active configuration revision in the panel (`ConfigDocument`) without duplicating a full sing-box evaluator ([ADR-0007](../../../docs/adr/ADR-0007-explain-route-without-own-rule-evaluator.md)) and writes repairs only through in-place JSONC edits in the shared draft ([ADR-0002](../../../docs/adr/ADR-0002-apply-protocol-and-config-ownership.md), [ADR-0004](../../../docs/adr/ADR-0004-edit-config-text-in-place-on-the-client.md), [ADR-0053](../../../docs/adr/ADR-0053-write-form-and-json-edits-to-the-draft-as-they-are-typed.md)).

## Design brief

**User question.** Does this domain use the same path for DNS and traffic, and what will change if I align them?

Show an actionable finding only when both paths can be established for the same domain or pattern. Explain the affected entries and paths in a compact notice in Simple Routes (`DNS`) with an expandable path explanation and a link to the JSON view. In the JSON view, show the same revision-scoped findings with clickable/keyboard-navigable jumps to both the matching `route` and `dns` entries and a link back to Simple. When a unique safe repair exists, stage only the applicable DNS edit in the shared draft so the Apply diff presents the actual edit for review; when no automatic repair is safe or no compatible resolver exists, keep the finding visible and explain why automatic repair is unavailable.

## Technical design

### 1. Preconditions and revision scope

Every analysis and repair plan is bound to a single configuration text revision (`text`) and verified against the current store state before any write:

- **Valid single-revision parse**: `parseConfig(text).config !== null`, `!hasDuplicateJsoncKeys(text)`, and no schema-unknown fields at the root (`""`), `route`, or `dns` objects.
- **Unique tags**: duplicate tags in `outbounds`/`endpoints` or `dns.servers` make affected resolution `unknown`.
- **DNS ingress confirmation**: static DNS path comparison requires evidence that domain queries enter `dns.router` — either a leading unconditional DNS `hijack-dns` rule (`inbound`, `port: 53`, or `protocol: "dns"`) ahead of traffic rules, or only domain-bearing proxy listeners (`socks`, `mixed`, `http`) when no `redirect`/`tproxy`/`tun`/`direct` listener bypasses them. Without confirmed DNS ingress, analysis reports `unknown` (`ingress`) and produces no mismatch findings.
- **Clash mode**: when `experimental.clash_api.default_mode` is omitted or `"Rule"`, rules matching only `clash_mode: "Direct"` or `clash_mode: "Global"` are inactive in `Rule` mode and skipped (recorded as a scope note); when `default_mode` is `"Direct"` or `"Global"`, or a rule matches `"Rule"` or another mode, it acts as a barrier/match in that mode.

### 2. Path classification for outbounds and DNS servers

Traffic exits (`route.rules`) and DNS transports (`dns.servers`) resolve to canonical path outcomes:

- **`direct`**: `type: "direct"` outbound without `detour` (or DNS `tcp`/`udp`/`tls`/`https`/`h3`/`quic`/`sdns`/`local` with no `detour` or `detour` pointing to a `direct` outbound; when `dns.servers` is empty, sing-box creates an implicit `local` direct transport). Remote domain-named DNS servers (`server` is a hostname rather than an IP literal) without `detour` and with a conflicting `domain_resolver` yield `unknown`.
- **`proxy`**: a proxy outbound/endpoint (`vless`, `vmess`, `trojan`, `shadowsocks`, `hysteria`, `hysteria2`, `tuic`, `socks`, `http`, `ssh`, `wireguard`, `warp`, etc.), or a `selector`/`urltest`/`fallback` group whose members (and subscriptions) all resolve to proxy exits. For DNS, a remote/local transport whose `detour` resolves to `proxy`, or a valid `fallback` chain (referencing only earlier servers in `dns.servers`, with no cycles) whose members all resolve to `proxy` (keeping its primary detour tag as primary and member detour tags for equivalence).
- **`local` / `fakeip`**: `type: "hosts"` or `type: "fakeip"` DNS servers resolve locally without an upstream network path and are treated as intentional local handling (never flagged as a direct DNS leak).
- **`block`**: `action: "reject"` or `type: "block"` outbound (blocked traffic has no outbound leak).
- **`unknown`**: unrecognized outbounds/servers, proxy groups mixing `direct`/`block` and `proxy` members, `fallback` DNS chains mixing `direct` and `proxy` members (or having invalid/forward/missing member tags), or transports whose path depends on external state (`dhcp`, `mdns`, `resolved`, `tailscale`, `openconnect`, `openvpn`) or extra dialer modifiers (`bind_interface`, `netns`, `routing_mark`).

**Comparison outcomes**:

- `equal`: both paths are `direct`, DNS is `local`/`fakeip`, or both are `proxy` where the DNS transport's primary or sole detour equals the traffic outbound (or belongs to the same group/member relationship, e.g. `alt-fallback` ↔ `dns-alt` whose primary uses `alt-fallback` and backups use `proxy` where `alt-fallback` contains `proxy`).
- `mismatch`: one path is `proxy` and the other is `direct`, or both are `proxy` on provably disjoint proxy outbounds (neither shares a group/detour relationship).
- `unknown`: either side resolves to `unknown`, or precedence/conditions cannot establish a single unambiguous path.

### 3. Supported match shapes and precedence (closes Open Question 1)

**Analyzable route rules**: plain `default` rules (`type` omitted or `"default"`, `invert !== true`, `action` omitted or `"route"` or `"bypass"` with `outbound`) using only supported destination matchers from `{"domain", "domain_suffix", "domain_regex", "domain_keyword", "rule_set"}` alongside `{"type", "action", "outbound"}`. Rules with `source_*`, `port`, `ip_cidr`, `logical`, `invert: true`, or unrecognized fields are not modeled as general domain rules (`unknown`).

**Precedence walk in `route.rules` and `dns.rules`**:

- **Skipped non-interfering rules**:
  - `route.rules`: `action: "sniff"`, `action: "route-options"`, `action: "bypass"` without `outbound`, DNS-only `action: "hijack-dns"` (`inbound`, `port: 53`, `protocol: "dns"`), inactive `clash_mode: "Direct" | "Global"` in `Rule` mode, and narrow transport exceptions combining `source_ip_cidr`/`source_mac_address` with `source_port` (no domain condition).
  - `dns.rules`: `action: "route-options"`, inactive `clash_mode: "Direct" | "Global"` in `Rule` mode.
- **Opaque / shadowing barriers (`unknown`)**:
  - `route.rules`: earlier unrecognized rules, `logical` rules, `invert: true` rules, `action: "resolve"` rules, device-wide `source_*` rules without `source_port`, or rules with unhandled matchers (`network`, `protocol`, `port`, `process_name`, etc.) that could match before a candidate domain rule on a different path.
  - `dns.rules`: earlier unrecognized rules, `logical` rules, `invert: true` rules, response/query-dependent rules (`ip_cidr`, `ip_is_private`, `geoip`, `match_response`, `response_*`, `query_type`, `query_dnssec`, `query_client_subnet`), or rules with `source_*`/`inbound`/`port` ahead of a domain match on a conflicting path.
- **Exact domain / suffix / keyword / regex / rule_set evaluation**:
  - `domain` and `domain_suffix` items are canonicalized (lowercase, no trailing dot) and compared with exact/suffix containment (`domain_suffix` `s` covers `s` and `*.s`).
  - `domain_regex` patterns are matched by exact pattern equality across `route.rules` and `dns.rules`, and bare-syntax RE2-compatible patterns (`^[a-zA-Z0-9._\\^$|?*+()[\]{}-]+$`) are tested for disjointness against concrete `domain`/`domain_suffix` items; complex RE2-only expressions yield `unknown` when on a conflicting path.
  - `domain_keyword` items match by exact keyword equality across `route.rules` and `dns.rules`, and substring overlap against `domain`/`domain_suffix`.
  - `rule_set` items do not inspect downloaded `.srs` contents:
    - A `rule_set` tag `S` paired symmetrically in `route.rules` and `dns.rules` with aligned paths does not block subsequent domain rules (any domain reaching a later rule cannot belong to `S` without also bypassing `S` in `dns.rules`).
    - An unpaired `rule_set` in `route.rules` on a conflicting path ahead of a later rule, or an unpaired `rule_set` in `dns.rules` on an aligned path ahead of a conflicting default, makes subsequent un-matched items `unknown`.
    - For a `rule_set` route rule `S` itself, a mismatch is reported only if `dns.rules` explicitly routes `S` to a conflicting server (or `S` is a known domain-bearing set and no earlier DNS rule can route its domains to an aligned path); IP-only or unverified remote `rule_set`s without an explicit DNS conflict stay `unknown`.
- **Default DNS resolution**: when no rule in `dns.rules` matches an item, DNS resolves via `dns.final`, or `dns.servers[0]` when `dns.final` is omitted, or the implicit `local` transport when `dns.servers` is empty.

**Review against representative configs**:

- `minimal.json` / `named-rules.jsonc`: no confirmed DNS ingress (`inbounds` absent) -> `unknown` (`ingress`), zero false-positive findings.
- `handwritten.jsonc`: `domain_suffix: [".example", ".invalid"] -> direct` aligns with implicit `local` DNS (`equal`); `selector` `proxy` mixing `node-a` and `direct` resolves to `unknown` rather than claiming `proxy`.
- `unknown-nodes.json`: earlier `{ unknown_matcher: ["own"] }` blocks static precedence -> `unknown`, while `unknown_option` on unrelated outbounds does not block analysis and is preserved on edits.
- `STAND_CONFIG_FIXTURE` (`router-like.json`): paired `rule_set`s and `domain_regex` evaluate as `equal`; `media-c.example` (`alt-fallback` vs `dns-direct`) and `video-g.example`, `video-h.example`, `video-i.example` (`proxy` vs `dns-direct`) are proven `mismatch`es with safe in-place repairs (`dns.rules[4]` -> `dns-alt`, `dns.rules[7]` -> `dns-remote`); `example.com` (`media`) and `docs.example.com` (`server-b`) are proven `mismatch`es that are **unrepairable** because no configured DNS server routes via `media` or `server-b`.

### 4. Safe DNS repair boundaries (closes Open Question 2)

A repair is offered **only** when all of the following hold:

1. **Verified core & clean draft**: `hasVerifiedDnsCore(coreVersion)` is true, the draft matches the reviewed `text`, `!selectConfigStale`, and `parseConfig(text).config !== null` without duplicate JSONC keys or `dns`/`route` unknown fields.
2. **Unique compatible target DNS server**:
   - For a `proxy` outbound `O`, there is a unique preferred DNS server in `dns.servers` whose path uses `O` as its primary/sole detour (uniquely identified by an existing compatible DNS rule for `O`, or a single `fallback`/leaf server for `O`; if 0 or multiple ambiguous servers exist, repair is unavailable with an explicit reason).
   - For a `direct` outbound, there is a unique direct DNS server (identified by an existing compatible direct DNS rule, `dns.final`, or sole direct server).
3. **Two safe edit strategies (preserving unrelated matches, order, and JSONC comments)**:
   - **Strategy A — Extend an existing compatible DNS rule in place**: allowed only when `dns.rules[k]` is a plain `default` rule (`onlyKeys('type', 'action', matcherKey, 'server')`, `invert !== true`, `action` omitted or `"route"`) targeting `targetServer` with the same `matcherKey` (`domain`, `domain_suffix`, `domain_regex`, or `domain_keyword`) that already shares sibling items with the source route rule (or is the sole compatible rule for `targetServer` and `matcherKey`), **and** no earlier DNS rule `0 .. k - 1` matches/shadows the items to add, **and** no intermediate DNS rule `k < j < currentDnsMatchIndex` on a different server overlaps (or has unprovable overlap with) the added items. Appends missing items using `insertValue` (preserving comments/formatting) or promotes a single string value to an array `[existing, ...missing]` via `setValue`.
   - **Strategy B — Insert or update at the exact mismatch point**: when Strategy A does not apply, and the items all currently match the same `currentDnsMatchIndex` (or `dns.rules.length` for `dns.final` / implicit default):
     - If `dns.rules[currentDnsMatchIndex]` is a plain `default` rule (`onlyKeys(..., matcherKey, 'server')`) that matches **only** the mismatched items (and is not `reject`/`predefined`/`hosts`/`fakeip`), update its `server` field in place with `setValue`.
     - If `dns.rules[currentDnsMatchIndex]` is an unconditional catch-all rule (`action` omitted or `"route"`, no matchers), or items fall through to `dns.final`, insert `{ [matcherKey]: missingItems, action: 'route', server: targetServer }` immediately at `currentDnsMatchIndex` via `insertValue` (preserving every earlier rule's precedence and unrelated matches).
     - If `dns.rules[currentDnsMatchIndex]` has extra conditions, `invert`, `logical`, DNS modifiers (`disable_cache`, `client_subnet`, `rewrite_ttl`, `strategy`, `speculative`), `reject`/`predefined`/`hosts`/`fakeip`, or is unrecognized, refuse automatic repair (`unrepairable`) and explain why.
4. **Stale revalidation**: before staging, `planDnsAlignmentRepair` re-parses the current store draft, verifies the finding still exists for the reviewed revision, validates the resulting JSONC with `parseConfig`, and writes atomically via `replaceReviewedDraft`.

### 5. UI placement and interaction

- **Simple Routes (`@pages/SimpleRoutes`)**: show confirmed findings in the `DNS` section (`SimpleRoutesDns`) above the `DNS settings` disclosure card (and a warning count indicator on `DNS settings` when collapsed), clearly separated from informational help. Each finding identifies the affected domains/patterns, traffic exit, DNS path, an expandable path explanation (`route.rules` entry vs `dns.rules` / `dns.final` entry), a link to the JSON editor pointing to the related entry, and either the **Stage repair** button or the explicit reason automatic repair is unavailable.
- **JSON view (`@pages/RawConfig` + `@widgets/Config/ConfigRawEditor`)**: render the same revision-scoped findings alongside the editor with keyboard-accessible jump buttons to both the affected `route` node and the affected `dns` node (selecting the exact JSONC range and scrolling to it), a link to Simple Routes (`#dns`), and the same **Stage repair** action synced directly with `ConfigRawEditor`.

## Risks / Trade-offs

- Conservative `unknown` rules (e.g., unpaired `rule_set`, `logical` rules, `domain_regex` with RE2-specific syntax, or multi-exit groups mixing `direct` and `proxy`) intentionally leave some complex configs without a mismatch finding rather than guessing core evaluation.
- Analysis assumes default Clash `Rule` mode when `clash_mode: "Direct" | "Global"` switcher rules are present, and states that assumption in the expandable path explanation.
