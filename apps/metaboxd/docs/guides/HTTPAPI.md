# Daemon HTTP layer

Only `net/http`. Since Go 1.22 the standard library router supports methods and wildcards, and middleware is a plain `func(http.Handler) http.Handler` function; chi, gorilla and frameworks give nothing that is missing here, and they cost a dependency in the artifact.

## Routing

```go
func (s *Server) routes() http.Handler {
	mux := http.NewServeMux()

	mux.HandleFunc("GET /healthz", s.handleHealth)
	mux.HandleFunc("GET /api/status", s.handleStatus)
	mux.HandleFunc("GET /api/config", s.handleConfig)
	mux.HandleFunc("POST /api/apply", s.handleApply)
	mux.HandleFunc("GET /api/apply/{id}", s.handleApplyState)
	mux.HandleFunc("POST /api/apply/{id}/confirm", s.handleApplyConfirm)
	mux.HandleFunc("/api/", s.handleAPINotFound)
	mux.Handle("/", s.spaHandler())

	return s.middleware(mux)
}
```

Runtime endpoints (the stream, service state, history, the Clash API proxy) are registered conditionally, depending on the wired dependencies, not added as stubs.

The method in the pattern is mandatory: without it a handler written for `GET` answers `POST`. The parameter is read with `r.PathValue("id")`. API endpoints are under `/api/`, everything else serves the SPA.

A failed cycle carries the step code: `Transaction.ReasonCode` says where the apply stopped, `Reason` holds the step's original error, its daemon wrappers in the operator's language from `-lang`. URLs in startup failure details show only the scheme and host. The panel picks the text for the user by the code ([ADR-0022](../../../../docs/adr/ADR-0022-report-the-apply-failure-step-as-a-code.md)).

The set of Apply endpoints is not reinvented along the way: `POST /api/apply`, `GET /api/apply/{id}`, `POST /api/apply/{id}/confirm`, a link to the active transaction in `GET /api/status`. The same response carries `confirm_window_seconds`, the confirmation window from the `-confirm-window` flag: the panel names it in the Apply summary before a transaction exists.

The dataplane model is changed by the same protocol and endpoints of the same shape: `PUT /api/dataplane` with the body `{model}` (the shape of the `model` field from `GET /api/dataplane`, the whole model) returns 202 with the transaction fields and `interception_impact`; `GET /api/dataplane/apply/{id}` returns its state; `POST /api/dataplane/apply/{id}/confirm` confirms it. The link to it is `dataplane_transaction_href` in `GET /api/status`. An invalid model is 422 `dataplane_invalid` with fields, a non-JSON body is 400 with the same code, a config apply in progress is 409 `apply_in_progress`, and vice versa. `GET /api/dataplane` returns an `ETag`, the `sha256` of the UCI section snapshot, and `PUT` must return it in `If-Match`: without the header 428, section changed after reading 412, both with the code `dataplane_modified`; `*` means a change without comparison. Unlike `POST /api/apply`, the header is mandatory: for the config, without it there is still the comparison with what the daemon itself wrote, while the UCI section has no such base. `POST /api/dataplane/preview` takes the same body with a concrete `If-Match` and returns `{interception_impact}` without starting a transaction. The assessment compares the previous and proposed ACL for the apparent request peer. A proxy marker or an unusable peer produces uncertainty when the address is needed. A forwarding header cannot supply the device address. The accepted write recalculates the assessment. The preview and accepted write responses use `Cache-Control: no-store`. Protocol: [DeviceIO](./DeviceIO.md), "Model change".

