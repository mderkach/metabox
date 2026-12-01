# Device routing details

## Context

[ADR-0048](../../../docs/adr/ADR-0048-keep-device-names-in-the-daemon-state-and-list-devices-from-dhcp.md) defines device labels and identity. [ADR-0007](../../../docs/adr/ADR-0007-explain-route-without-own-rule-evaluator.md) governs how the panel explains a route without predicting the core's decision. Keep the distinction between configured rules and observed connections.

## Design brief

**User question.** Which rules are specific to this device, where are its connections going, and how can I add a rule for it?

The existing row retains its name source, address, lease, network and interception controls. Its disclosure shows device-associated rules and a place to start the existing Simple rule flow. The open connection summary shows destination and available rule, outbound and server details. A link opens the full device-filtered Connections view. Show loading, loaded-empty and unavailable states separately. Keep the expansion usable on phones and show the same draft indicator throughout the add workflow.

## Decisions

- Reuse existing device labels, address selection and the AC-62 dynamic-lease warning. Clearing a custom label still falls back through static lease, DHCP and address under AC-59.
- Reuse the Simple Routes form, including validation and draft staging. The device action supplies the initial selection, retains a return to the device row and shares the existing Apply protocol.
- Resolve device-rule association and route explanation without a new daemon API contract: share one deterministic predicate in `@entities/Rule` (for both Devices details and the Routes device facet in #327) and derive bounded per-device connection summaries from the existing `GET /api/events` `connections` stream (`ConnectionStore`) sized to NFR-2.

## Technical design

### Shared device-rule association predicate (`@entities/Rule`)

Both the Devices row disclosure (`AC-121`) and the Routes device facet (`#327`) classify each `RuleRow` against a device target `{ ip, mac }` using one pure function `matchRuleToDevice(rule, device)` returning `'exact' | 'shared' | 'unknown' | 'none'`:

- **Attributable device matchers**: `source_ip_cidr` (IPv4 and IPv6 addresses/CIDRs matched against `device.ip`) and `source_mac_address` (normalized MAC matched against `device.mac`).
  - A non-inverted rule with a single host `source_ip_cidr` (`/32` IPv4, `/128` IPv6, or bare IP) matching `device.ip`, or a single `source_mac_address` matching `device.mac` (with no wider/unattributable source conditions), yields `'exact'`.
  - Transport-only `source_port` / `source_port_range` conditions do not identify a device and are treated as non-device conditions.
- **Overlapping and shared source conditions**:
  - Subnet CIDRs (e.g. `192.168.1.0/24`) containing `device.ip`, multi-entry `source_ip_cidr` or `source_mac_address` lists that include `device` alongside other targets, or non-inverted `logical` `or` rules where at least one branch matches `device` and another branch matches other targets or traffic yield `'shared'` (associated without being exclusive).
- **Unknown and unattributable source conditions**:
  - `source_hostname`, `source_geoip`, `source_ip_is_private`, `rule_set_ip_cidr_match_source` / `rule_set_ipcidr_match_source` (`true`), unparseable `source_ip_cidr` or `source_mac_address` entries, and unrecognized rules (`recognized === false`) cannot be attributed reliably without duplicating core evaluation ([ADR-0007](../../../docs/adr/ADR-0007-explain-route-without-own-rule-evaluator.md)) and yield `'unknown'` unless ruled out by a provably disjoint conjunctive (`and`) source condition.
- **Inverted source conditions**:
  - A rule or logical group with `invert: true` that contains no source-attributing conditions remains `'none'`.
  - A rule or logical group with `invert: true` that references any source-attributing condition yields `'unknown'` so exclusions and negations are neither misclassified as targeted matches nor silently hidden.
- **Mixed conditions**:
  - Within a non-inverted `default` rule or `logical` `and` group, all conditions are conjunctive: a provably disjoint `source_ip_cidr` or `source_mac_address` (including IPv4 vs IPv6 family mismatch, or `source_ip_cidr` when `device.ip === ''` without a matching MAC) yields `'none'` even when paired with an unattributable `source_*` condition; `'exact'` combined with `'shared'` yields `'exact'`; `'exact'` or `'shared'` combined with an unattributable `source_*` condition yields `'unknown'`.
  - Within a non-inverted `logical` `or` group, any `'exact'`/`'shared'` match makes the rule `'shared'` (or `'exact'` only if all other branches are provably disjoint source branches); `'disjoint'` combined only with general non-source branches yields `'none'`; `'unknown'` without a matching branch yields `'unknown'`.
- **General rules**: Recognized rules with no source-attributing conditions return `'none'`, preserving the distinction between device-specific rules and general traffic rules. Rules are kept in `route.rules` evaluation order, and unapplied draft edits are flagged via `toAppliedIndices` / `toEditedRuleIds`.

### Route provenance and bounded connection details (`AC-121`)

- **No new daemon endpoint or N+1 lookup**: Calling `GET /api/connections/{id}/route` per visible connection would trigger repeated `/connections` + `/rules` Clash API snapshots. Instead, `DevicesPage` subscribes to the existing runtime SSE stream (`useConnectionStream()` + `useRuntimeStream()`) and reads `ConnectionStore.active`, reusing the same 5000-connection pipeline (`NFR-2`) and matching `Connections` 1-to-1.
- **Bounded per-device projection**: When a device row is expanded and `device.ip !== ''`, a single linear pass filters `ConnectionStore.active` by `row.source === device.ip`, tracks the total open connection count, and keeps at most `5` connections sorted stably by accumulated volume descending (`host`, `id` tie-breaker). The full list opens in Connections filtered by `?source=<ip>`.
- **Provenance per attribute (`observed` vs `unknown`)**:
  - **Rule**: `observed` (`route.final` when `row.action === FINAL_ACTION`, `row.rule` conditions when non-empty, or unconditional `row.action` when `row.rule === '' && row.action !== ''`); `unknown` when both `row.rule` and `row.action` are empty.
  - **Outbound**: `observed` (`row.chain[0]` when present, `routeOutboundOf(row.action)` when unambiguous without appended options, or explicit no-outbound terminal action for `reject`/`block`/`hijack-dns`); `unknown` otherwise.
  - **Server**: `observed` (`none` for `direct`, `block`, `reject`, `hijack-dns`, or leaf `row.chain.at(-1)` when proxy runtime metadata confirms it is not a group); `unknown` when `row.chain` is empty on a proxy route, ends at a proxy group tag, or `GET /api/clash/proxies` failed/is unavailable so group vs standalone server cannot be verified.
- **Three-way state separation**:
  - Rules distinguish loading (`isPending`), confirmed empty (parsed config with zero associated and zero unknown rules), and unavailable (`isLoadingError`, invalid JSONC, or duplicate keys).
  - Open connections distinguish loading (awaiting first SSE frame while daemon is reachable and core is not stopped), confirmed empty (fresh snapshot with zero matches, or device has no current IP), and unavailable (daemon unreachable, core stopped/failed, runtime `connections` source absent in `GET /api/status`, or stream stale beyond threshold).

### Device-scoped Simple Routes flow (`AC-122`)

- **Entry & URL state**: The expanded device row offers an **Add a rule for this device** link to `/config/simple?device=<mac-or-ip>&from=devices` (or explains that an IP address is required when `device.ip === ''`).
- **Form reuse**: `SimpleRoutesPage` opens `RuleCustomAddDialog` (`@features/Rule/RuleCustomAdd`) with `initialDevice` preselected, showing the `AC-62` dynamic-lease warning (`!device.static`), optional destination domain/IP (empty targets all traffic from that device when `planCustomRule` confirms safe insertion, or a specific site/address), outbound selector, and conflict/position preview.
- **Draft & return**: Staging writes only to `ConfigDocumentStore` (Apply stays separate, with the shared draft indicator and Apply bar visible throughout), clears the `device` dialog trigger on Simple Routes, and exposes a **Back to device** link to `/devices?device=<id>`. Cancelling when `from=devices` makes no draft edit and navigates back to `/devices?device=<id>` with the device row focused and expanded.

## Risks and trade-offs

Using `ConnectionStore` avoids N+1 Clash API lookups and keeps `Devices` consistent with `Connections`, at the trade-off that observed rules in the summary show core condition/action strings rather than verified `// comment` rule names (which require per-connection `RuleVerifier` calls). A rule targeting several devices or a range is associated as `'shared'` without being exclusive; inverted and unattributable `source_*` rules stay explicitly visible under `'unknown'` rather than being dropped or classified as matching.
