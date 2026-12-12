# Diagnostic Bundle Specification

## Purpose

Let router owners inspect, verify redaction of, and locally export a non-restorable troubleshooting snapshot from Diagnostics, with an optional bounded reproduction trace that restores normal verbosity automatically.

## ADDED Requirements

### Requirement: AC-140 Previewable and redacted diagnostic bundle export

Diagnostics SHALL assemble a read-only diagnostic bundle on request, show its exact text and retained-identifier disclosure before download (UX-2), mark unavailable sections explicitly (UX-8), and save those exact bytes locally as a non-restorable troubleshooting file. The bundle SHALL mask configuration secrets using the generated secret catalogue, mask URLs after the host, and omit passwords, sessions, agent tokens, private keys, and custom list bodies.

#### Scenario: Preview shows exact bundle contents before local download

- **GIVEN** the operator opens the diagnostic bundle workflow in Diagnostics
- **WHEN** the operator requests a bundle preview
- **THEN** the bundle includes versions, routing service and runtime state, non-secret settings summary, side-effect-free interception checks, network inventory, policy routing and `metabox_*` firewall state, masked applied configuration with rule-set metadata, and a bounded log tail
- **AND** the panel displays every section and the exact serialized text before writing any file to the browser
- **AND** activating local export downloads those exact previewed bytes without sending data outside the LAN

#### Scenario: Retained addresses and identifiers are disclosed

- **WHEN** the bundle preview is displayed
- **THEN** the panel lists which non-secret addresses and identifiers remain visible in the bundle, including proxy server hosts and ports, public keys, subscription and remote rule-set hosts, LAN interfaces and subnets, listed or excluded device IPv4 and MAC addresses, outbound tags, and rule names and match conditions
- **AND** it warns that plain-text log and trace messages outside URLs can still contain destination domains or IP addresses logged by the core

#### Scenario: Secrets and credentials are excluded or masked

- **GIVEN** an installation with catalogued secret fields in the applied configuration, `url` and `download_url` addresses with paths or query tokens, JSON comments, a panel password and active sessions, a Model Context Protocol (MCP) token, Transport Layer Security (TLS) private keys, custom rule-set list files, and URLs with tokens in rule names, service errors, and logs
- **WHEN** the diagnostic bundle is assembled
- **THEN** every catalogued secret value in the configuration is replaced with `••••••`, non-rule-name configuration comments are removed, and `url`, `download_url`, rule-name URLs, service error URLs, and log URLs are masked after `scheme://host`
- **AND** panel password hashes, session identifiers, MCP tokens and hashes, TLS private key files and paths, and raw custom rule-set list contents are omitted

#### Scenario: Degraded subsystems still produce a partial bundle

- **GIVEN** the routing service is stopped, the applied configuration is missing or unreadable, or firewall or system log utilities are unavailable
- **WHEN** the operator requests a diagnostic bundle
- **THEN** the daemon returns a valid bundle with the available sections populated
- **AND** each unavailable section records an explicit unavailable or skipped status and reason instead of failing the whole export

#### Scenario: Bundle is marked for troubleshooting only and cannot be applied

- **WHEN** the diagnostic bundle is assembled and exported
- **THEN** its top-level envelope marks it as a non-restorable diagnostic bundle (`kind: "metabox.diagnostic-bundle"`, `restorable: false`) distinct from raw core configurations and installation backups
- **AND** submitting the exported bundle file to the configuration Apply endpoint is rejected before configuration validation or any disk write

### Requirement: AC-141 Bounded reproduction trace with automatic verbosity restoration

Diagnostics SHALL offer an optional user-initiated reproduction trace bounded by both duration and byte size. While active, the trace SHALL capture verbose core and daemon log entries in memory without altering saved configuration files or restarting the routing service, firewall, or DNS forwarder, and SHALL restore normal verbosity automatically when stopped, expired, or shut down.

#### Scenario: Start and stop a bounded trace without restarting the routing service

- **GIVEN** a running core with normal log verbosity
- **WHEN** the operator starts a reproduction trace with a chosen bounded duration, reproduces the issue, and stops the trace
- **THEN** the daemon captures verbose (`debug`) core and daemon log entries in memory with URLs masked after the host, without modifying the applied configuration or saved router settings and without restarting the routing service, firewall, or DNS forwarder
- **AND** the captured trace can be inspected in the bundle preview and included in or excluded from the exported bundle

#### Scenario: Normal verbosity is restored automatically on expiry or shutdown

- **GIVEN** an active reproduction trace
- **WHEN** the trace duration expires, the operator stops or clears the trace, or the daemon shuts down
- **THEN** the verbose core log subscription closes and daemon log verbosity returns to its configured normal level automatically
- **AND** an unexpected daemon restart or router power loss leaves normal configuration and daemon verbosity intact on the next start

#### Scenario: Trace buffer enforces strict line and byte ceilings

- **GIVEN** an active reproduction trace receiving log output exceeding the per-line, entry-count, or total byte ceiling
- **WHEN** new trace entries arrive
- **THEN** overlong lines are truncated, oldest entries are evicted so total retained memory never exceeds the byte or entry cap, and the trace metadata records truncation and the dropped entry count
- **AND** a completed trace buffer is released automatically after a bounded idle retention window or explicit clear

#### Scenario: Degraded trace reports unavailable core log stream explicitly

- **GIVEN** the routing service is stopped, the core runtime controller is unreachable, or core logging is disabled in the applied configuration
- **WHEN** the operator starts a reproduction trace
- **THEN** the daemon still records its own bounded debug trace and any available startup failure status, marks the core trace stream status as unavailable or disabled with the reason (UX-8), and does not restart the routing service
