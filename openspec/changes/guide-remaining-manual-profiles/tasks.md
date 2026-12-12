# Tasks

Start after the owner approves the proposal and design brief.

## 1. Field catalog and multi-profile schema foundation

- [ ] 1.1 Update `tools/schemagen/fieldnotes.json` with English and Russian labels and variant-scoped descriptions for VMess (`security`, `alter_id`), V2Ray transports (`ws`, `grpc`, `http`, `httpupgrade`), TUIC (`congestion_control`, `udp_relay_mode`, `zero_rtt_handshake`), Naive (`quic`, `quic_congestion_control`, `insecure_concurrency`, `udp_over_tcp`, `extra_headers`), and TUN (`address`, `interface_name`, `mtu`, `stack`, `auto_route`, `strict_route`, `auto_redirect`), supporting `AC-155`, `AC-156`, and `AC-157`. Rebuild catalog artifacts and verify with `make schema && make test-schemagen`.
- [ ] 1.2 Generalize `ConfigNodeForm.labels.ts` to resolve `transport:<variant>:<path>` across all `V2RayTransportOptionsSchema` variants and extend `SectionPanelBody`, `SectionPanelGuidedAdd`, and `ConfigNodeForm` to dispatch multiple guided profiles in Outbounds and Inbounds while keeping `AC-135` intact, supporting `AC-155`, `AC-156`, and `AC-157`. Verify unit coverage with `pnpm --filter web test --maxWorkers=1 ConfigNodeForm`.

## 2. Guided VMess and non-XHTTP VLESS profiles

- [ ] 2.1 Implement `AC-155` guided add and edit for VMess (`#546`) with connection, `security` (`auto` default omitted on creation), `alter_id` (`0` default omitted with legacy non-AEAD (authenticated encryption with associated data) help), certificate `tls`, and `transport` (`tcp`, `ws`, `grpc`, `http`, `httpupgrade`) parity against `parseVmess`, plus Form ↔ JSON with comments (JSONC) comment-preserving edits. Add unit tests comparing staged JSON with `vmess://` import and verify with `pnpm --filter web test --maxWorkers=1 ConfigNodeForm ConfigNodeAdd`.
- [ ] 2.2 Implement `AC-155` guided add and edit for non-XHTTP VLESS (`#545`) covering raw TCP with `xtls-rprx-vision` (REALITY or certificate TLS) and TLS/REALITY over `ws`, `grpc`, and `httpupgrade`, enforcing REALITY vs certificate TLS field rules and rejecting `flow` combined with a framing `transport` or enabled `multiplex` with focused error recovery. Add end-to-end (e2e) coverage in `apps/web/e2e/manualVmessVless.e2e.test.ts`, check minimum VMess and VLESS fixtures with the pinned `sing-box check -c <fixture>` on a disposable bench, add `AC-155` rows to `docs/Verification.md`, and verify with `pnpm --filter web test:e2e --project=chromium --workers=1 manualVmessVless.e2e.test.ts && make trace-check`.

## 3. Guided TUIC and Naive outbound profiles

- [ ] 3.1 Implement `AC-156` guided add and edit for TUIC v5 (`#549`) with `server`, `server_port`, strict UUID `uuid`, `password`, preset `tls.enabled: true` (`server_name`, `alpn`), and QUIC/UDP overrides (`congestion_control`, `udp_relay_mode`, `zero_rtt_handshake`), rejecting `tls.utls`, `tls.reality`, and `udp_relay_mode` + `udp_over_stream` conflicts with focused recovery. Verify unit tests and a minimum TUIC fixture via `pnpm --filter web test --maxWorkers=1 ConfigNodeForm` and `sing-box check -c <fixture>` on a disposable bench.
- [ ] 3.2 Implement `AC-156` guided add and edit for Naive (`#544`) with `server`, `server_port`, `username`, `password`, preset `tls.enabled: true` (`server_name`), Cronet TLS whitelist validation (rejecting `insecure`, `alpn`, `utls`, `reality`, and other unsupported TLS options), `quic` / `quic_congestion_control` / `insecure_concurrency`, and the non-blocking `with_naive_outbound` build-tag warning banner (`AC-47`). Add e2e scenarios (including `with_naive_outbound` absent vs present and Form ↔ JSONC round-trips) in `apps/web/e2e/manualTuicNaive.e2e.test.ts`, add `AC-156` rows to `docs/Verification.md`, and verify with `pnpm --filter web test:e2e --project=chromium --workers=1 manualTuicNaive.e2e.test.ts && make trace-check`.

## 4. Guided TUN inbound profile

- [ ] 4.1 Implement `AC-157` guided add and edit for `tun` in **Routes → Editor → Inbounds** (`#552`) with the upfront callout distinguishing a `config.json` `tun` inbound from Metabox's managed OpenWrt `redirect` + `tproxy` interception, grouped interface addressing (`tag`, CIDR `address`, `interface_name`, `mtu`, `stack` with dynamic `with_gvisor` option warning) and OS routing controls (`auto_route`, `strict_route`, `auto_redirect`), OS/kernel field help (`kmod-tun`, `nftables`, mark conflicts), and dependent validation (`auto_redirect` requires `auto_route`; mutually exclusive `include_interface`/`exclude_interface` and `include_mac_address`/`exclude_mac_address`). Add unit and e2e coverage in `apps/web/e2e/manualTunInbound.e2e.test.ts`, verify a minimum TUN fixture with `sing-box check -c <fixture>` on a disposable bench, add `AC-157` rows to `docs/Verification.md`, and verify with `pnpm --filter web test:e2e --project=chromium --workers=1 manualTunInbound.e2e.test.ts && make trace-check`.

## 5. Cross-profile UI workflow verification and documentation

- [ ] 5.1 Verify `AC-155`, `AC-156`, and `AC-157` through [`apps/web/docs/guides/Design.md#ui-workflow`](../../../apps/web/docs/guides/Design.md#ui-workflow): run `pnpm --filter web check:design`, `pnpm --filter web lint:css`, `pnpm lint`, and `pnpm --filter web build`; stress-test long tags, hostnames, UUIDs, and CIDR lists with `break-ui` on the mock stand at 1440 px, 375 px, 320 px, and 200% text resize in English and Russian across dark and light themes with keyboard focus checks; run an independent `impeccable critique` at desktop and 375 px and record manual verification rows in `docs/Verification.md`.
- [ ] 5.2 Update English and Russian user documentation (`README.md`, `README.ru.md`) for the guided VMess, VLESS, TUIC, Naive, and TUN manual setup forms (`AC-155`, `AC-156`, `AC-157`), and update the derived Russian specification (`apps/docs/ru/specs/config-editor.md`) whenever `config-editor` is published in the translated spec set. Verify with `pnpm format:check && pnpm spec:check && make docs-check && make trace-check`.

## Workflow follow-up

- Archive `guide-remaining-manual-profiles` in the final pull request after all tasks pass and `make trace-check` reports zero errors on `AC-155`..`AC-157`.
