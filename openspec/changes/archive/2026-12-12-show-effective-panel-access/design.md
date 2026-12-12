# Design: Effective panel listeners and HTTPS status in Settings

## Context

See [proposal.md](proposal.md) for motivation and scope, and [specs/access/spec.md](specs/access/spec.md) for `AC-136`.

- On OpenWrt, [`package/etc/init.d/metaboxd`](../../../apps/metaboxd/package/etc/init.d/metaboxd) reads `metabox.main` from [`/etc/config/metabox`](../../../apps/metaboxd/package/etc/config/metabox), resolves either `listen_addr:listen_port` or the IPv4 addresses of `listen_interface` on `listen_port` (`8088` by default), and passes `-listen`, `-https`, `-https-cert`, and `-https-key` as command-line flags to [`apps/metaboxd/main.go`](../../../apps/metaboxd/main.go).
- [`httpapi.Listen`](../../../apps/metaboxd/internal/httpapi/listen.go) binds each requested TCP address independently, keeping the daemon running when at least one address opens and returning any startup bind failures as a slice that `main.go` currently only logs ([ADR-0041](../../../docs/adr/ADR-0041-run-v1-without-authentication-behind-network-and-origin-checks.md)).
- [`httpapi/middleware.go`](../../../apps/metaboxd/internal/httpapi/middleware.go) enforces `checkHost` on every request (IP literals, `localhost`, and the hostname of `-allowed-origin`), `redirectToTLS` (`308` to `https://` except `/healthz` and `/metabox-ca.crt`), `checkOrigin` on mutating requests (requiring `Origin` to match `Host`, or exact `-allowed-origin`), and `requireSession` on `/api/*` except `GET /api/auth`, `POST /api/auth/login`, and `POST /api/auth/logout` ([ADR-0052](../../../docs/adr/ADR-0052-protect-the-panel-with-an-optional-password-and-a-cookie-session.md)).
- [`cert.Panel`](../../../apps/metaboxd/internal/cert/panel.go) either loads an owner-supplied Privacy-Enhanced Mail (PEM) pair once at startup (`-https-cert` and `-https-key`) or manages a local Elliptic Curve Digital Signature Algorithm (ECDSA) P-256 root certificate authority (CA) and 825-day server leaf certificate in `<state-dir>/tls/`, reissuing the leaf within 30 days of expiry during Transport Layer Security (TLS) handshakes when the router clock is past `clockFloor` (`2026-01-01`) and serving the root CA at `/metabox-ca.crt` ([ADR-0056](../../../docs/adr/ADR-0056-serve-the-panel-over-https-with-a-root-the-daemon-issues.md)).
- Committing OpenWrt Unified Configuration Interface (UCI) changes (`uci commit metabox`) does not restart `metaboxd` until `/etc/init.d/metaboxd restart` or `reload_config` runs, and renewing an external certificate file does not reload `cert.LoadPair` until `metaboxd` restarts. Saved UCI values and the running daemon's state can therefore diverge.
- The approved [Settings layout](../../../apps/web/src/pages/Settings/ui/SettingsPage.tsx) reserves `Settings → Access` for panel password, session, and panel transport visibility.

## Goals / Non-Goals

**Goals:**

- Expose a single authenticated read-only contract that separates the running daemon's observed listener, request-restriction, and TLS facts from saved OpenWrt `metabox.main` settings.
- Keep `GET /api/status` free of per-request subprocess execution and keep unauthenticated `GET /api/auth` free of internal router topology.
- Preserve all privacy boundaries: never expose private key bytes, password hashes, session tokens, private-key filesystem paths, or raw OS command errors.
- Present clear read-only diagnostics and edit-location guidance in `Settings → Access` across desktop and mobile viewports without introducing disabled form controls.

**Non-Goals:**

- Writing to `metabox.main`, restarting `metaboxd` to apply listener/TLS edits, or uploading certificates from the panel.
- Resolving dynamic OpenWrt interface IP addresses inside Go to guess whether an altered `listen_interface` list matches bound sockets.

## Decisions

### 1. Dedicated authenticated endpoint `GET /api/access`

