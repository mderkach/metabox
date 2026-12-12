# Show effective panel listeners and HTTPS status in Settings

## Why

`Settings → Access` lets the router owner manage the optional panel password and active sessions, while checking how the panel itself is listening, which local networks or origins can reach it, and whether HTTPS is active still requires inspecting the OpenWrt Unified Configuration Interface (UCI) and daemon logs over SSH.

Issue: #560.

## What Changes

- Show the running daemon's effective listener addresses, startup bind failures, active `Host` and `Origin` request checks, and active Transport Layer Security (TLS) state in `Settings → Access`.
- Show saved OpenWrt `metabox.main` listener and HTTPS settings separately from live daemon observations, surface pending restart drift or wildcard binds, and identify the UCI options or daemon startup flags where changes are made today.
- When HTTPS uses the daemon's own local certificate authority (CA), display its SHA-256 fingerprint and a direct download link for `/metabox-ca.crt`; when HTTPS uses an owner-supplied certificate pair, show the active certificate's covered names and expiry without offering `/metabox-ca.crt`.
- Preserve existing privacy and platform boundaries: require an authenticated session when a panel password is set, never expose private keys, credentials, or private-key filesystem paths, and keep live daemon observations readable when UCI is absent or unreadable.

## Capabilities

### Modified Capabilities

- `access`: add `AC-136` for showing effective panel listeners, LAN and origin restrictions, and HTTPS status in `Settings → Access`.

## Impact

- Daemon: read-only `metabox.main` UCI inspection, startup listener and TLS metadata projection on `GET /api/access`, and regenerated TypeScript daemon contract types.
- Frontend: read-only panel access card in `Settings → Access`, data-fetching and validation slice, mock stand handler, and English and Russian interface dictionaries.
- Verification and documentation: `docs/Verification.md` rows for `AC-136`, `README.md` and `README.ru.md`, and the derived Russian `access` specification page on the documentation site.

## Out of scope

- Editing listener interfaces, bind addresses, port, allowed origin, or HTTPS settings from the panel: changing how the panel is reachable can interrupt the active browser session and belongs to a separate security-scoped change covering daemon restart, reachability confirmation, certificate trust, and recovery.
- Changing LAN-only reachability (`AC-18`), foreign `Origin` and `Host` rejection (`AC-19`), optional password login and session storage (`AC-69`), or TLS certificate issuance and renewal (`AC-74`).
- Exposing the panel to WAN or the public internet (`docs/PRD.md` section 8 non-goal) and automated installation of `/metabox-ca.crt` into client trust stores.

## Open questions

None.
