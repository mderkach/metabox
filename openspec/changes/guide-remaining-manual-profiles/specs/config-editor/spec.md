# Config Editor Spec Delta

## ADDED Requirements

### Requirement: AC-155 VMess and non-XHTTP VLESS outbounds can be entered from provider settings

The Outbounds editor SHALL offer guided manual add and edit forms for recognized VMess outbounds and for VLESS outbounds using Vision over TCP or TLS with WebSocket, gRPC, or HTTPUpgrade. Each form SHALL group connection, security, and transport fields, enforce security and flow-versus-transport constraints before staging, expose advanced fields from the shared catalog, and preserve the shared JSON draft (UX-1, UX-3).

#### Scenario: Add a VMess server with TLS and WebSocket from provider settings

- **GIVEN** a provider supplied a VMess server address, port, user UUID, TLS server name, and WebSocket path and HTTP Host header
- **WHEN** the user selects the guided VMess profile, enters those values with a unique node name, leaves encryption on `auto` and legacy `alter_id` at `0`, and adds the node
- **THEN** the draft contains one VMess outbound with those endpoint, UUID, TLS, and WebSocket `path` and `headers.Host` settings
- **AND** default `auto` encryption and zero `alter_id` stay omitted so the staged JSON matches the minimal `vmess://` import shape while the form explains that positive `alter_id` is only for legacy servers without authenticated encryption with associated data (AEAD)

#### Scenario: Switch VLESS security and transport profiles

- **GIVEN** the user opens guided VLESS manual creation in the Outbounds editor
- **WHEN** the user switches between raw TCP with `xtls-rprx-vision` and certificate TLS with WebSocket, gRPC, or HTTPUpgrade
- **THEN** REALITY security requires `tls.server_name`, `tls.reality.public_key`, and enabled `tls.utls`, whereas certificate TLS hides REALITY keys, keeps `tls.utls` optional, and exposes `tls.server_name`
- **AND** selecting WebSocket, gRPC, or HTTPUpgrade exposes the transport's own fields (`path` and `headers.Host` for WebSocket, `service_name` for gRPC, `host` and `path` for HTTPUpgrade) with transport-scoped catalog help

#### Scenario: Reject VLESS Vision flow combined with a framing transport or multiplex

- **GIVEN** the user entered VLESS endpoint credentials and selected `xtls-rprx-vision`
- **WHEN** the user also selects a framing transport (`ws`, `grpc`, `http`, `httpupgrade`, or `xhttp`) or enables `multiplex` and attempts to stage or save the node
- **THEN** the panel keeps all entered values, identifies the incompatibility between Vision flow and framing transports or multiplexing, and focuses the conflicting control with concrete recovery choices
- **AND** the node is staged only after the user clears `flow` or switches back to raw TCP without multiplexing

#### Scenario: Preserve existing VMess and VLESS fields and comments across Form and JSON

- **GIVEN** a recognized VMess or VLESS outbound in the draft with JSON comments, explicit advanced dial or TLS fields, and either a positive legacy VMess `alter_id` or WebSocket early-data settings
- **WHEN** the user updates the port in Form, removes an optional transport Host field in JSON, and returns to Form
- **THEN** both views reflect the updated port and cleared Host while keeping untouched advanced fields, positive `alter_id`, and JSON comments intact
- **AND** unrecognized VMess or VLESS objects remain editable in the JSON editor

### Requirement: AC-156 TUIC and Naive outbounds can be entered from provider settings

The Outbounds editor SHALL offer guided manual add and edit forms for recognized TUIC and Naive outbounds. Each form SHALL group connection, credential, required TLS, and protocol transport settings, reject TLS or relay options that the protocol runtime forbids, show the binary build warning when Naive is absent from the core build, and preserve the shared JSON draft (UX-1, UX-3).

#### Scenario: Add a TUIC v5 server with required TLS and optional QUIC overrides

- **GIVEN** a provider supplied a TUIC v5 server address, port, user UUID, password, TLS server name, Application-Layer Protocol Negotiation (ALPN) list, and `bbr` congestion control
- **WHEN** the user selects the guided TUIC profile, enters those values with a unique node name, and stages the node
- **THEN** the draft contains one TUIC outbound with `tls.enabled` set to `true`, the validated UUID and password, TLS server name and ALPN, and `congestion_control` set to `bbr`
- **AND** omitted optional relay fields use the core defaults (`native` UDP relay and disabled zero-round-trip time (0-RTT) handshake)