Add `GET /api/access` in [`apps/metaboxd/internal/httpapi/httpapi.go`](../../../apps/metaboxd/internal/httpapi/httpapi.go) wrapped with `noStore` (`Cache-Control: no-store`).

- **Why not `GET /api/auth`:** `GET /api/auth` is exempt from `requireSession` so the login screen can check `{enabled, authenticated}` before sign-in (`AC-69`). Returning bound LAN IP addresses, UCI interface names, or allowed origins there would disclose internal router configuration to unauthenticated LAN clients when a password is set.
- **Why not `GET /api/status`:** The panel polls `GET /api/status` on application startup, Server-Sent Events (SSE) reconnects, and daemon restart checks. Reading UCI spawns `/sbin/uci -q show metabox`, which should run only when `Settings → Access` is viewed or refreshed.
- **Middleware coverage:** Because `/api/access` sits under `/api/` and is not in `exemptFromSession`, it inherits `checkHost`, `redirectToTLS`, `checkOrigin`, and `requireSession` automatically.

### 2. Contract separating runtime observations from UCI configuration

Declare `PanelAccess` and its closed enumerations in [`apps/metaboxd/internal/contract/contract.go`](../../../apps/metaboxd/internal/contract/contract.go) ([ADR-0085](../../../docs/adr/ADR-0085-copy-domain-types-into-the-daemon-contract.md)) and regenerate [`apps/web/src/shared/api/daemon.generated.ts`](../../../apps/web/src/shared/api/daemon.generated.ts) via `make schema-daemon`:

- **`observed` (`PanelAccessObserved`)** — always populated from the running daemon process:
  - `listeners` (`PanelListenersObserved`):
    - `bound` (`[]string`): active TCP listener addresses from `httpapi.Bound(listeners)`. Open `httpapi.Listen` in `main.go` immediately before `httpapi.NewServer` (closing the listeners if startup aborts before `srv.Serve`) so `httpapi.Server` receives an immutable startup snapshot of bound and failed addresses.
    - `failed` (`[]string`): requested `-listen` addresses (`host:port`) that failed to bind at startup (`[]` when none failed). Only the requested address is recorded; raw `net.OpError` text stays in the daemon log.
    - `wildcard` (`bool`): `true` when any bound address parses to an unspecified IP (`0.0.0.0` or `::`).
  - `restrictions` (`PanelRestrictionsObserved`):
    - `host_policy` (`PanelHostPolicy`): `"ip_and_localhost"` (`checkHost` admits IP literals, `localhost`, and `allowed_origin_host` when present).
    - `origin_policy` (`PanelOriginPolicy`): `"same_host"` (`checkOrigin` requires mutating requests to carry an `Origin` matching `Host`, or exact `allowed_origin` when present).
    - `allowed_origin` (`string,omitempty`): exact `-allowed-origin` flag value when non-empty.
    - `allowed_origin_host` (`string,omitempty`): lowercase hostname extracted from `-allowed-origin` when valid.
  - `tls` (`PanelTLSObserved`):
    - `enabled` (`bool`): whether TLS listeners and HTTP-to-HTTPS `308` redirects are active.
    - `source` (`PanelTLSSource`): `"none"`, `"daemon_ca"`, or `"custom"`.
    - `redirect_http` (`bool`): `true` when `enabled` is `true` (`/healthz` and, for `daemon_ca`, `/metabox-ca.crt` remain reachable over plain HTTP).
    - `hosts` (`[]string,omitempty`): sorted Subject Alternative Names (`IPAddresses` followed by `DNSNames`) from the active server leaf `x509.Certificate`. For `cert.Manager`, read leaf metadata under `m.mu` via a snapshot method so handshake renewals update `expires_at` and `hosts`; for `cert.LoadPair`, parse `pair.Leaf` (or `x509.ParseCertificate(pair.Certificate[0])` if `Leaf` is nil).
    - `expires_at` (`string,omitempty`): leaf certificate `NotAfter` in RFC 3339 UTC.
    - `ca_url` (`string,omitempty`): `"/metabox-ca.crt"` only when `source == "daemon_ca"`.
    - `ca_sha256` (`string,omitempty`): colon-separated uppercase SHA-256 fingerprint of the daemon root certificate (`cert.Manager.Fingerprint()`) only when `source == "daemon_ca"`.
    - `ca_expires_at` (`string,omitempty`): daemon root CA `NotAfter` in RFC 3339 UTC only when `source == "daemon_ca"`.
