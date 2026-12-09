# Export a previewable diagnostic bundle and optional bounded trace

## Why

Intermittent routing and interception failures are hard to report with enough context: the router owner currently has to gather versions, service state, `nftables` rules, routes, configuration excerpts, and logs over Secure Shell (SSH) while stripping credentials by hand, or leave verbose logging enabled indefinitely. Implementing the planned diagnostic bundle from [issue #559](https://github.com/mderkach/metabox/issues/559) lets the owner inspect the exact redacted snapshot in `Diagnostics`, optionally record a bounded reproduction trace with automatic verbosity restoration, and download the result locally before deciding whether to share it.

## What Changes

- Add a diagnostic bundle workflow on the `Diagnostics` screen that assembles a read-only troubleshooting snapshot: daemon, core, and schema versions, routing service and runtime status, non-secret daemon and interception settings summary, side-effect-free interception checks, network inventory, policy routing and `metabox_*` firewall state, masked applied configuration with rule names and rule-set metadata, and a bounded redacted log tail.
- Mask configuration secrets across the bundle using the generated secret field catalogue and host-only URL redaction, while omitting panel password hashes, active sessions, Model Context Protocol (MCP) tokens, Transport Layer Security (TLS) private keys, and raw custom rule-set list bodies.
- Show the exact serialized contents and a structured disclosure of retained addresses and identifiers (such as proxy server hosts, subscription hosts, local area network (LAN) subnets, media access control (MAC) and IPv4 access control list (ACL) entries, rule conditions, and plain-text hosts in log lines) in the panel before any local file download.
- Add an optional time- and size-bounded reproduction trace in `Diagnostics` that captures verbose core and daemon log entries in memory without altering saved configuration files or restarting the routing service, firewall, or DNS forwarder, and restores normal verbosity automatically on stop, expiry, or shutdown.
- Mark exported bundles as non-restorable troubleshooting files that cannot be imported as a backup or applied as a core configuration.

## Capabilities

### New Capabilities

- `diagnostic-bundle`: previewable, secret-redacted troubleshooting bundle export with retained-identifier disclosure and an optional bounded reproduction trace in `Diagnostics`.

### Modified Capabilities

None.

## Impact

- Daemon (`apps/metaboxd/`): extract config and rule-name masking from `internal/mcp` into `internal/redaction` so `mcp` and diagnostic bundle assembly share one generated secret catalogue; add read-only bundle assembly and bounded in-memory trace capture under `internal/diag` (plus `slog` trace sink wiring in `main.go`), contract types in `internal/contract` (`make schema-daemon`), routes under `/api/diag/bundle` and `/api/diag/trace*` in `internal/httpapi`, and an explicit bundle-envelope rejection guard on `POST /api/apply`.
- Panel (`apps/web/`): add diagnostic bundle preview, retained-identifier disclosure, bounded trace controls, and local JSON download on `Diagnostics` (`pages/Diagnostics`, `features/Diag`, `entities/Diag`), with mock-stand handlers in `src/test/handlers.ts` and bilingual `en`/`ru` copy following `Glossary.md`.
- No new Go or frontend dependencies.

## Out of Scope

- Full installation backup and restore of settings, unmasked credentials, TLS keys, and custom rule-set files — tracked separately in [issue #558](https://github.com/mderkach/metabox/issues/558).
- Uploading or transmitting bundles to GitHub, pastebins, or any external endpoint from the router or browser — export is strictly a local browser download.
- Persistent verbose logging across reboots, background continuous tracing without user initiation, or packet capture (`tcpdump` / `.pcap`).
- Redacting arbitrary plain-text IP addresses, domain names, or free-form strings inside core log lines outside `scheme://...` URLs — the panel instead discloses their presence and lets the user inspect the exact text before saving.

## Open Questions

None.