#### Scenario: Reject unsupported TLS or conflicting UDP relay options on TUIC

- **GIVEN** the user is adding or editing a guided TUIC outbound
- **WHEN** the user enters a malformed UUID, enables `tls.utls` or `tls.reality`, or sets `udp_relay_mode` while `udp_over_stream` is enabled
- **THEN** the panel keeps all entered values, reveals and focuses the first invalid control, and explains which option must be corrected or turned off
- **AND** the node is written only after the invalid UUID, unsupported TLS mode, or UDP relay conflict is resolved

#### Scenario: Author a Naive server with Cronet TLS constraints and build-tag warning

- **GIVEN** the connected router binary reports build tags without `with_naive_outbound` and the user has NaiveProxy address, port, username, password, TLS server name, and QUIC preference
- **WHEN** the user selects the guided Naive profile, enters those settings, and stages the node
- **THEN** the form displays the dynamic build-tag warning naming `with_naive_outbound` and that the current binary will reject the config on start, while still allowing the user to stage the Naive outbound with `tls.enabled` set to `true`
- **AND** if the user attempts to enable TLS options rejected by Naive (`insecure`, `alpn`, `utls`, or `reality`), the form blocks staging and focuses the unsupported option with an explanation

#### Scenario: Preserve existing TUIC and Naive fields and comments across Form and JSON

- **GIVEN** a recognized TUIC or Naive outbound with JSON comments and advanced settings such as TUIC `heartbeat` or Naive `extra_headers` and `udp_over_tcp`
- **WHEN** the user edits credentials or server port in Form and toggles an optional field in JSON
- **THEN** both Form and JSON show the updated values while preserving all untouched fields and comments

### Requirement: AC-157 A TUN inbound can be configured with interception and platform guidance

The Inbounds editor SHALL offer a guided manual add and edit form for recognized TUN inbounds that distinguishes a config TUN entry from Metabox's managed OpenWrt redirect and tproxy interception. The form SHALL group interface addressing, stack, and OS routing options, explain kernel and firewall prerequisites, enforce dependent routing rules, and preserve the shared JSON draft (UX-1, UX-3).

#### Scenario: Add a TUN inbound with explicit distinction from managed OpenWrt interception

- **GIVEN** the user opens manual creation for a TUN inbound in the Inbounds editor
- **WHEN** the user reads the profile guidance, supplies a unique tag, Classless Inter-Domain Routing (CIDR) `address`, `stack`, and routing toggles, and stages the inbound
- **THEN** the form clearly states before staging that a `tun` entry in `config.json` is separate from Metabox's managed OpenWrt LAN interception (`redirect` and `tproxy` in Settings) and warns about route and firewall mark conflicts when both run in the root namespace
- **AND** field help distinguishes user-supplied `config.json` addressing (`address`, optional `interface_name` and `mtu`, `stack`) from OS and kernel prerequisites (`kmod-tun`, Linux policy routing for `auto_route`, `nftables` for `auto_redirect`, and `with_gvisor` when `stack` is `mixed` or `gvisor`)

#### Scenario: Reject TUN auto_redirect without auto_route or conflicting route filters

- **GIVEN** the user is adding or editing a guided TUN inbound
- **WHEN** the user enables `auto_redirect` while `auto_route` is disabled, or populates both `include_interface` and `exclude_interface` or both `include_mac_address` and `exclude_mac_address`
- **THEN** the panel keeps all entered values, reveals and focuses the conflicting control, and states how to resolve the dependency
- **AND** staging or saving proceeds only after `auto_route` is enabled (or `auto_redirect` turned off) and at most one side of each include/exclude filter pair is set

#### Scenario: Preserve existing TUN inbound settings and comments across Form and JSON

- **GIVEN** a recognized TUN inbound with JSON comments, custom `route_address` or `netns` fields, and `stack` set to `mixed`
- **WHEN** the user changes `mtu` in Form, edits `address` in JSON, and views the inbound against a binary with or without `with_gvisor`
- **THEN** Form and JSON preserve all untouched TUN fields and comments, and the `with_gvisor` option warning appears dynamically only when the binary lacks `with_gvisor`
