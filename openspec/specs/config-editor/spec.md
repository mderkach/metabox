# Config Editor Specification

## Purpose

Loading a handwritten sing-box config, editing it in forms without losing or reordering anything, and showing what the panel does not recognize or the build does not support.

## Requirements

### Requirement: AC-1 A handwritten config loads without errors

A handwritten `config.json` from a real router SHALL load, parse and be shown in the UI without errors.

#### Scenario: Every corpus config parses

- **GIVEN** a config from the test corpus of handwritten router configs: with comments, tabs, CRLF, unknown sections
- **WHEN** the panel parses it
- **THEN** there are no parse issues

#### Scenario: A corpus config is accepted by the schema as a whole

- **GIVEN** a handwritten config from the test corpus without deliberately unknown fields
- **WHEN** the panel parses it
- **THEN** no node is reported as unknown to the schema

#### Scenario: A corpus config opens in the node form

- **GIVEN** a handwritten config from the test corpus loaded into the panel
- **WHEN** one of its outbounds is opened in the node form
- **THEN** the form shows the node without errors

### Requirement: AC-2 An edit changes only its own place in the file

After loading a foreign config, changing one field and saving, the diff against the original file SHALL contain only that change — nothing is lost or arbitrarily reordered. The only allowed difference beyond the user's edits is the `experimental.clash_api` section, added under AC-31 and shown explicitly. A `service` section of type `api` does not fall under this exception: under AC-33 it appears only on an explicit user action.

#### Scenario: An edit of an existing field is one line

- **GIVEN** a config from the device
- **WHEN** an existing field is changed
- **THEN** exactly one line of the text differs

#### Scenario: Keys are not reordered

- **GIVEN** a config whose sections are in an order different from the schema
- **WHEN** a field is changed
- **THEN** the section order in the text stays as it was

#### Scenario: Apply sends the edited text

- **GIVEN** a draft with an edit
- **WHEN** Apply is sent
- **THEN** the daemon receives the draft text, not a config rebuilt from the parsed model

#### Scenario: The added clash_api section is the only other difference

- **GIVEN** a config without `experimental.clash_api`
- **WHEN** it is applied
- **THEN** the only difference beyond the user's edits is the added `experimental.clash_api` section, and the panel shows the addition

### Requirement: AC-3 Unrecognized constructs survive and are marked

Constructs not recognized by the model SHALL be preserved on round-trip and marked in the UI as unrecognized.

#### Scenario: Unknown nodes survive a neighbouring edit

- **GIVEN** a config with a vendor section, an unknown option and an unknown matcher
- **WHEN** a neighbouring field is edited
- **THEN** the unknown section, option and matcher are in the text as before

#### Scenario: A section outside the schema is kept by the parser

- **GIVEN** a config with a top-level section the schema does not know
- **WHEN** the panel parses it
- **THEN** there are no issues and the section is in the parsed config as it was

#### Scenario: Unknown fields are named one by one

- **GIVEN** a config with fields the schema does not know
- **WHEN** the panel parses it
- **THEN** each unknown field is listed with the path of its node

#### Scenario: A node with an unknown field is marked in the UI

- **GIVEN** an outbound with a field the schema does not know
- **WHEN** it is opened
- **THEN** it is marked as not recognized by the panel

### Requirement: AC-4 Invalid values are shown before Apply

Invalid values SHALL be highlighted in the UI before an apply attempt, with the node and the reason.

#### Scenario: The parser names the node, the reason and the line

- **GIVEN** a file with comments and a value of the wrong type
- **WHEN** the panel parses it
- **THEN** the issue names the node, the reason and the line

#### Scenario: The form names an invalid field

- **GIVEN** a node form
- **WHEN** a port above 65535 is typed
- **THEN** the field names the error and the value is not written

#### Scenario: An issue leads to the node in the text

- **GIVEN** a schema issue with a position in the raw editor
- **WHEN** the issue is pressed
- **THEN** the cursor goes to the node in the text

#### Scenario: Apply is held on a text that does not parse

- **GIVEN** a draft whose text does not parse
- **WHEN** Apply is attempted
- **THEN** nothing is sent and the Apply bar names the line to fix

### Requirement: AC-5 Every inbound and outbound type has a renderer

Each inbound/outbound type from the fork checklist SHALL have either a manual form or an auto-generated renderer — there are no nodes without a renderer.

#### Scenario: The auto-generated renderer covers every type

- **GIVEN** every inbound and outbound type of the schema
- **WHEN** the auto-generated renderer builds the field list of the type
- **THEN** the list is not empty

#### Scenario: Every inbound and outbound type opens as a form

- **GIVEN** every inbound and outbound type
- **WHEN** a node of the type is opened in the node form
- **THEN** the form renders without exceptions

### Requirement: AC-47 Types outside the build are marked

A node type missing from the sing-box build on the device SHALL be shown by the panel with a warning: it does not prevent building such a config, but names the consequence — the binary will refuse to start. The build composition is taken from the binary itself, not hardcoded in the panel as a list.

#### Scenario: A type outside the build is marked