`GET /api/dataplane/networks` is an authenticated, uncached inventory read. It returns `{networks: [{name, device, base_device, aliases, active, role}]}`, with `role` one of `local`, `uplink`, or `unknown`. Empty arrays stay arrays; an empty device means unresolved. Discovery failure is an API error, not an empty successful inventory. The inventory dependency is independent of model reads, preview and Apply: an unavailable inventory does not prevent an otherwise valid change that preserves saved interfaces. Classification and alias handling are described in [DeviceIO](./DeviceIO.md#network-inventory).

A missing UCI executable makes `GET /api/dataplane` return 501 `dataplane_unavailable`, without exposing the executable path. Permission, timeout and other command-launch failures remain retryable errors. A missing configuration or section retains the existing defaults. Firewall observation failures still return the readable model with `applied_reason`; absence of observed rules is not proof of connectivity.

There is no separate endpoint for writing the config, and there will not be one: `GET /api/config` returns the applied config, and only the Apply protocol writes it. A `PUT` bypassing `sing-box check`, the backup and the confirmation window would also bypass the rollback guarantee.

External edits are caught by optimistic locking: `GET /api/config` returns an `ETag`, the `sha256` of the returned bytes, and `POST /api/apply` takes it in `If-Match` and rejects an apply on top of a changed file with the code `config_modified` (409). The comparison with the client's base is done by `apply.Manager`, not by the handler.

## Response shapes

A body that an endpoint returns is declared in `internal/contract` as an exported type, not as a private struct next to the handler. The panel builds its schemas from these types, and the contract must be declared explicitly: a private field gets renamed with no obligations, a promise to the client does not.

`contract` imports no domain package. A domain type that goes into a `contract` response whole (`apply.Transaction`, `config.Version`) is copied into `internal/contract/domain.go` field for field, with its godoc and constants, and the handler maps the domain value into the copy. `TestCopiesMatchDomainTypes` fails when a copy drifts from its domain type. A shape the daemon returns whole without `contract` (`route.Explanation`, `events.Event`) stays in its package and is listed among the generator's roots ([ADR-0085](../../../../docs/adr/ADR-0085-copy-domain-types-into-the-daemon-contract.md)).

## Handlers

A handler is a method of the struct with dependencies, and it is thin: parse the request, call the domain code, write the response. It has no disk operations, `exec` or timers.

```go
func (s *Server) handleApply(w http.ResponseWriter, r *http.Request) {
	// The body is read under http.MaxBytesReader: the config and, in the envelope, the list files.
	cfg, lists, listsBase, err := readApplyBody(w, r)
	if err != nil {
		fail(s.log, w, r, err)
		return
	}

	tx, err := s.applier.Start(r.Context(), cfg, lists, baseSum(r.Header.Get("If-Match")), listsBase)
	if err != nil {
		fail(s.log, w, r, err)
		return
	}

	writeJSON(s.log, w, http.StatusAccepted, tx)
}
```

`r.Context()` goes into the domain code: when the connection drops, its steps are cancelled too. The exception is the apply cycle: it outlives the request, so it gets its own context, not the request context.

The request body is always limited by `http.MaxBytesReader`: the config arrives as bytes, and without a limit one request takes as much memory as was sent.

Responses are written by one helper: status, `Content-Type`, encoding. The error format is single, from [ErrorsAndLogging](./ErrorsAndLogging.md).

## Middleware

The chain is assembled once, the order is outside in:

```go
func (s *Server) middleware(next http.Handler) http.Handler {
	return withLang(s.lang,
		recoverPanic(s.log,
			logRequests(s.log,
				checkHost(s.log, s.allowedOrigin,
					redirectToTLS(s.https,
						checkOrigin(s.log, s.allowedOrigin,
							requireSession(s.log, s.auth, next)))))))
}
```

`withLang` wraps the chain from outside: it puts the operator's language from `-lang` into the request context, and `fail`, which handlers and middleware reach with nothing but the request, takes the language of `message` from there. `recoverPanic` is the outermost of the rest, otherwise a panic in logging brings the process down. Each wrapper does one thing and is tested separately. `requireSession` comes after the origin checks: a mutating request from a foreign page gets 403 whether or not there is a session. Without a password the origin check is the only protection of mutating requests.

## Origin check

The rule is not open for discussion in code: on mutating requests the host from `Origin` must match `Host`, a request without `Origin` is rejected. The `-allowed-origin` flag adds an allowed value; the test bench does not use it: the dev server passes the daemon its own `Origin` ([`apps/web/vite.config.ts`](../../../../apps/web/vite.config.ts)).

The second check is `Host`, and it applies to all requests, not only mutating ones: the daemon answers only when it holds an IP literal, `localhost` or the host from `-allowed-origin`. This protects against DNS rebinding: an attacker's domain re-pointed to the router address is same-origin for the attacker's page, the `Origin` check lets such a request through, and the browser allows reading the responses. The downside: the panel does not answer on the router's DNS name until the name is allowed by the flag.

The daemon sends no CORS headers: the UI lives on the same origin, and allowing others means opening the panel to a third-party site. This also applies to the Clash API proxy: the controller's `Access-Control-*` headers are stripped from the response, because with `access_control_allow_origin` unset the fork answers `*`, and passing that on would hand the secret-authorized branch to any site.

## Login

The password is optional ([ADR-0052](../../../../docs/adr/ADR-0052-protect-the-panel-with-an-optional-password-and-a-cookie-session.md)). Its hash, sessions and the guessing lockout are owned by `internal/auth`; the HTTP layer gets them as the `Guard` interface. Without a password `requireSession` lets everything through.

With a password a request without a live session gets 401 `unauthorized`. Exempt: paths outside `/api/` (the health check and the SPA static files), `GET /api/auth`, `POST /api/auth/login`, `POST /api/auth/logout`.

| Endpoint                         | Body                  | Answer                                                                                                                                          |
| -------------------------------- | --------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------- |
| `GET /api/auth`                  |                       | `{enabled, authenticated}`                                                                                                                      |
| `POST /api/auth/login`           | `{password}`          | 204 and the session cookie; 403 `password_wrong`, 429 `login_locked`, 409 `auth_disabled`                                                       |
| `POST /api/auth/logout`          |                       | 204, the cookie is cleared; 500 `logout_not_saved` when the session file could not be written, the cookie is cleared anyway                     |
| `PUT /api/auth/password`         | `{current, password}` | 204; an empty `password` removes the password. 403 `password_wrong`, 400 `password_invalid`                                                     |
| `GET /api/auth/sessions`         |                       | `{sessions: [{id, addr?, age_seconds, idle_seconds, current}]}`, the caller's first; empty without a password                                   |
| `DELETE /api/auth/sessions/{id}` |                       | 204, another session ends with its streams; 404 `session_not_found`, 409 `session_current` for the caller's own session, 500 `logout_not_saved` |

A wrong password is 403, not 401: the panel answers 401 by showing the login screen, and the refusal must stay in the form where the password was typed. 429 carries `Retry-After` in seconds. Every `/api/auth` answer carries `Cache-Control: no-store`: a cached login state or `Set-Cookie` would outlive the session.

The session is the `metabox_session` cookie with `HttpOnly`, `SameSite=Strict`, `Path=/`, and `Secure` when the request came over TLS: with HTTPS off the panel is served over plain http, and a browser drops a `Secure` cookie on such a page. `EventSource` sends it like any same-origin request. The session is checked when the request starts, and `requireSession` cancels the request context when the session ends, so logout and a password change close the open streams. Sessions are kept in `sessions.json` of the service directory and survive a daemon restart.

`GET /api/access` is an authenticated, uncached (`Cache-Control: no-store`) read-only snapshot of `contract.PanelAccess`: `observed` (bound/failed startup listeners, wildcard detection, active `Host`/`Origin` policies, and active TLS metadata with `/metabox-ca.crt` and SHA-256 fingerprint only for `daemon_ca`), `configured` (on-demand read of `metabox.main` via UCI without substituting defaults on failure), and `drift` (deterministic mismatches against startup flags). Private keys, credentials, filesystem paths, and raw OS command errors never enter the response.

## MCP

`/mcp` serves agents over MCP, streamable HTTP without sessions; the server and its tools live in `internal/mcp`, the only package that imports the SDK ([ADR-0055](../../../../docs/adr/ADR-0055-embed-a-read-only-mcp-server-in-the-daemon-with-the-official-go-sdk.md)). The path is outside `/api/`, so `requireSession` does not apply and the panel cookie does not open it; the token is checked by the handler, so it does not open `/api/*`. While MCP is off the path answers as an unknown one, with the panel page; without the token or with a wrong one, 401 `unauthorized` with `WWW-Authenticate: Bearer`. `checkHost` applies as everywhere. `checkOrigin` checks every method on `/mcp`, rejects a foreign `Origin` with 403 and accepts a request without `Origin`: an agent sends none, and a foreign page cannot attach the token header without a CORS preflight.

| Endpoint                | Body | Answer                                                                   |
| ----------------------- | ---- | ------------------------------------------------------------------------ |
| `GET /api/mcp`          |      | `{enabled, endpoint, permissions}`                                       |
| `POST /api/mcp/token`   |      | `{token, endpoint, permissions}`: enables MCP, invalidates the old token |
| `DELETE /api/mcp/token` |      | 204, MCP is off                                                          |

The token is shown once: the daemon keeps its SHA-256 in `mcp.json` of the service directory. The answers carry `Cache-Control: no-store`.

Tool descriptions and tool errors are in the operator's language from `-lang`; the field descriptions of the inputs and outputs come from struct tags and stay English. The daemon log records a tool failure in English.

`metabox_config_field` reads the generated field reference. Its original type, value, reference, condition, comment and note data remain available. It can also return a localized `label` and `description`, plus `deprecated`, `replacement`, `platform` and `source` when those properties are known for the matching variants. Russian descriptions fall back to English. `make schema` generates the data for the panel and this tool from the pinned fork and `tools/schemagen/fieldnotes.json`. The daemon does not use the catalog to validate configuration. See [ADR-0101](../../../../docs/adr/ADR-0101-generate-one-config-field-catalog-for-the-panel-and-mcp.md).

## Server and timeouts

```go
srv := &http.Server{
	Addr:              addr,
	Handler:           s.routes(),
	ReadHeaderTimeout: 10 * time.Second,
	ReadTimeout:       30 * time.Second,
	IdleTimeout:       60 * time.Second,
	ErrorLog:          slog.NewLogLogger(s.log.Handler(), slog.LevelError),
}
```

We do not set `WriteTimeout` globally: it cuts long responses, the Clash API proxy and the `GET /api/events` stream. A deadline is set selectively on a specific response with `http.NewResponseController(w).SetWriteDeadline(...)`.

We listen on the owner's networks and only on them. Addresses come from the `-listen` flag as a comma-separated list, and each one gets its own listener of one `http.Server`; `0.0.0.0` does not appear in the default value. Which networks these are is decided by the device: the package's init script takes the address of each network from `listen_interface` in `/etc/config/metabox` and restarts the daemon on a trigger from any of them.

An address that failed to open does not stop the daemon: router interfaces come up in random order, and the guest network may appear later than the panel. Such a failure goes to the log as a warning, and the daemon works on the remaining addresses. A failure on all addresses is a startup error: there is nothing to listen on.

## HTTPS

The panel is served over plain http by default and over TLS with the `-https` flag ([ADR-0056](../../../../docs/adr/ADR-0056-serve-the-panel-over-https-with-a-root-the-daemon-issues.md)); `-https-cert` with `-https-key` serve a pair the owner already has, read once at start, with no root of the daemon's own and no root file. Otherwise certificates are owned by `internal/cert`: a root issued once and kept in the `tls/` subdirectory of the service directory, and a server certificate under it for the listen addresses, `localhost` and the `-allowed-origin` host. The server certificate is reissued on a TLS handshake when less than thirty days remain, and at start when the addresses changed; the root is reissued only when it is missing, expired or cannot cover a new address, since a new root means trusting the panel again on every device. The router has no real-time clock, so a certificate is never dated before `clockFloor` in that package, and expiry is judged only by a clock past it.

One port serves both protocols: `SplitTLS` sorts each connection by its first byte and hands TLS to one listener and plain http to another, both served by the same `http.Server`. `redirectToTLS` sends a plain request to `https://` on the same `Host` with 308; `/healthz` and `/metabox-ca.crt` stay on plain http, because scripts poll the first without a trust store and the second is what builds that trust store. The middleware goes after `checkHost`, so a foreign name is refused rather than redirected.

`GET /metabox-ca.crt` returns the root in PEM as `application/x-x509-ca-cert`; it is outside `/api/`, so no session is needed. Only HTTP/1.1 is offered in ALPN: the streams and the Clash API proxy are written for it, and HTTP/2 is a separate change.

## Shutdown

```go
ctx, stop := signal.NotifyContext(context.Background(), os.Interrupt, syscall.SIGTERM)
defer stop()

go func() {
	if err := srv.ListenAndServe(); err != nil && !errors.Is(err, http.ErrServerClosed) {
		log.Error("server stopped", "err", err)
	}
}()

<-ctx.Done()

shutdownCtx, cancel := context.WithTimeout(context.Background(), 10*time.Second)
defer cancel()
if err := srv.Shutdown(shutdownCtx); err != nil {
	log.Error("shutdown did not finish", "err", err)
}
```

`ErrServerClosed` is a normal termination and is not counted as an error. After `Shutdown` the background owners stop too: the confirmation window timer writes its state to disk so that it is replayed after start. A process killed by procd on timeout must leave a state on disk from which the automatic rollback will happen.

## Serving the SPA

Static files are embedded with `go:embed`. The directive cannot reach above its package directory: `apps/web/dist` cannot be reached this way from `apps/metaboxd` or `internal/`. `make daemon` copies the build into `internal/webui/static`, and in git this directory is kept non-empty with a placeholder; otherwise the Go part stops building without Node installed.

Serving rules:

- an unknown path under `/api/` is a 404 with an error body, not `index.html`: otherwise the frontend gets HTML instead of JSON and shows nonsense;
- so is any path under `/.well-known/`: after a 401 on `/mcp` some MCP clients request OAuth metadata there, and the shell with 200 would be read as broken metadata;
- other unknown paths get `index.html` with `Cache-Control: no-cache`, routing is client-side;
- files with a hash in the name get `Cache-Control: public, max-age=31536000, immutable`;
- compression is not computed on the fly: the panel build puts `.br` and `.gz` next to each file, the daemon picks the variant by `Accept-Encoding` and sets `Vary: Accept-Encoding`. Compressing the same file on every request costs router CPU time, and the weaker the hardware, the more often it is spent. Both formats, not only brotli: with HTTPS off the panel is served over plain http, and the browser does not announce `br` on such a connection;
- the content type of a compressed variant comes from the original name: by `.br` it would be detected as a byte stream;
- a `.br` or `.gz` itself is not an address: a direct request gets the shell, otherwise the client would see uncompressed bytes.

The daemon does not run HTTP/2: the TLS config offers only `http/1.1` in ALPN. Enabling it is a separate change with the streams and the Clash API proxy checked under it.

## Clash API proxy

The daemon proxies the sing-box Clash API with `httputil.ReverseProxy`. The response is not buffered: the dashboard reads a stream. The daemon inserts the secret, and it does not go out (see the prohibitions in [ErrorsAndLogging](./ErrorsAndLogging.md)). sing-box being unavailable is a normal response with a state, not a 500: the panel must work while the service is down.

The exception is connections and runtime state. Their shape is not passed through as is: the fork has two sources of this data, and the frontend must not know which one worked. The daemon maps both to its own contract and reports the active source in `GET /api/status`. Other Clash API endpoints (rules, groups, DNS query) stay a pass-through proxy: core data goes out as is. Where a claim comes from is shown by the route explanation endpoints; the proxy does not do that.

An upgrade to WebSocket on the proxy branch is rejected: runtime data goes through the `/api/events` stream, and no second path to the same data is added. The fork returns the `/traffic` and `/memory` streams without an upgrade too, as a line-by-line chunked response, so the daemon has no WebSocket client at all.

## Runtime stream

`GET /api/events` returns `text/event-stream` with the envelope `{topic, seq, data}`; the topics are `traffic`, `memory`, `connections`, `service`, `system`. Rules the stream handler must follow:

- `seq` is shared across all topics and grows without gaps for each reader: by a gap the panel knows an event was lost and requests the state again. The envelope carries no time: the router has no real-time clock.
- Upstreams are held as one set for all readers, not one set per subscription. When the last reader leaves, polling stops.
- A new subscriber gets the last event of each topic immediately, otherwise the screen stays empty until the next poll period.
- The subscriber queue is bounded: overflow drops an event instead of accumulating it. The daemon runs for months, and an unbounded queue is more dangerous than a missed sample.
- The number of readers is bounded by `events.MaxSubscribers`; the next one gets 429 `event_stream_limit` with `Retry-After: 5`. Each event is compacted once at publication and its bytes are shared by all readers: the connections frame is up to ~10 MB, and encoding it per reader multiplies the cost by their number.
- The buffer is flushed through `http.NewResponseController`, not by a cast to `http.Flusher`: middleware wraps `ResponseWriter` in its own type, which lacks the method.

## Log and diagnostics

`GET /api/logs?lines=200&level=info` is the tail of the sing-box log: `{source, since?, entries: [{time?, level?, message}]}`, oldest lines first. Both the tail and live stream hide the credentials, path, query, and fragment of URLs in returned messages. `lines` is from 1 to 1000, `level` is the minimum level `trace`…`panic`, case-insensitive; anything unparsed is 400 `log_query_invalid`. The source cannot be read: 503 `log_unavailable`, the reason stays in the daemon log.

`GET /api/logs/stream?level=` is SSE, the `log` event with `{seq, entry}`. It works like `/api/events` (flush through the controller, a deadline on each write, a comment every 20 seconds, a bounded queue that drops a line and breaks `seq`), but each reader has its own source: a `logread -f` process or file polling. So there are at most four streams, the fifth gets 429 `log_stream_limit` with `Retry-After: 5`. A slot is freed when the client closes the connection; a client that vanished without closing is dropped by the 30-second `TCP_USER_TIMEOUT` that the listener sets on Linux; otherwise a stream with a `logread` process would live until TCP retries are exhausted.

`POST /api/logs/clear` takes `{since}`: a mark before which lines are not shown, and with a `log.output` file also truncation. A file outside the allowed directories is 409 `log_clear_forbidden`. What exactly is cleared: [DeviceIO](./DeviceIO.md), "sing-box log".

`GET /api/diag?proxy=<node>` is a report `{checks: [{name, status, reason?, detail?, missing?, delay_ms?}]}` in a fixed order. `status` is `ok`, `fail` or `skipped`; a failed check is a report row, not an HTTP code. The panel picks the row text by `name` and `reason`, `detail` is a detail in the operator's language from `-lang`, with the original error under the daemon's words. What is checked: [DeviceIO](./DeviceIO.md), "Dataplane diagnostics".

`GET /api/diag/bundle?lines=200&level=&proxy=&trace=false` assembles and returns a `contract.DiagnosticBundle` (`Cache-Control: no-store`): read-only troubleshooting snapshot with top-level envelope `kind: "metabox.diagnostic-bundle"`, `bundle_version: 1`, `restorable: false`, structured privacy disclosure, and named sections (`system`, `settings`, `diagnostics`, `network`, `config`, `logs`, optional `trace`). Unavailable subsystems mark only their own section `unavailable` or `skipped` instead of failing the whole export. Submitting a diagnostic bundle envelope to `POST /api/apply` is rejected before `sing-box check` or disk writes with `422 diagnostic_bundle_not_config`.

`GET /api/diag/trace`, `POST /api/diag/trace`, `POST /api/diag/trace/stop`, and `DELETE /api/diag/trace` (`Cache-Control: no-store`) control the bounded in-memory reproduction trace (`15..300 s`, default `60 s`, `4 KiB`/line, `2,000` entries, `512 KiB` ring buffer, `15`-minute idle release). Starting a trace while one is recording returns `409 trace_in_progress`. Normal verbosity is restored automatically on stop, expiry, clear, or shutdown without modifying saved configuration or restarting the routing service.

## Tests

Rules: [Testing](./Testing.md): `httptest` for the server and for a single handler, fakes instead of domain dependencies.
