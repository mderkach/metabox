# Proposal

## Why

Following the first guided profile in [#266](https://github.com/mderkach/metabox/issues/266), users who receive individual connection settings or author core listener and list entries by hand still hit ungrouped type templates or minor round-trip gaps on the highest-usage configurations:

- [#548](https://github.com/mderkach/metabox/issues/548): Shadowsocks outbounds expose cipher `method`, credential `password`, and Shadowsocks Improvement Proposal 003 (SIP003) `plugin` fields alongside dial options without explaining 2022 authenticated encryption with associated data (AEAD) key requirements versus classic passwords.
- [#547](https://github.com/mderkach/metabox/issues/547): Trojan outbounds with ordinary TLS insert a bare `{ type, tag }` node without enabling TLS or grouping server, password, and Server Name Indication (SNI) / transport overrides.
- [#543](https://github.com/mderkach/metabox/issues/543): Hysteria2 outbounds insert a bare `{ type, tag }` node without required `tls.enabled: true`, port-hopping (`server_ports`) guidance, conditional `obfs` password checks, or bandwidth hints matching share-link import.
- [#550](https://github.com/mderkach/metabox/issues/550): WireGuard endpoints (`endpoints`, `type: "wireguard"`) serialize `peers` as a raw JSON array in the generic schema form, leaving no guided single-peer setup for local interface addressing and peer credentials.
- [#551](https://github.com/mderkach/metabox/issues/551): Direct outbounds open all dial options at equal weight instead of showing that a unique `tag` is sufficient for a standard direct outbound while keeping dial overrides in advanced settings.
- [#553](https://github.com/mderkach/metabox/issues/553): Mixed HTTP/SOCKS inbounds (`inbounds`, `type: "mixed"`) do not group bind address and port or explain local area network (LAN) exposure and client account (`users`) authentication, and the reflected `auth.User` schema currently expects capitalized `Username` / `Password` keys instead of lowercase `username` / `password`.
- [#554](https://github.com/mderkach/metabox/issues/554): The remote rule-set manual form (`route.rule_set`, `type: "remote"`) collapses configured extra options on edit, shows a generic schema message instead of specific URL errors on edit, hides `http_client` download routing and `initial_path` from the form, and needs explicit format round-trip behavior for `.srs`, `.json`, and extensionless URLs.

Grouping this Priority Batch 1 into one coordinated OpenSpec change avoids conflicting parallel edits across `tools/schemagen/fieldnotes.json`, `tools/schemagen/overrides.go`, the shared guided node renderer ([ADR-0102](../../../docs/adr/ADR-0102-group-guided-node-profiles-in-the-shared-schema-renderer.md)), and `openspec/specs/config-editor/spec.md`.

## What Changes

- Add guided manual add and edit profiles in `Routes → Editor → Outbounds` for Shadowsocks (`#548`), Trojan with ordinary TLS (`#547`), Hysteria2 (`#543`), and `direct` (`#551`), reusing the shared field catalog ([ADR-0101](../../../docs/adr/ADR-0101-generate-one-config-field-catalog-for-the-panel-and-mcp.md)) and preserving all advanced fields and JSON with comments (JSONC) across Form and JSON.
- Extend guided manual add and edit in `Routes → Editor → Endpoints` for single-peer WireGuard (`#550`, preserving `peers[1..]` and advanced options) and in `Routes → Editor → Inbounds` for `mixed` HTTP/SOCKS listeners (`#553`, aligning `users` schema keys with lowercase `username` / `password` while accepting legacy capitalized keys).
- Close the five manual-authoring gaps in the remote rule-set add and edit forms (`#554`): specific URL validation messages in edit, auto-expanding extra settings when configured, form controls for `http_client` download outbound and `initial_path` with conflict protection against legacy `download_detour`, deterministic `.srs` / `.json` `format` derivation and preservation, and unchanged catalog and `experimental.cache_file` warning flows.

## Capabilities

### New Capabilities

None.

### Modified Capabilities

- `config-editor`: adds guided manual add, validation, and lossless Form / JSON editing requirements for common outbounds (`shadowsocks`, `trojan`, `hysteria2`, `direct`), single-peer `wireguard` endpoints, and `mixed` inbounds (`AC-152`, `AC-153`).
- `rule-sets`: adds manual remote rule-set add and edit requirements covering specific URL errors, auto-expanded configured options, download outbound (`http_client`) and `initial_path` fields, and `format` round-trip rules (`AC-154`).

## Impact

- Schema generator and field catalog: `tools/schemagen/fieldnotes.json`, `tools/schemagen/overrides.go`, `apps/web/src/shared/api/generated.ts`, `apps/web/src/shared/api/fieldMetadata.generated.ts`, and `apps/metaboxd/internal/mcp/fields.generated.go`.
- Section add and node form slices: `apps/web/src/pages/Section/`, `apps/web/src/entities/Config/`, `apps/web/src/features/Config/ConfigNodeAdd/`, and `apps/web/src/features/Config/ConfigNodeForm/`.
- Remote rule-set form slice: `apps/web/src/features/RuleSet/RuleSetRemoteForm/`.
- Mock-stand browser tests, unit tests, `docs/Verification.md`, bilingual user documentation, and derived Russian specification pages (`apps/docs/ru/specs/config-editor.md`, `apps/docs/ru/specs/rule-sets.md`).

## Out of scope

- Priority Batch 2 of guided manual node profiles: [#546](https://github.com/mderkach/metabox/issues/546) (VMess outbound), [#545](https://github.com/mderkach/metabox/issues/545) (other VLESS security and transport combinations), [#549](https://github.com/mderkach/metabox/issues/549) (TUIC outbound), [#544](https://github.com/mderkach/metabox/issues/544) (Naive outbound), and [#552](https://github.com/mderkach/metabox/issues/552) (TUN inbound). Those profiles follow in a separate Batch 2 proposal after Batch 1 lands.
- Actionable jump links from deprecated field help to replacement settings, tracked in [#541](https://github.com/mderkach/metabox/issues/541).
- Share-link parser changes and XHTTP share-link padding defaults, tracked in [#555](https://github.com/mderkach/metabox/issues/555), and server management in `Routes → Simple` or `Proxies`.
- Entry-server WAN firewall automation and client share-link generation (`openspec/changes/entry-servers/`).
- Overall novice redesign acceptance ([#395](https://github.com/mderkach/metabox/issues/395)) and target-router performance measurements ([#243](https://github.com/mderkach/metabox/issues/243)).

## Open questions

None.