- **GIVEN** a node type whose build tag is not in the binary
- **WHEN** the type list is built
- **THEN** the type is marked, and a type that needs no build tag is not

### Requirement: AC-111 The server add form reports omitted VLESS link parameters

For a valid VLESS server link, the add form SHALL show the decoded names of parameters whose settings the importer omits before the user adds the server. Each name appears once. The warning exposes no parameter values and allows the user to add the mapped fields to the draft (UX-3 and UX-8).

#### Scenario: A server link imports with an omission warning

- **GIVEN** a valid VLESS REALITY link with `spx`, another unrecognized parameter, and a supported `sni`
- **WHEN** the user pastes the link and adds the server
- **THEN** the form names only the omitted parameters before the add action
- **AND** the draft includes the server with its mapped server name and without the omitted parameters

#### Scenario: The warning follows the current link

- **GIVEN** a link with repeated and percent-encoded instances of an omitted parameter name
- **WHEN** the user pastes it and then replaces it with a valid link that has no omitted parameters
- **THEN** the form initially shows the decoded name once and clears the warning after the replacement

#### Scenario: Invalid links retain their existing guidance

- **GIVEN** the form shows a warning for a valid VLESS link
- **WHEN** the user replaces it with an invalid server link or an HTTP or HTTPS subscription link and submits
- **THEN** the warning clears and the form shows the corresponding validation error or subscription guidance

#### Scenario: A supported explicit hybrid key share setting is kept

- **GIVEN** a valid VLESS REALITY link with an explicit boolean hybrid key share setting and a schema that supports it
- **WHEN** the user adds the server
- **THEN** the draft contains the boolean value and the warning omits that parameter name

### Requirement: AC-112 The editor exposes the REALITY hybrid key share setting

The editor SHALL expose the hybrid key share setting for an editable VLESS REALITY outbound when the core schema supports it. Changing the setting updates the draft through the normal edit and Apply flow.

#### Scenario: An existing REALITY outbound gains the setting

- **GIVEN** a VLESS REALITY outbound in the applied config with no hybrid key share setting
- **WHEN** the operator opens its form and enables the setting
- **THEN** the setting is visible among the REALITY settings and the draft contains true at the corresponding field
- **AND** existing node fields and the applied config retain their values until Apply

#### Scenario: The setting is limited to eligible outbounds

- **GIVEN** a non-REALITY VLESS outbound or a core schema without the setting
- **WHEN** the operator opens that outbound form
- **THEN** the form does not offer the hybrid key share setting as a REALITY setting

### Requirement: AC-133 Config fields have readable names and accessible help

The panel SHALL show concise, readable names for configuration options and put explanatory details in contextual help. When exposing an option’s JSON key, the panel SHALL put it in a labeled row inside contextual help, below the title and above any description. The help SHALL remain available for key-only options. Descriptions SHALL use the interface language with English as the fallback.

#### Scenario: A described field has help at its label

- **GIVEN** a field with a localized name and description
- **WHEN** the operator opens the form and activates help by pointer, touch or keyboard
- **THEN** the form shows the readable field name and help opens next to the trigger
- **AND** the exact key appears inside the help under its title, followed by the localized description
- **AND** Escape closes help and returns focus to the trigger

#### Scenario: A field has partial metadata

- **GIVEN** a field with an English description only and another field with no description
- **WHEN** the operator opens the form in Russian
- **THEN** the English description is available for the first field
- **AND** the second field’s help contains its JSON key and omits the description

#### Scenario: Panel captions use a consistent help pattern

- **GIVEN** the panel shows configuration options in schema-generated and hand-written views
- **WHEN** the operator reads an option's caption
- **THEN** the caption uses the concise readable name and the contextual help shows any exposed JSON key and available explanation
- **AND** the JSON editor, Apply diff and diagnostic references retain the actual keys and paths

### Requirement: AC-134 The editor preserves explicitly set deprecated fields

The config form SHALL show deprecated fields only when their keys are present and mark them as deprecated. An explicitly set field SHALL remain editable and removable from the draft. Opening the form, switching tabs and editing other fields SHALL preserve its value and keep it out of the Apply diff (UX-3).

#### Scenario: Unset deprecated fields stay out of the form

- **GIVEN** a node without configured deprecated fields
- **WHEN** the operator opens the form, including the advanced fields
- **THEN** the deprecated fields cannot be added through the form

#### Scenario: Explicit zero and false remain visible through a neighbouring edit

- **GIVEN** a compatible config with deprecated fields explicitly set to zero and false
- **WHEN** the operator edits a neighbouring field and switches between Form and JSON
- **THEN** the deprecated fields remain visible and marked in Form and retain their values in JSON
- **AND** the Apply diff contains the intended edit and no change to the deprecated fields

#### Scenario: Explicit empty values retain their presence

- **GIVEN** deprecated fields with explicitly set empty values accepted by the schema
- **WHEN** the operator opens the form or edits a neighbouring field
- **THEN** those fields are still present and marked, with the same values in the draft

#### Scenario: An operator can change or remove one old field

- **GIVEN** an explicitly set deprecated field
- **WHEN** the operator edits its value in Form
- **THEN** the new value is visible in JSON
- **WHEN** the operator activates the field's remove action
- **THEN** that key disappears from the form and JSON, its removal is shown in the Apply diff and the other values are preserved

