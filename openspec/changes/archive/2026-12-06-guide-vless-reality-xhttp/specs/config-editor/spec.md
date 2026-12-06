# Config Editor Spec Delta

## ADDED Requirements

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