- **`configured` (`PanelAccessConfigured`)** — read on demand without caching via `uci.PackageReadRunner(..., "-q", "show", "metabox")` in `apps/metaboxd/internal/access`:
  - `status` (`PanelConfigStatus`):
    - `"available"`: `uci` succeeded (including exit code `1` when `/etc/config/metabox` is absent, using `/etc/init.d/metaboxd` defaults: `listen_interface=["lan"]`, `listen_port=8088`, `https=false`) and all `metabox.main` access options are valid.
    - `"invalid"`: `metabox.main` was read, and one or more access options failed validation (`listen_port` outside `1..65535` or non-numeric, `https` not a recognized OpenWrt boolean, or only one of `https_cert` / `https_key` set); valid sibling fields are still populated alongside `invalid_fields`.
    - `"unavailable"`: `-uci` is empty or the UCI binary is missing (`errors.Is(err, exec.ErrNotFound)` / `fs.ErrNotExist`), such as on the local development stand or non-OpenWrt hosts.
    - `"read_failed"`: `uci` timed out, failed to launch for another reason, or exited with an unexpected code; no default values are substituted as confirmed configuration.
  - `listen_mode` (`PanelListenMode,omitempty`): `"interfaces"` when `listen_addr` is empty, `"address"` when `listen_addr` is non-empty (matching `if [ -n "$listen_addr" ]` in `/etc/init.d/metaboxd`).
  - `listen_interfaces` (`[]string,omitempty`): word-split values of `metabox.main.listen_interface` (default `["lan"]` when unset, matching OpenWrt `config_get` + `for iface in $1`).
  - `listen_address` (`string,omitempty`): `metabox.main.listen_addr` when non-empty.
  - `listen_port` (`int,omitempty`): `metabox.main.listen_port` (`8088` default when unset and valid).
  - `https_enabled` (`*bool,omitempty`): parsed `metabox.main.https` when valid.
  - `tls_source` (`PanelTLSSource,omitempty`): `"none"` when `https_enabled` is false, `"custom"` when `https_enabled` is true and both `https_cert` and `https_key` are non-empty, `"daemon_ca"` when `https_enabled` is true and both paths are empty.
  - `invalid_fields` (`[]string,omitempty`): sorted `metabox.main` option names that failed validation (`"https"`, `"https_cert"`, `"https_key"`, `"listen_port"`).
- **`drift` (`[]PanelDriftField`)** — deterministic mismatches between valid `configured` options and the daemon's startup flags:
  - `"https"` when `*configured.https_enabled != s.https`.
  - `"tls_certificate"` when both configured and startup HTTPS are enabled, and either `configured.tls_source != observed.tls.source` or the configured `(https_cert, https_key)` pair differs from startup `(s.httpsCert, s.httpsKey)`. Comparing the paths inside the daemon detects pending path edits without serializing filesystem paths to the client.
  - `"listen_address"` when `configured.listen_mode == "address"` and the requested startup `-listen` set does not consist of one address matching the canonical host and `configured.listen_port` of `configured.listen_address` (handling bracketed and unbracketed IPv6 literals identically).
  - `"listen_port"` when `configured.listen_mode == "interfaces"` and any requested startup `-listen` address uses a port different from `configured.listen_port`.
  - When `configured.listen_mode == "interfaces"`, `listen_interface` names (`lan`, `guest`) are always shown separately from observed bound `ip:port` sockets rather than flagged by heuristic IP guessing, keeping observation distinct from computation (`UX-8`).

### 3. Privacy and platform boundaries

- No secret material (`ca.key`, `server.key`, custom private keys, `auth.json`, `sessions.json`, `mcp.json`) is read by the handler or reader.
- Filesystem paths (`-https-cert`, `-https-key`, `-state-dir`, `-uci`) and raw OS/subprocess error strings never enter `contract.PanelAccess`.
- `/metabox-ca.crt` and its SHA-256 fingerprint are exposed only when `observed.tls.source == "daemon_ca"`, matching [ADR-0056](../../../docs/adr/ADR-0056-serve-the-panel-over-https-with-a-root-the-daemon-issues.md).
- Unlike `GET /api/dataplane`, where a missing UCI executable returns `501` because the entire model lives in UCI, `GET /api/access` still returns `200 OK` with full `observed` runtime facts and `configured.status = "unavailable"` or `"read_failed"`, because the running daemon's listeners and TLS state are direct in-memory observations.

