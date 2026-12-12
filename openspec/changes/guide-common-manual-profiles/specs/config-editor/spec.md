# Config Editor Spec Delta

## ADDED Requirements

### Requirement: AC-152 Common outbounds can be entered from separate settings

The Outbounds editor SHALL offer guided manual add and edit forms for recognized Shadowsocks, Trojan TLS, Hysteria2, and direct outbounds. Each form SHALL group essential fields, validate dependent credentials and protocol options before staging, expose remaining options in the schema editor, and preserve the live JSON draft (UX-1, UX-3, UX-5).

#### Scenario: Add a Shadowsocks server and validate cipher key format

- **GIVEN** the provider supplied a Shadowsocks address, port, encryption `method`, and `password`
- **WHEN** the user selects the Shadowsocks guided profile, enters a `2022-blake3-*` method with a key that is not a valid base64 pre-shared key of the required byte length, and attempts to add the node
- **THEN** the form keeps all entered values, highlights `password`, and explains the required base64 key length versus classic cipher passwords
- **WHEN** the user enters a valid key for that method (or a classic cipher password) and a unique `tag`, and submits
- **THEN** the draft contains one `shadowsocks` outbound with those values and exposes SIP003 `plugin` and `plugin_opts` with usage guidance under advanced settings

#### Scenario: Add a Trojan server with ordinary TLS

- **GIVEN** the provider supplied a Trojan server address, port, and password, with an optional separate TLS server name or transport
- **WHEN** the user selects the Trojan guided profile, supplies `tag`, `server`, `server_port`, and `password`, and adds the node
- **THEN** the draft contains one `trojan` outbound with `tls.enabled: true` and those connection values
- **AND** contextual guidance explains when `tls.server_name` or `transport` overrides are needed, keeping both reachable without editing raw JSON

#### Scenario: Add a Hysteria2 server with obfuscation, port hopping, and bandwidth hints

- **GIVEN** the provider supplied Hysteria2 server details, TLS settings, optional Salamander obfuscation, and optional bandwidth limits
- **WHEN** the user enables `obfs` (`type: "salamander"`) without `obfs.password` or sets both `server_port` and `server_ports` and attempts to add the node
- **THEN** the form keeps entered values, focuses the conflicting or missing control, and prevents staging until corrected
- **WHEN** the user supplies a valid `server_port` or `server_ports`, `password`, and any required `obfs.password`, and submits
- **THEN** the draft contains one `hysteria2` outbound with `tls.enabled: true` and matching bandwidth or TLS fields consistent with Hysteria2 share-link import

#### Scenario: Add a direct outbound from minimal settings

- **GIVEN** the user wants a direct outbound in `Routes → Editor → Outbounds`
- **WHEN** the user selects the direct guided profile, enters a unique `tag`, and adds the node
- **THEN** the draft contains `{ "type": "direct", "tag": "<tag>" }` with no unrequested dial keys
- **AND** optional dial settings remain grouped under advanced settings while unsupported `detour` and unset deprecated override fields stay excluded

#### Scenario: Edit guided outbounds across Form and JSON without data loss

- **GIVEN** recognized `shadowsocks`, `trojan`, `hysteria2`, and `direct` outbounds containing advanced TLS, transport, multiplex, plugin, or dial fields and JSON comments
- **WHEN** the user edits a guided field in Form, modifies or removes an advanced field in JSON, and returns to Form
- **THEN** both views reflect the updated values and keep all untouched fields and comments intact
- **AND** non-matching variants (such as Trojan with REALITY, Hysteria2 with `realm`, or unrecognized nodes) continue opening in their existing form or JSON editor

### Requirement: AC-153 A single-peer WireGuard endpoint and a local mixed listener have guided forms

The Endpoints editor SHALL offer a guided manual add and edit form for recognized WireGuard endpoints, and the Inbounds editor SHALL offer a guided manual add and edit form for recognized mixed HTTP/SOCKS listeners. Both forms SHALL group essential fields, expose advanced options in the schema editor, and preserve the live JSON draft (UX-1, UX-3, UX-5).

#### Scenario: Add a single-peer WireGuard endpoint

- **GIVEN** the provider supplied local WireGuard interface prefixes, a private key, and one peer's endpoint address, port, public key, allowed IP prefixes, and optional pre-shared key
- **WHEN** the user selects the WireGuard guided profile in `Routes → Editor → Endpoints`, enters those values with a unique `tag`, and adds the endpoint
- **THEN** the form groups local interface settings (`address`, `private_key`, optional `mtu`) separately from primary peer settings (`peers[0]`) and validates base64 keys and CIDR prefixes before staging
- **AND** the draft contains one `wireguard` endpoint in `endpoints` with `peers` initialized to that single peer

#### Scenario: Edit a multi-peer WireGuard endpoint without losing additional peers

- **GIVEN** an existing `wireguard` endpoint in `endpoints` with two or more entries in `peers`, Amnezia or dial options, and JSON comments
- **WHEN** the user opens the endpoint in Form and edits `mtu` or a `peers[0]` setting
- **THEN** the form indicates that additional peers exist, patches only the edited leaf in `endpoints`, and preserves `peers[1..]`, advanced options, and comments

#### Scenario: Add and edit a mixed HTTP and SOCKS listener

- **GIVEN** the user opens `Routes → Editor → Inbounds` to create or edit a `mixed` inbound
- **WHEN** the user stages a listener with `tag`, `listen`, and `listen_port`, optionally adding client accounts in `users`
- **THEN** the form explains loopback versus LAN bind exposure and when `users` authentication is needed for clients on other devices
- **AND** the schema and form accept lowercase `username` and `password` account keys while tolerating legacy capitalized `Username` and `Password` keys and preserving advanced inbound fields and comments across Form and JSON
