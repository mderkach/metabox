## ADDED Requirements

### Requirement: AC-131 Simple starts a verified managed configuration from an empty document

On a supported managed OpenWrt instance whose listed model covers no devices, Simple SHALL let a user import a compatible VLESS server, stage the first routing and DNS settings, add a catalog service with rules for both paths, and keep the changes through the existing confirmation flows.

#### Scenario: Stage the first managed configuration

- **GIVEN** the applied configuration started as an empty editable object, managed IPv4 interception is configured in listed mode with no sources and the core is stopped or managed, and the draft contains only a compatible first server
- **WHEN** the user reviews the first setup and supplies an IPv4 DNS upstream
- **THEN** Simple stages the managed listeners, bypass mark, direct default and both DNS paths in one draft operation
- **AND** the server link alone and the setup stage make no device writes
- **AND** stale, unsupported or populated configurations keep their existing content

#### Scenario: Choose devices and add a service through the first server

- **GIVEN** the first managed setup is staged and the user has chosen devices
- **WHEN** the user selects a catalog domain set and the first server
- **THEN** Simple previews the paired route and DNS rules and the Apply diff shows both entries with its confirmation action reachable while the text is expanded at 375 px
- **AND** the catalog stops offering this pairing when the ingress, bypass mark, server or DNS mapping departs from the verified profile
- **AND** Simple identifies that managed DNS can apply to the entire LAN, while the device selection controls traffic routing
- **AND** device selection can be reviewed and applied after the core config is kept. If interception is off, this second preview identifies the action as enabling it for the proposed scope

#### Scenario: Confirm the managed setup on OpenWrt

- **GIVEN** the core config has been kept and the device scope confirmed on the disposable OpenWrt bench
- **WHEN** an intercepted device requests a matching domain and resolves it, and makes the same requests for an unmatched domain
- **THEN** the matching traffic and DNS requests use the same VLESS server, and the unmatched requests reach their receivers directly