#### Scenario: The same key can have a different status in another type

- **GIVEN** a remote rule set with `download_detour` and a provider with its own `download_detour`
- **WHEN** the editor displays their settings
- **THEN** the rule-set field is marked as deprecated and the provider field is presented as a current setting

### Requirement: AC-135 A VLESS server with REALITY and XHTTP can be entered from provider settings

The Outbounds editor SHALL offer a manual add and edit form for recognized VLESS nodes with REALITY and XHTTP. It SHALL group connection, REALITY, and XHTTP fields, reveal applicable advanced fields, and use the same draft as JSON.

#### Scenario: Add a server from separate settings

- **GIVEN** the provider supplied a VLESS UUID, address, port, REALITY server name and public key, and a path for a single XHTTP endpoint
- **WHEN** the user selects the guided profile, supplies those values and a unique node name, and adds the node
- **THEN** the draft contains one VLESS outbound with those values, enabled TLS, REALITY and uTLS, the selected uTLS fingerprint and XHTTP transport
- **AND** the new node has a positive XHTTP padding range accepted by the pinned core
- **AND** omitted optional settings use the corresponding core defaults
- **AND** the panel identifies the addition as a draft change

#### Scenario: Recover from a dependent error

- **GIVEN** the user supplied other connection fields and enabled separate XHTTP download settings
- **WHEN** the user selects `stream-one` and attempts to add the node
- **THEN** the panel keeps all entered values, reveals the advanced group, and identifies the conflict at the mode control
- **AND** it focuses that control and offers the corrections of changing the mode or removing the download settings
- **AND** it stages the node only after the error is corrected

#### Scenario: Edit a configured server across Form and JSON

- **GIVEN** a recognized VLESS server with REALITY, configured XHTTP mode and download settings, and additional TLS, transport and dial fields
- **WHEN** the user changes the port in Form, then changes the XHTTP path and removes Host in JSON, and returns to Form
- **THEN** both views show the changed values and the absent Host
- **AND** the other configured fields and existing comments stay as written

#### Scenario: Open connection variants outside the guided profile

- **GIVEN** a node with a different recognized VLESS transport or an unrecognized node
- **WHEN** the user opens it in the Outbounds editor
- **THEN** the corresponding existing form or JSON editor remains available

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

### Requirement: AC-151 Deprecated field help opens its replacement setting

When help for a configured deprecated field has a replacement setting on the same entry, it SHALL offer an action that reveals collapsed disclosures and focuses the replacement form control, even when unset. If the replacement is editable only in JSON, help SHALL name the key to add and jump to that key or its containing object in JSON. Without a reachable target, help SHALL show plain guidance. Navigating SHALL leave the draft unchanged (UX-1 and UX-3).

#### Scenario: Follow a replacement link to an unset form control

- **GIVEN** an entry opened in Form with an explicitly set deprecated field whose replacement has a form control inside a collapsed group or advanced section and is unset
- **WHEN** the operator opens help on the deprecated field and activates the replacement action by pointer, touch, or keyboard
- **THEN** the help popover closes, every enclosing group or advanced disclosure expands, and focus moves to the replacement control for that same entry
- **AND** the draft text and Apply diff remain unchanged

#### Scenario: Open a JSON-only replacement when the key is unset

- **GIVEN** a remote rule set opened for editing with `download_detour` set and `http_client` absent while `http_client` is edited in JSON
- **WHEN** the operator opens help on the deprecated download outbound field
- **THEN** the help names the exact key `http_client` and offers the action to open HTTP client settings
- **WHEN** the operator activates that action
- **THEN** the help popover closes, the rule-set editor switches to JSON for that same rule set, and focus moves to an insertion site inside that rule set's JSON object
- **AND** the draft text, including `download_detour` and existing comments, remains unchanged

#### Scenario: Jump to an already configured JSON-only replacement key

- **GIVEN** a remote rule set with both `download_detour` and `http_client` present in the draft while `http_client` is edited in JSON
- **WHEN** the operator opens help on the deprecated download outbound field and activates the action to open HTTP client settings
- **THEN** the rule-set editor switches to JSON for that same rule set, focuses the JSON editor, and selects the existing `http_client` key
- **AND** the draft text remains unchanged

#### Scenario: Show plain guidance when no single-entry target is reachable

- **GIVEN** a configured deprecated field with no single-entry replacement target, or a deprecated field caption shown in a read-only summary outside an entry editor
- **WHEN** the operator opens help for that field
- **THEN** the help shows the JSON key and available deprecation guidance as plain text without a replacement link or disabled action control

#### Scenario: Setting the replacement and removing the old field stay separate actions

- **GIVEN** the operator followed the replacement action from a deprecated field's help and configured the replacement value in Form or JSON
- **WHEN** the operator views Form without removing the deprecated field
- **THEN** both the replacement value and the marked deprecated field remain in the draft
- **WHEN** the operator activates the deprecated field's remove action
- **THEN** only the deprecated key is deleted and the replacement value stays intact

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
