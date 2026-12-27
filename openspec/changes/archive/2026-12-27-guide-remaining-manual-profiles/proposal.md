# Proposal

## Why

[Issue #266](https://github.com/mderkach/metabox/issues/266) delivered a guided manual form only for VLESS with REALITY and XHTTP (`AC-135`, [ADR-0102](../../../docs/adr/ADR-0102-group-guided-node-profiles-in-the-shared-schema-renderer.md)) and split the remaining manual profiles into follow-up issues. Alongside Priority Batch 1 (`guide-common-manual-profiles` for Shadowsocks, Trojan, Hysteria2, WireGuard, `direct`, `mixed`, and remote rule sets), five approved profiles still fall back to minimal presets or expose tagged transport unions and protocol-restricted TLS blocks as raw JSON or ungrouped schema fields:

- **VMess outbound** ([#546](https://github.com/mderkach/metabox/issues/546)): operators with separate panel values must assemble `security`, legacy `alter_id`, `tls`, and `transport` (`ws`, `grpc`, `http`, `httpupgrade`) without the mapping that `vmess://` share-link import performs automatically.
- **Other VLESS outbound profiles** ([#545](https://github.com/mderkach/metabox/issues/545)): the existing VLESS override flattens REALITY fields and leaves non-XHTTP `transport` branches as raw JSON, without guiding certificate TLS over WebSocket, gRPC, or HTTPUpgrade, or `xtls-rprx-vision` over raw TCP, or preventing invalid `flow` + `transport` combinations that only fail at dial time.
- **TUIC outbound** ([#549](https://github.com/mderkach/metabox/issues/549)): Metabox has no `tuic://` share-link importer, and the generic schema form does not preset `tls.enabled: true`, enforce valid UUID formatting, disallow `tls.utls` / `tls.reality` (which `sing-quic` rejects), or highlight when QUIC relay overrides and `udp_relay_mode` vs `udp_over_stream` conflicts apply.
- **Naive outbound** ([#544](https://github.com/mderkach/metabox/issues/544)): NaiveProxy providers supply an address, credentials, and HTTP/2 vs QUIC choice, while the Cronet-backed outbound enforces `tls.enabled: true`, rejects most standard `OutboundTLSOptions` fields (`insecure`, `alpn`, `utls`, `reality`), and requires build tag `with_naive_outbound`, which is absent from the pinned OpenWrt `sing-box-extended` package.
- **TUN inbound** ([#552](https://github.com/mderkach/metabox/issues/552)): the generic Inbounds form lists dozens of platform fields without explaining that Metabox's managed OpenWrt LAN interception already uses `redirect` and `tproxy` ([ADR-0047](../../../docs/adr/ADR-0047-set-up-lan-interception-in-the-singbox-init-script.md), [#394](https://github.com/mderkach/metabox/issues/394)), which fields the user supplies in `config.json` versus what depends on Linux kernel modules and `nftables`, or that `auto_redirect` requires `auto_route`.

## What Changes

- Add guided manual add and edit profiles in **Routes → Editor → Outbounds** for:
  - **VMess** (`type: "vmess"`, [#546](https://github.com/mderkach/metabox/issues/546)): group connection and credentials (`tag`, `server`, `server_port`, `uuid`, `security` defaulting to `auto`, `alter_id` defaulting to `0` with a legacy non-AEAD (authenticated encryption with associated data) note), certificate TLS (`tls.server_name`, optional `tls.utls`), and transport selection (plain TCP, `ws`, `grpc`, `http`, `httpupgrade`) aligned with `vmess://` import mapping.
  - **Non-XHTTP VLESS profiles** (`type: "vless"`, [#545](https://github.com/mderkach/metabox/issues/545)): extend guided VLESS authoring alongside `AC-135` to cover raw TCP with `flow: "xtls-rprx-vision"` (with REALITY or certificate TLS) and certificate TLS (plus REALITY for gRPC) over `ws`, `grpc`, and `httpupgrade`, dynamically enforcing security requirements and forbidding `flow` with framing transports or enabled `multiplex`.
  - **TUIC v5** (`type: "tuic"`, [#549](https://github.com/mderkach/metabox/issues/549)): group `tag`, `server`, `server_port`, strict UUID `uuid`, `password`, required standard TLS (`tls.enabled: true`, `tls.server_name`, optional `tls.alpn`, rejecting `utls` and `reality`), and provider QUIC/UDP overrides (`congestion_control`, `udp_relay_mode`, `zero_rtt_handshake`) with `udp_relay_mode` vs `udp_over_stream` conflict recovery.
  - **Naive** (`type: "naive"`, [#544](https://github.com/mderkach/metabox/issues/544)): group `tag`, `server`, `server_port`, `username`, `password`, Cronet-compatible TLS (`tls.enabled: true`, `tls.server_name`, rejecting unsupported TLS options), and HTTP/2 vs QUIC settings (`quic`, `quic_congestion_control`, `insecure_concurrency`, plus advanced `extra_headers` and `udp_over_tcp`), surfacing the dynamic `with_naive_outbound` build-tag warning (`AC-47`) when absent from the device core binary without blocking draft authoring.
- Add a guided manual add and edit profile in **Routes → Editor → Inbounds** for **TUN** (`type: "tun"`, [#552](https://github.com/mderkach/metabox/issues/552)): state upfront how a `config.json` `tun` entry differs from Metabox's managed OpenWrt `redirect` + `tproxy` LAN interception, group interface addressing and stack settings (`tag`, `address`, `interface_name`, `mtu`, `stack` with `with_gvisor` option-gate awareness) separately from OS routing toggles (`auto_route`, `strict_route`, `auto_redirect`), explain kernel/firewall prerequisites (`kmod-tun`, `nftables`, mark conflicts), and enforce `auto_redirect` → `auto_route` and mutually exclusive filter constraints.
- Extend `tools/schemagen/fieldnotes.json` (rebuilt via `make schema`) for missing localized labels and variant-scoped transport/protocol field help, reuse the shared schema renderer for advanced options, and preserve untouched JSON with comments (JSONC) fields and comments across Form and JSON.

## Capabilities

### Modified Capabilities

- `config-editor`: add guided manual add and edit requirements for VMess and non-XHTTP VLESS outbounds (`AC-155`), TUIC and Naive outbounds (`AC-156`), and TUN inbounds (`AC-157`).

## Impact

- `apps/web/src/entities/Config/`: transport-variant and profile schema helpers on top of `@shared/api/generated`, preserving `isNodeRecognized` and `Config.build.ts` build-tag detection (`with_quic`, `with_utls`, `with_naive_outbound`, `with_gvisor`).
- `apps/web/src/features/Config/ConfigNodeForm/`, `apps/web/src/features/Config/ConfigNodeAdd/`, `apps/web/src/pages/Section/`: multi-profile guided add/edit selection in Outbounds and Inbounds, dependent cross-field validation and focus recovery, variant-scoped field catalog lookup (`transport` variants `ws`, `grpc`, `http`, `httpupgrade`, `xhttp`), and English and Russian slice dictionaries.
- `tools/schemagen/fieldnotes.json` and generated catalog artifacts (`apps/web/src/shared/api/fieldMetadata.generated.ts`, `apps/metaboxd/internal/mcp/fields.generated.go`) via `make schema`.
- `apps/web/e2e/`, Vitest unit and component tests, and `docs/Verification.md` traceability rows (added during implementation). No daemon REST API or OpenWrt Unified Configuration Interface (UCI) contract changes.

## Out of scope

- Priority Batch 1 guided manual profiles ([#548](https://github.com/mderkach/metabox/issues/548) Shadowsocks, [#547](https://github.com/mderkach/metabox/issues/547) Trojan, [#543](https://github.com/mderkach/metabox/issues/543) Hysteria2, [#550](https://github.com/mderkach/metabox/issues/550) WireGuard, [#551](https://github.com/mderkach/metabox/issues/551) `direct` outbound, [#553](https://github.com/mderkach/metabox/issues/553) `mixed` inbound, [#554](https://github.com/mderkach/metabox/issues/554) remote rule sets), tracked in `guide-common-manual-profiles` (`AC-152`..`AC-154`).
- VLESS with REALITY and XHTTP guided setup (`AC-135`, already delivered in [#266](https://github.com/mderkach/metabox/issues/266)) and XHTTP share-link padding initialization ([#555](https://github.com/mderkach/metabox/issues/555)).
- Client share-link parsing for `tuic://` or `naive+https://` / `naive+quic://`, and server creation or management in **Routes → Simple** or **Proxies**.
- Changing Metabox's managed OpenWrt dataplane (`redirect` + `tproxy` in `/etc/init.d/metabox-singbox` and Settings, [ADR-0047](../../../docs/adr/ADR-0047-set-up-lan-interception-in-the-singbox-init-script.md), [#394](https://github.com/mderkach/metabox/issues/394)), installing OpenWrt kernel packages (`kmod-tun`) from the panel, or building inbound proxy entry servers with generated client links and WAN firewall rules ([`openspec/changes/entry-servers/proposal.md`](../entry-servers/proposal.md)).
- Enabling `with_naive_outbound` or bundling `libcronet.so` in the external `sing-box-extended` OpenWrt package ([`docs/Maintaining.md`](../../../docs/Maintaining.md#sing-box-extended-updates)).

## Open questions

None.