### 4. Frontend Feature-Sliced Design (FSD) boundaries

- Add `entities/Access` (`api/Access.{endpoints,api,schema,query}.ts`, `model/Access.{model,adapter}.ts`, `index.ts`) owning `GET /api/access`, strict Zod wire parsing without `.transform()`, and domain adaptation.
- Add `features/Access/AccessStatus` (`ui/AccessStatusSection.tsx` and focused subcomponents prefixed with `AccessStatus*`, `i18n/{en,ru}.json`, `index.ts`) rendered inside `Settings → Access` in [`apps/web/src/pages/Settings/ui/SettingsPage.tsx`](../../../apps/web/src/pages/Settings/ui/SettingsPage.tsx).
- Register the mock handler in `createMissingHandlers` ([`apps/web/src/test/handlers.ts`](../../../apps/web/src/test/handlers.ts)) so `apps/web/tools/mockStand.test.js` passes ([ADR-0075](../../../docs/adr/ADR-0075-run-end-to-end-scenarios-with-playwright-test-on-the-mock-stand-and-the-live-daemon.md)).

## Design brief

- **Job, audience and placement.** Keep access state visible (`UX-7`) and distinguish live daemon observations from saved configuration (`UX-8`). When the router owner opens `Settings → Access`, they need to answer four concrete questions without SSH: which addresses and port the panel is answering on right now, what network and browser checks protect it, whether HTTPS is active (and which root certificate to trust), and whether a saved `/etc/config/metabox` edit is still waiting for a `metaboxd` restart. Keep the approved three-track Settings grid (`Access → Agents → System` in Document Object Model (DOM) and keyboard order across `>= 100rem`, `74–100rem`, and `< 74rem`). Place the read-only **Listeners and HTTPS** (`AccessStatusSection`) card in `Settings → Access` directly below `AuthPasswordSection` and `AuthSessionsSection` so existing interactive password and session controls keep their vertical position and tab order on phones while the transport and listener card stays in the same `Access` column.
- **Visual hierarchy and read-only presentation.** Use the standard `Card` (`role="region"` with localized `aria-label`), `CardHeader` (`h3` with `CARD_TITLE` and a concise secondary description in `muted-foreground`), and `CardContent` following [`apps/web/docs/guides/Design.md`](../../../apps/web/docs/guides/Design.md). Present all values as read-only text (`<dl>` key-value rows with `grid-cols-[minmax(0,3fr)_minmax(0,5fr)]`, thin top borders `border-t border-border`, sans-serif labels in `muted-foreground`, and `Fira Code Variable` monospace for IP:port literals, hostnames, SHA-256 fingerprints, and UCI option keys); render no disabled inputs or switches. Separate the card into two explicit groups so observations and saved settings never blur:
  1. **Active in this daemon (observed):**
     - _Active listeners:_ bound `ip:port` addresses in monospace. Any startup address in `observed.listeners.failed` appears beneath with an amber `text-signal-warn` note naming the unopened address. When `observed.listeners.wildcard` is `true`, render an inline warning notice explaining that the socket listens on all interfaces (`0.0.0.0` or `::`) rather than LAN addresses alone.
     - _Request checks:_ concise plain-language summary of `Host` (IP addresses and `localhost`, plus `allowed_origin_host` in monospace when active) and `Origin` (mutating requests must match `Host`, plus `allowed_origin` in monospace when active).
     - _HTTPS:_ status text (`Off — plain HTTP`, `On — daemon root certificate`, or `On — custom certificate`, using `text-signal-ok` alongside explicit words when active). When HTTPS is off, state that passwords, session cookies, and Model Context Protocol (MCP) tokens travel unencrypted on the local network. When HTTPS is on, show plain-HTTP redirect state (`308` to `https://`), covered certificate names (`hosts`), and leaf expiry date. When `source === "daemon_ca"`, show the root CA SHA-256 fingerprint (`wrap-anywhere` monospace) for comparison and a recognizable download link (`<a href="/metabox-ca.crt" download>`) with `pointer-coarse:min-h-11` touch height. When `source === "custom"`, omit `/metabox-ca.crt` and private-key paths.
  2. **Saved router configuration (`metabox.main`):**
     - When `configured.status === "available"`, show the saved listener target (`metabox.main.listen_interface` network names with `metabox.main.listen_port`, or `metabox.main.listen_addr` overriding `listen_interface` on `metabox.main.listen_port`) and saved HTTPS mode (`metabox.main.https`, plus `metabox.main.https_cert` / `https_key` presence when custom).
     - When `drift` is non-empty, show a `role="status"` warning banner above the saved rows naming the drifted settings and stating that saved UCI changes take effect after `/etc/init.d/metaboxd restart`.
     - When `configured.status === "invalid"`, show a warning naming `invalid_fields` in `metabox.main`.
     - When `configured.status === "unavailable"`, state that OpenWrt UCI is not used on this platform and name the `metaboxd` startup flags (`-listen`, `-allowed-origin`, `-https`, `-https-cert`, `-https-key`).
     - When `configured.status === "read_failed"`, keep the observed rows visible, explain that `metabox.main` could not be read without substituting defaults, and provide a `Retry` action to refetch `GET /api/access`.
     - End with a short static note showing where changes are made (`uci set metabox.main.<option>` + `uci commit metabox` + `/etc/init.d/metaboxd restart` on OpenWrt, or daemon flags otherwise).
