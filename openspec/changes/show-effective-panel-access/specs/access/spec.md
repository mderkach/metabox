## ADDED Requirements

### Requirement: AC-136 Effective panel listeners and HTTPS status are shown in Settings

`Settings → Access` SHALL display a read-only summary of the panel's observed listeners, request-origin restrictions and TLS state separately from the configured router settings (UX-7, UX-8), and SHALL identify where those settings are changed without exposing private keys, credentials or private-key paths. With a password set, the summary SHALL require an authenticated session.

#### Scenario: Observed listeners and restrictions are distinguished from configured settings

- **GIVEN** the daemon is listening on resolved LAN addresses and UCI `metabox.main` is readable
- **WHEN** the owner opens `Settings → Access`
- **THEN** the panel shows the observed bound addresses separately from the configured `metabox.main` listener settings (`listen_interface` or `listen_addr`, and `listen_port`)
- **AND** it states the active `Host` and `Origin` restrictions, including any extra allowed origin when configured, and names where changes are made

#### Scenario: Pending configuration drift and partial bind failures are reported

- **GIVEN** `metabox.main` was edited after the daemon started or one of the requested startup addresses failed to open
- **WHEN** the owner views `Settings → Access`
- **THEN** the panel keeps the observed bound addresses distinct from the saved configuration, reports any startup address that failed to open, and indicates when saved UCI settings differ from the running daemon until `metaboxd` restarts

#### Scenario: Plain HTTP and wildcard listeners surface their exposure

- **GIVEN** the daemon serves plain HTTP or binds an unspecified wildcard address (`0.0.0.0` or `::`)
- **WHEN** the owner views `Settings → Access`
- **THEN** the panel shows that HTTPS is off when serving plain HTTP and warns when a bound listener accepts connections on all interfaces

#### Scenario: Daemon-issued root certificate details and download are shown

- **GIVEN** the daemon serves HTTPS with its own local root certificate
- **WHEN** the owner views `Settings → Access`
- **THEN** the panel shows that HTTPS is active with the daemon root certificate, shows the covered names and validity, displays the root certificate SHA-256 fingerprint for comparison, and provides a download link to `/metabox-ca.crt`

#### Scenario: Custom certificate pair omits the daemon root download and private-key path

- **GIVEN** the daemon serves HTTPS with an owner-supplied certificate pair (`https_cert` and `https_key`)
- **WHEN** the owner views `Settings → Access`
- **THEN** the panel shows that HTTPS is active with a custom certificate, shows the leaf certificate's covered names and expiry without offering `/metabox-ca.crt`, and omits private key material and private-key filesystem paths

#### Scenario: Live observations remain available when UCI is absent or unreadable

- **GIVEN** the platform has no UCI executable or reading `metabox.main` fails
- **WHEN** the owner views `Settings → Access`
- **THEN** the panel still shows the running daemon's observed listeners, restrictions and TLS state, and marks saved UCI settings as unavailable on this platform or unreadable without substituting defaults as confirmed configuration

#### Scenario: Panel access details require a session when password-protected

- **GIVEN** a panel password is enabled
- **WHEN** a client requests the panel access summary without a valid session
- **THEN** the daemon rejects the request with `401` `unauthorized`