- **Copy and vocabulary.** Provide equal English and Russian dictionaries in `features/Access/AccessStatus/i18n/{en,ru}.json` following [`Glossary.md`](../../../apps/web/docs/guides/Glossary.md) (sentence case headings and labels, no forbidden words, no `sing-box` reference).
- **States, responsiveness and verification.**
  - Handle loading (`SkeletonRows` inside the card), full request error (`QueryFailure` with retry), and `404` `not_found` from an older daemon (hide the card cleanly without breaking `AuthPasswordSection` or `AuthSessionsSection`, matching `McpAccessSection` and `AuthPasswordSection`).
  - Verify layout stability and wrapping at desktop (`1440×1000`, `1920×1080`), narrow mobile (`375×812`, `320 CSS px`), and `200%` text zoom in both dark and light themes and both languages: a 95-character colon-separated SHA-256 fingerprint, IPv6 `[fd00::1]:8088` literals, multiple bound addresses, and long `-allowed-origin` URLs wrap within the `36rem` track with zero horizontal page scroll.
  - Gate implementation with `pnpm --filter web check:design`, a `break-ui` stress pass across edge datasets, Playwright mock-stand e2e verification, and an independent `impeccable critique` at desktop width and `375 px` ([ADR-0078](../../../docs/adr/ADR-0078-gate-panel-design-with-the-impeccable-detector-a-brief-and-an-independent-critique.md)).

## Risks / Trade-offs

- **[Risk] `metabox.main.listen_interface` edited in UCI without changing `listen_port` or `https` cannot be proved drifted by the daemon alone** → Mitigation: `/etc/init.d/metaboxd` resolves interface IPs at service start and passes only `-listen <ip:port>,...` to `metaboxd`. Showing **Active listeners** (`ip:port`) and **Saved router configuration** (`listen_interface` names) as separate rows makes interface-list additions or removals visible without false-positive IP-to-interface guesses (`UX-8`).
- **[Risk] Router clock unsynced before Network Time Protocol (NTP) sync (`< 2026-01-01`)** → Mitigation: `cert.Manager` already floors certificate `NotBefore` at `2026-01-01` ([ADR-0056](../../../docs/adr/ADR-0056-serve-the-panel-over-https-with-a-root-the-daemon-issues.md)); `expires_at` reports the actual X.509 `NotAfter` timestamp from the served certificate so the browser and panel agree on the certificate's validity window.
- **[Risk] Subprocess overhead from `uci -q show metabox`** → Mitigation: Isolate UCI reading to `GET /api/access` under the existing `binaryTimeout` runner rather than `GET /api/status`, so UCI runs only when opening or refreshing `Settings → Access`.
