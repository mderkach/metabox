package mcp_test

import (
	"bytes"
	"context"
	"crypto/sha256"
	"encoding/json"
	"errors"
	"io"
	"io/fs"
	"log/slog"
	"net/http"
	"net/http/httptest"
	"net/netip"
	"os"
	"path/filepath"
	"slices"
	"strings"
	"sync"
	"testing"
	"time"

	sdk "github.com/modelcontextprotocol/go-sdk/mcp"

	"metabox/internal/apply"
	"metabox/internal/auth"
	"metabox/internal/config"
	"metabox/internal/contract"
	"metabox/internal/dataplane"
	"metabox/internal/devices"
	"metabox/internal/diag"
	"metabox/internal/httpapi"
	"metabox/internal/locale"
	"metabox/internal/logs"
	"metabox/internal/mcp"
	"metabox/internal/route"
	"metabox/internal/singbox"
)

const initializeBody = `{"jsonrpc":"2.0","id":1,"method":"initialize","params":{"protocolVersion":"2025-06-18","capabilities":{},"clientInfo":{"name":"test","version":"1"}}}`

const secretConfig = `{
  // old node: "password": "commented-secret"
  "outbounds": [
    {"type": "shadowsocks", "tag": "ss", "password": "ss-secret", "method": "aes-128-gcm"},
    {"type": "wireguard", "private_key": "wg-secret", "peers": [{"pre_shared_key": "psk-secret"}]}
  ],
  "route": {"rule_set": [{"tag": "ads", "url": "https://lists.example/user:pass@x/ads.srs?token=q-secret"}]},
  "experimental": {"clash_api": {"secret": "clash-secret", "external_ui_download_url": "https://ui.example/"}}
}`

var secretValues = []string{"commented-secret", "ss-secret", "wg-secret", "psk-secret", "q-secret", "clash-secret", "user:pass"}

type memoryStore struct {
	mu   sync.Mutex
	data []byte
}

func (m *memoryStore) ReadMCP(context.Context) ([]byte, error) {
	m.mu.Lock()
	defer m.mu.Unlock()

	if m.data == nil {
		return nil, fs.ErrNotExist
	}

	return m.data, nil
}

func (m *memoryStore) WriteMCP(_ context.Context, data []byte) error {
	m.mu.Lock()
	defer m.mu.Unlock()

	m.data = data

	return nil
}

type fakeRuntime struct {
	mu        sync.Mutex
	responses map[string]string
	requested []string
}

func (f *fakeRuntime) Snapshot(_ context.Context, path string) (json.RawMessage, error) {
	f.mu.Lock()
	defer f.mu.Unlock()

	f.requested = append(f.requested, path)

	body, ok := f.responses[path]
	if !ok {
		return nil, errors.New("no such path")
	}

	return json.RawMessage(body), nil
}

func newRuntime() *fakeRuntime {
	return &fakeRuntime{responses: map[string]string{
		"/connections": `{"connections":[
			{"id":"c1","chains":["node-a","proxy"],"rule":"domain_suffix=[example.com] => route(proxy)",
			 "metadata":{"network":"tcp","sourceIP":"192.168.1.10","destinationIP":"93.184.216.34","destinationPort":"443","host":"www.example.com"}},
			{"id":"c2","chains":["direct"],"rule":"final",
			 "metadata":{"network":"udp","sourceIP":"192.168.1.20","destinationIP":"1.1.1.1","destinationPort":"443","host":"other.org"}}
		]}`,
		"/rules": `{"rules":[{"type":"default","payload":"domain_suffix=[example.com]","proxy":"route(proxy)"}]}`,
		"/proxies": `{"proxies":{
			"proxy":{"type":"Selector","now":"node-a","all":["node-a","node-b"],"history":[]},
			"node-a":{"type":"Shadowsocks","history":[{"time":"2026-10-20T10:00:00Z","delay":120}]},
			"node-b":{"type":"VLESS","history":[]}
		}}`,
	}}
}

type fakeConfig struct{}

func (fakeConfig) Read(context.Context) ([]byte, error) { return nil, config.ErrNoConfig }

func (fakeConfig) LastRunningSum(context.Context) (string, error) { return "", nil }

func (fakeConfig) ReadLists(context.Context) (map[string][]byte, error) {
	return map[string][]byte{}, nil
}

func (fakeConfig) ListStats(context.Context) (map[string]config.ListStat, error) {
	return map[string]config.ListStat{}, nil
}

func (fakeConfig) ListSums(context.Context) (map[string]string, error) {
	return map[string]string{}, nil
}

func (fakeConfig) Versions(context.Context) ([]config.Version, error) {
	return []config.Version{{ID: 2, Size: int64(len(secretConfig)), Sum: "abc"}}, nil
}

func (c fakeConfig) History(ctx context.Context) ([]config.Version, []config.SkippedVersion, error) {
	versions, err := c.Versions(ctx)

	return versions, nil, err
}

func (fakeConfig) ReadVersion(_ context.Context, id int) ([]byte, error) {
	if id != 2 {
		return nil, config.ErrNoVersion
	}

	return []byte(secretConfig), nil
}

func (fakeConfig) ReadVersionLists(context.Context, int) (map[string][]byte, error) {
	return nil, config.ErrNoVersionLists
}

type idleApplier struct{}

func (idleApplier) Start(context.Context, []byte, apply.Lists, string, string) (apply.Transaction, error) {
	return apply.Transaction{}, errors.New("not used")
}

func (idleApplier) Confirm(context.Context, string) (apply.Transaction, error) {
	return apply.Transaction{}, apply.ErrNothingToConfirm
}

func (idleApplier) Current() apply.Transaction { return apply.Transaction{} }

type fakeLogs struct {
	mu     sync.Mutex
	panics int
	level  logs.Level
	lines  int
}

func (f *fakeLogs) Tail(_ context.Context, n int, minLevel logs.Level) (logs.Snapshot, error) {
	f.mu.Lock()
	defer f.mu.Unlock()

	if f.panics > 0 {
		f.panics--
		panic("log reader broke")
	}

	f.level, f.lines = minLevel, n

	return logs.Snapshot{Source: logs.SourceLogread, Entries: []logs.Entry{
		{Time: "2026-10-23T10:00:00Z", Level: logs.LevelWarn, Message: `initialize rule-set[ads]: Get "https://h.example/ads.srs?token=t1": dial failed`},
	}}, nil
}

func (f *fakeLogs) last() (logs.Level, int) {
	f.mu.Lock()
	defer f.mu.Unlock()

	return f.level, f.lines
}

type fakeDiag struct {
	mu    sync.Mutex
	proxy string
}

func (f *fakeDiag) Observe(_ context.Context, proxy string) (diag.Report, error) {
	f.mu.Lock()
	f.proxy = proxy
	f.mu.Unlock()

	return diag.Report{Checks: []diag.Check{{Name: diag.NameProxy, Status: diag.StatusSkipped, Reason: diag.ReasonProxyUnset}}}, nil
}

type fakeDevices struct{}

func (fakeDevices) List(context.Context) ([]devices.Device, error) {
	return []devices.Device{{IP: "192.168.1.20", MAC: "aa:bb:cc:dd:ee:ff", Name: "tv"}}, nil
}

type bench struct {
	t       *testing.T
	srv     *httptest.Server
	access  *mcp.Access
	runtime *fakeRuntime
	logs    *fakeLogs
	diag    *fakeDiag
	logBuf  *syncBuffer
}

type syncBuffer struct {
	mu  sync.Mutex
	buf bytes.Buffer
}

func (b *syncBuffer) Write(p []byte) (int, error) {
	b.mu.Lock()
	defer b.mu.Unlock()

	return b.buf.Write(p)
}

func (b *syncBuffer) String() string {
	b.mu.Lock()
	defer b.mu.Unlock()

	return b.buf.String()
}

func newBench(t *testing.T, guard httpapi.Guard, store mcp.Store) *bench {
	t.Helper()

	return newBenchIn(t, guard, store, locale.English, nil)
}

// newBenchIn wires the tools; diagnoser nil means the recording fake.
func newBenchIn(t *testing.T, guard httpapi.Guard, store mcp.Store, lang locale.Lang, diagnoser mcp.Diagnoser) *bench {
	t.Helper()

	access, err := mcp.NewAccess(t.Context(), store)
	if err != nil {
		t.Fatalf("access: %v", err)
	}

	b := &bench{t: t, access: access, runtime: newRuntime(), logs: &fakeLogs{}, diag: &fakeDiag{proxy: "unset"}, logBuf: &syncBuffer{}}
	if diagnoser == nil {
		diagnoser = b.diag
	}
	log := slog.New(slog.NewTextHandler(b.logBuf, &slog.HandlerOptions{Level: slog.LevelDebug}))

	server := mcp.New(access, log, mcp.Options{
		Lang:           lang,
		Version:        "test",
		SingboxVersion: "1.14.1",
		Service: func(context.Context) (json.RawMessage, error) {
			return json.RawMessage(`{"status":"running","uptime":5,"binary":"1.14.1","managed":true}`), nil
		},
		Runtime: b.runtime,
		Explain: route.NewExplainer(b.runtime, lang),
		Config:  fakeConfig{},
		Devices: fakeDevices{},
		Logs:    b.logs,
		Diag:    diagnoser,
	})

	opts := httpapi.Options{Version: "test", MCP: server}
	if guard != nil {
		opts.Auth = guard
	}

	b.srv = httptest.NewServer(httpapi.NewServer(idleApplier{}, fakeConfig{}, log, opts))
	t.Cleanup(b.srv.Close)

	return b
}

func (b *bench) enable() string {
	b.t.Helper()

	token, err := b.access.Issue(b.t.Context())
	if err != nil {
		b.t.Fatalf("issue: %v", err)
	}

	return token
}

type reply struct {
	status int
	header http.Header
	body   []byte
}

func (b *bench) post(path string, header map[string]string, body string) reply {
	b.t.Helper()

	return b.send(http.MethodPost, path, header, body)
}

func (b *bench) send(method, path string, header map[string]string, body string) reply {
	b.t.Helper()

	req, err := http.NewRequestWithContext(b.t.Context(), method, b.srv.URL+path, strings.NewReader(body))
	if err != nil {
		b.t.Fatal(err)
	}

	req.Header.Set("Content-Type", "application/json")
	req.Header.Set("Accept", "application/json, text/event-stream")

	for k, v := range header {
		if k == "Host" {
			req.Host = v

			continue
		}

		req.Header.Set(k, v)
	}

	resp, err := b.srv.Client().Do(req)
	if err != nil {
		b.t.Fatal(err)
	}
	defer func() { _ = resp.Body.Close() }()

	data, err := io.ReadAll(resp.Body)
	if err != nil {
		b.t.Fatal(err)
	}

	return reply{status: resp.StatusCode, header: resp.Header, body: data}
}

type tokenTransport struct {
	token string
	next  http.RoundTripper
}

func (t tokenTransport) RoundTrip(r *http.Request) (*http.Response, error) {
	r = r.Clone(r.Context())
	r.Header.Set("Authorization", "Bearer "+t.token)

	return t.next.RoundTrip(r)
}

func (b *bench) session(token string) *sdk.ClientSession {
	b.t.Helper()

	client := sdk.NewClient(&sdk.Implementation{Name: "test", Version: "1"}, nil)
	session, err := client.Connect(b.t.Context(), &sdk.StreamableClientTransport{
		Endpoint:             b.srv.URL + "/mcp",
		HTTPClient:           &http.Client{Transport: tokenTransport{token: token, next: b.srv.Client().Transport}},
		DisableStandaloneSSE: true,
		MaxRetries:           -1,
	}, nil)
	if err != nil {
		b.t.Fatalf("connect: %v", err)
	}
	b.t.Cleanup(func() { _ = session.Close() })

	return session
}

func call[Out any](t *testing.T, session *sdk.ClientSession, name string, args any) Out {
	t.Helper()

	result, err := session.CallTool(t.Context(), &sdk.CallToolParams{Name: name, Arguments: args})
	if err != nil {
		t.Fatalf("%s: %v", name, err)
	}

	if result.IsError {
		t.Fatalf("%s: tool error %v", name, text(result))
	}

	raw, err := json.Marshal(result.StructuredContent)
	if err != nil {
		t.Fatalf("%s: %v", name, err)
	}

	var out Out
	if err := json.Unmarshal(raw, &out); err != nil {
		t.Fatalf("%s: decode %s: %v", name, raw, err)
	}

	return out
}

func text(result *sdk.CallToolResult) string {
	var parts []string

	for _, c := range result.Content {
		if tc, ok := c.(*sdk.TextContent); ok {
			parts = append(parts, tc.Text)
		}
	}

	return strings.Join(parts, "\n")
}

func TestEndpointIsUnknownPathWhileOff(t *testing.T) {
	b := newBench(t, nil, &memoryStore{})

	resp := b.send(http.MethodGet, "/mcp", nil, "")
	unknown := b.send(http.MethodGet, "/no-such-page", nil, "")

	if resp.status != unknown.status || !bytes.Equal(resp.body, unknown.body) {
		t.Errorf("/mcp answered %d %q, an unknown path %d %q", resp.status, resp.body, unknown.status, unknown.body)
	}
}

func TestEndpointRequiresToken(t *testing.T) {
	b := newBench(t, nil, &memoryStore{})
	token := b.enable()

	tests := []struct {
		name   string
		header string
	}{
		{"no token", ""},
		{"wrong token", "Bearer " + token + "x"},
		{"other scheme", "Basic " + token},
	}

	for _, tt := range tests {
		t.Run(tt.name, func(t *testing.T) {
			header := map[string]string{}
			if tt.header != "" {
				header["Authorization"] = tt.header
			}

			resp := b.post("/mcp", header, initializeBody)
			if resp.status != http.StatusUnauthorized {
				t.Fatalf("status %d, want 401", resp.status)
			}

			if got := resp.header.Get("WWW-Authenticate"); got != "Bearer" {
				t.Errorf("WWW-Authenticate %q, want Bearer", got)
			}
		})
	}
}

func TestEndpointChecksOriginAndHost(t *testing.T) {
	b := newBench(t, nil, &memoryStore{})
	auth := "Bearer " + b.enable()

	tests := []struct {
		name   string
		header map[string]string
		want   int
	}{
		{"no origin is accepted", map[string]string{"Authorization": auth}, http.StatusOK},
		{"own origin is accepted", map[string]string{"Authorization": auth, "Origin": b.srv.URL}, http.StatusOK},
		{"foreign origin", map[string]string{"Authorization": auth, "Origin": "http://evil.example"}, http.StatusForbidden},
		{"foreign origin without token", map[string]string{"Origin": "http://evil.example"}, http.StatusForbidden},
		{"foreign host", map[string]string{"Authorization": auth, "Host": "evil.example"}, http.StatusForbidden},
	}

	for _, tt := range tests {
		t.Run(tt.name, func(t *testing.T) {
			if resp := b.post("/mcp", tt.header, initializeBody); resp.status != tt.want {
				t.Errorf("status %d, want %d", resp.status, tt.want)
			}
		})
	}
}

type memoryAuthStore struct{ data, sessions []byte }

func (m *memoryAuthStore) ReadAuth(context.Context) ([]byte, error) {
	if m.data == nil {
		return nil, fs.ErrNotExist
	}

	return m.data, nil
}

func (m *memoryAuthStore) WriteAuth(_ context.Context, data []byte) error {
	m.data = data

	return nil
}

func (m *memoryAuthStore) ReadSessions(context.Context) ([]byte, error) {
	if m.sessions == nil {
		return nil, fs.ErrNotExist
	}

	return m.sessions, nil
}

func (m *memoryAuthStore) WriteSessions(_ context.Context, data []byte) error {
	m.sessions = data

	return nil
}

func TestTokenAndPanelSessionDoNotOpenEachOther(t *testing.T) {
	guard, err := auth.New(t.Context(), &memoryAuthStore{}, auth.Options{Iterations: 1000})
	if err != nil {
		t.Fatalf("guard: %v", err)
	}

	session, err := guard.SetPassword(t.Context(), netip.Addr{}, "", "", "correct horse")
	if err != nil {
		t.Fatalf("password: %v", err)
	}

	b := newBench(t, guard, &memoryStore{})
	token := b.enable()

	t.Run("panel session does not open the endpoint", func(t *testing.T) {
		resp := b.post("/mcp", map[string]string{"Cookie": "metabox_session=" + session}, initializeBody)
		if resp.status != http.StatusUnauthorized {
			t.Errorf("status %d, want 401", resp.status)
		}
	})

	t.Run("token does not open the panel API", func(t *testing.T) {
		req, err := http.NewRequestWithContext(t.Context(), http.MethodGet, b.srv.URL+"/api/status", nil)
		if err != nil {
			t.Fatal(err)
		}
		req.Header.Set("Authorization", "Bearer "+token)

		resp, err := b.srv.Client().Do(req)
		if err != nil {
			t.Fatal(err)
		}
		defer func() { _ = resp.Body.Close() }()

		if resp.StatusCode != http.StatusUnauthorized {
			t.Errorf("status %d, want 401", resp.StatusCode)
		}
	})

	b.session(token)
}

func TestToolsAreReadOnly(t *testing.T) {
	b := newBench(t, nil, &memoryStore{})
	session := b.session(b.enable())

	result, err := session.ListTools(t.Context(), nil)
	if err != nil {
		t.Fatalf("list: %v", err)
	}

	want := []string{
		"metabox_config_field", "metabox_config_version", "metabox_config_versions", "metabox_connections", "metabox_diagnostics",
		"metabox_explain_domain", "metabox_log_tail", "metabox_proxies", "metabox_status",
	}

	var names []string

	for _, tool := range result.Tools {
		names = append(names, tool.Name)

		a := tool.Annotations
		if a == nil || !a.ReadOnlyHint || a.DestructiveHint == nil || *a.DestructiveHint {
			t.Errorf("%s: annotations %+v, want read-only and not destructive", tool.Name, a)
		}
	}

	slices.Sort(names)
	if !slices.Equal(names, want) {
		t.Errorf("tools %v, want %v", names, want)
	}
}

func TestPanicInToolIsAToolError(t *testing.T) {
	b := newBench(t, nil, &memoryStore{})
	b.logs.panics = 1
	session := b.session(b.enable())

	result, err := session.CallTool(t.Context(), &sdk.CallToolParams{Name: "metabox_log_tail"})
	if err != nil {
		t.Fatalf("call: %v", err)
	}

	if !result.IsError {
		t.Fatal("panicking tool did not return a tool error")
	}

	if strings.Contains(text(result), "log reader broke") {
		t.Errorf("panic value leaked to the agent: %q", text(result))
	}

	out := call[struct {
		Entries []logs.Entry `json:"entries"`
	}](t, session, "metabox_log_tail", nil)
	if len(out.Entries) != 1 {
		t.Errorf("entries after the panic %v, want one", out.Entries)
	}
}

func TestLogTailMasksURLs(t *testing.T) {
	b := newBench(t, nil, &memoryStore{})
	session := b.session(b.enable())

	out := call[struct {
		Source  logs.Source  `json:"source"`
		Entries []logs.Entry `json:"entries"`
	}](t, session, "metabox_log_tail", nil)

	want := logs.Entry{Time: "2026-10-23T10:00:00Z", Level: logs.LevelWarn, Message: `initialize rule-set[ads]: Get "https://h.example/••••••": dial failed`}
	if out.Source != logs.SourceLogread || len(out.Entries) != 1 || out.Entries[0] != want {
		t.Errorf("tail %+v, want source %q and %+v", out, logs.SourceLogread, want)
	}
}

func TestToolCallLogsOneLineWithoutArguments(t *testing.T) {
	b := newBench(t, nil, &memoryStore{})
	session := b.session(b.enable())

	call[map[string]any](t, session, "metabox_connections", map[string]any{"host": "private-name.example"})

	var lines []string

	for line := range strings.Lines(b.logBuf.String()) {
		if strings.Contains(line, "tool=metabox_connections") {
			lines = append(lines, line)
		}
	}

	if len(lines) != 1 {
		t.Fatalf("log lines for the call %q, want one", lines)
	}

	for _, attr := range []string{"addr=127.0.0.1:", "duration_ms="} {
		if !strings.Contains(lines[0], attr) {
			t.Errorf("log line %q has no %s", lines[0], attr)
		}
	}

	if strings.Contains(b.logBuf.String(), "private-name") {
		t.Error("tool arguments got into the log")
	}
}

func TestConfigVersionComesBackMasked(t *testing.T) {
	b := newBench(t, nil, &memoryStore{})
	session := b.session(b.enable())

	out := call[struct {
		ID      int    `json:"id"`
		Content string `json:"content"`
	}](t, session, "metabox_config_version", map[string]any{"id": 2})

	for _, secret := range secretValues {
		if strings.Contains(out.Content, secret) {
			t.Errorf("content holds %q:\n%s", secret, out.Content)
		}
	}

	for _, kept := range []string{`"https://lists.example/••••••"`, `"https://ui.example/"`, `"aes-128-gcm"`} {
		if !strings.Contains(out.Content, kept) {
			t.Errorf("content lacks %s:\n%s", kept, out.Content)
		}
	}

	if !json.Valid([]byte(out.Content)) {
		t.Errorf("masked content is not JSON:\n%s", out.Content)
	}
}

func TestStatusNamesPermissions(t *testing.T) {
	b := newBench(t, nil, &memoryStore{})
	session := b.session(b.enable())

	out := call[struct {
		DaemonVersion string                   `json:"daemon_version"`
		Core          contract.Core            `json:"core"`
		Service       *contract.Service        `json:"service"`
		Runtime       contract.Runtime         `json:"runtime"`
		Permissions   []contract.MCPPermission `json:"permissions"`
	}](t, session, "metabox_status", nil)

	if !slices.Equal(out.Permissions, []contract.MCPPermission{contract.MCPRead}) {
		t.Errorf("permissions %v, want [read]", out.Permissions)
	}

	if out.Service == nil || out.Service.Status != "running" || !out.Service.Managed {
		t.Errorf("service %+v, want running and managed", out.Service)
	}

	if out.DaemonVersion != "test" || out.Runtime.Connections != contract.SourceClashAPI {
		t.Errorf("status %+v", out)
	}

	if out.Core.Type != "sing-box" || out.Core.Variant != "" || out.Core.Version != "1.14.1" || out.Core.Build != nil {
		t.Errorf("core %+v, want sing-box 1.14.1 upstream without a read build", out.Core)
	}
}

func TestConnectionsFilter(t *testing.T) {
	b := newBench(t, nil, &memoryStore{})
	session := b.session(b.enable())

	tests := []struct {
		name string
		args map[string]any
		want []string
	}{
		{"no filter", nil, []string{"c1", "c2"}},
		{"host", map[string]any{"host": "EXAMPLE"}, []string{"c1"}},
		{"device by name", map[string]any{"device": "tv"}, []string{"c2"}},
		{"device by address", map[string]any{"device": "192.168.1.10"}, []string{"c1"}},
		{"rule", map[string]any{"rule": "example.com"}, []string{"c1"}},
		{"final", map[string]any{"rule": "final"}, []string{"c2"}},
		{"chain", map[string]any{"chain": "node-a"}, []string{"c1"}},
		{"network", map[string]any{"network": "udp"}, []string{"c2"}},
		{"limit", map[string]any{"limit": 1}, []string{"c1"}},
		{"nothing matches", map[string]any{"host": "absent.example"}, []string{}},
	}

	for _, tt := range tests {
		t.Run(tt.name, func(t *testing.T) {
			out := call[struct {
				Total       int `json:"total"`
				Connections []struct {
					ID string `json:"id"`
				} `json:"connections"`
			}](t, session, "metabox_connections", tt.args)

			ids := []string{}
			for _, c := range out.Connections {
				ids = append(ids, c.ID)
			}

			if !slices.Equal(ids, tt.want) {
				t.Errorf("connections %v, want %v", ids, tt.want)
			}
		})
	}
}

func TestExplainDomain(t *testing.T) {
	b := newBench(t, nil, &memoryStore{})
	session := b.session(b.enable())

	type explained struct {
		Found  bool `json:"found"`
		Routes []struct {
			ConnectionID string      `json:"connection_id"`
			Match        route.Match `json:"match"`
			Chain        route.Chain `json:"chain"`
		} `json:"routes"`
	}

	t.Run("live connection", func(t *testing.T) {
		out := call[explained](t, session, "metabox_explain_domain", map[string]any{"domain": "example.com"})

		if !out.Found || len(out.Routes) != 1 {
			t.Fatalf("explanation %+v, want one route", out)
		}

		got := out.Routes[0]
		if got.ConnectionID != "c1" || got.Match.Kind != route.KindRule || got.Match.Index == nil || *got.Match.Index != 0 {
			t.Errorf("route %+v, want rule 0 for c1", got)
		}

		if !slices.Equal(got.Chain.Nodes, []string{"node-a", "proxy"}) {
			t.Errorf("chain %v", got.Chain.Nodes)
		}
	})

	t.Run("no live connection is not a guess", func(t *testing.T) {
		out := call[explained](t, session, "metabox_explain_domain", map[string]any{"domain": "example.net"})

		if out.Found || len(out.Routes) != 0 {
			t.Errorf("explanation %+v, want not found", out)
		}
	})
}

func TestProxiesDoNotRunLatencyCheck(t *testing.T) {
	b := newBench(t, nil, &memoryStore{})
	session := b.session(b.enable())

	out := call[struct {
		Groups []struct {
			Name    string   `json:"name"`
			Now     string   `json:"now"`
			Members []string `json:"members"`
		} `json:"groups"`
		Nodes []struct {
			Name        string `json:"name"`
			LastDelayMS *int   `json:"last_delay_ms"`
		} `json:"nodes"`
	}](t, session, "metabox_proxies", nil)

	if len(out.Groups) != 1 || out.Groups[0].Now != "node-a" || len(out.Groups[0].Members) != 2 {
		t.Errorf("groups %+v", out.Groups)
	}

	if len(out.Nodes) != 2 || out.Nodes[0].LastDelayMS == nil || *out.Nodes[0].LastDelayMS != 120 || out.Nodes[1].LastDelayMS != nil {
		t.Errorf("nodes %+v", out.Nodes)
	}

	b.runtime.mu.Lock()
	requested := slices.Clone(b.runtime.requested)
	b.runtime.mu.Unlock()

	for _, path := range requested {
		if strings.Contains(path, "delay") {
			t.Errorf("latency check requested: %s", path)
		}
	}
}

func TestVersionsLogAndDiagnostics(t *testing.T) {
	b := newBench(t, nil, &memoryStore{})
	session := b.session(b.enable())

	versions := call[struct {
		Versions []config.Version `json:"versions"`
	}](t, session, "metabox_config_versions", nil)
	if len(versions.Versions) != 1 || versions.Versions[0].ID != 2 {
		t.Errorf("versions %+v", versions.Versions)
	}

	call[map[string]any](t, session, "metabox_log_tail", map[string]any{"level": "WARN", "lines": 5000})
	if level, lines := b.logs.last(); level != logs.LevelWarn || lines != logs.MaxLines {
		t.Errorf("tail level %q lines %d, want warn and %d", level, lines, logs.MaxLines)
	}

	result, err := session.CallTool(t.Context(), &sdk.CallToolParams{Name: "metabox_log_tail", Arguments: map[string]any{"level": "loud"}})
	if err != nil || !result.IsError {
		t.Errorf("unknown level: result %+v, err %v; want a tool error", result, err)
	}

	report := call[diag.Report](t, session, "metabox_diagnostics", nil)

	b.diag.mu.Lock()
	proxy := b.diag.proxy
	b.diag.mu.Unlock()

	if proxy != "" || len(report.Checks) != 1 {
		t.Errorf("diagnostics ran with node %q, report %+v", proxy, report)
	}

	call[diag.Report](t, session, "metabox_diagnostics", map[string]any{"proxy": "node-a"})

	b.diag.mu.Lock()
	proxy = b.diag.proxy
	b.diag.mu.Unlock()

	if proxy != "node-a" {
		t.Errorf("diagnostics ran with node %q, want node-a", proxy)
	}
}

// noPlane has no dataplane model: every check but the proxy row is skipped.
type noPlane struct{}

func (noPlane) Model(context.Context) (dataplane.Model, error) {
	return dataplane.Model{}, errors.New("no model")
}

func (noPlane) Chains(context.Context) ([]string, dataplane.AppliedReason, error) {
	return nil, "", errors.New("no model")
}

type clashConfig struct{ data []byte }

func (c clashConfig) Read(context.Context) ([]byte, error) { return c.data, nil }

func TestDiagnosticsDoNotRunLatencyCheck(t *testing.T) {
	var (
		mu        sync.Mutex
		requested []string
	)

	clash := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		mu.Lock()
		requested = append(requested, r.URL.Path)
		mu.Unlock()

		if r.URL.Path != "/proxies" {
			w.WriteHeader(http.StatusNotFound)

			return
		}

		_, _ = w.Write([]byte(newRuntime().responses["/proxies"]))
	}))
	t.Cleanup(clash.Close)

	cfg := clashConfig{data: []byte(`{"experimental":{"clash_api":{"external_controller":"` + strings.TrimPrefix(clash.URL, "http://") + `"}}}`)}
	checker := diag.New(noPlane{}, cfg, nil, nil, diag.Options{ProcNet: t.TempDir(), URL: "http://127.0.0.1:1/generate_204", Timeout: 2 * time.Second})

	b := newBenchIn(t, nil, &memoryStore{}, locale.English, checker)
	session := b.session(b.enable())

	tests := []struct {
		name   string
		proxy  string
		status diag.CheckStatus
		reason diag.CheckReason
		delay  int
	}{
		{"recorded latency is reported", "node-a", diag.StatusOK, "", 120},
		{"a node never measured says so", "node-b", diag.StatusSkipped, diag.ReasonNotMeasured, 0},
		{"no node is skipped", "", diag.StatusSkipped, diag.ReasonProxyUnset, 0},
	}

	for _, tt := range tests {
		t.Run(tt.name, func(t *testing.T) {
			report := call[diag.Report](t, session, "metabox_diagnostics", map[string]any{"proxy": tt.proxy})

			i := slices.IndexFunc(report.Checks, func(c diag.Check) bool { return c.Name == diag.NameProxy })
			if i < 0 {
				t.Fatalf("no proxy row in %+v", report.Checks)
			}

			if got := report.Checks[i]; got.Status != tt.status || got.Reason != tt.reason || got.DelayMS != tt.delay {
				t.Errorf("proxy row %+v, want %s %s %d ms", got, tt.status, tt.reason, tt.delay)
			}
		})
	}

	mu.Lock()
	defer mu.Unlock()

	if len(requested) == 0 {
		t.Fatal("the Clash API was never read")
	}

	for _, path := range requested {
		if strings.Contains(path, "/delay") {
			t.Errorf("latency check requested: %s", path)
		}
	}
}

type fieldCondition struct {
	Path   string   `json:"path"`
	Key    string   `json:"key"`
	Values []string `json:"values"`
}

type fieldOut struct {
	Path          string           `json:"path"`
	Type          string           `json:"type"`
	Values        []string         `json:"values"`
	Reference     string           `json:"reference"`
	When          []fieldCondition `json:"when"`
	Doc           string           `json:"doc"`
	Note          string           `json:"note"`
	Label         string           `json:"label"`
	Description   string           `json:"description"`
	Deprecated    *bool            `json:"deprecated"`
	Replacement   string           `json:"replacement"`
	Platform      string           `json:"platform"`
	Source        string           `json:"source"`
	Keys          []string         `json:"keys"`
	SchemaVersion string           `json:"schema_version"`
}

func TestConfigField(t *testing.T) {
	b := newBench(t, nil, &memoryStore{})
	session := b.session(b.enable())

	field := func(t *testing.T, path string) fieldOut {
		t.Helper()

		return call[fieldOut](t, session, "metabox_config_field", map[string]any{"path": path})
	}

	t.Run("empty path lists the top-level keys", func(t *testing.T) {
		out := field(t, "")
		for _, want := range []string{"dns", "outbounds", "route"} {
			if !slices.Contains(out.Keys, want) {
				t.Errorf("top-level keys %v lack %q", out.Keys, want)
			}
		}

		if out.SchemaVersion == "" {
			t.Error("schema version is empty")
		}
	})

	t.Run("index of a real config resolves and carries a note", func(t *testing.T) {
		out := field(t, "dns.rules.0.ip_cidr")
		if out.Path != "dns.rules.*.ip_cidr" || !strings.Contains(out.Type, "string") {
			t.Errorf("got path %q type %q, want dns.rules.*.ip_cidr of strings", out.Path, out.Type)
		}

		want := []fieldCondition{{Path: "dns.rules.*", Key: "type", Values: []string{"default"}}}
		if !slices.EqualFunc(out.When, want, conditionEqual) {
			t.Errorf("when %v, want %v", out.When, want)
		}

		if !strings.Contains(out.Note, "response") {
			t.Errorf("note %q does not explain the response match", out.Note)
		}
	})

	t.Run("reference names the node kind and the action that has it", func(t *testing.T) {
		out := field(t, "route.rules.3.outbound")
		if out.Reference != "outbound" || len(out.When) != 1 || out.When[0].Key != "action" || !slices.Contains(out.When[0].Values, "route") {
			t.Errorf("got reference %q when %v, want outbound under action route", out.Reference, out.When)
		}
	})

	t.Run("discriminator lists its values", func(t *testing.T) {
		out := field(t, "outbounds.*.type")
		if !slices.Contains(out.Values, "vless") || !slices.Contains(out.Values, "urltest") {
			t.Errorf("outbound types %v lack vless or urltest", out.Values)
		}

		if node := field(t, "outbounds.0"); !slices.Contains(node.Keys, "flow") {
			t.Errorf("outbound keys %v lack flow", node.Keys)
		}
	})

	t.Run("recursive rule resolves like the outer rule", func(t *testing.T) {
		out := field(t, "route.rules.0.rules.1.outbound")
		if out.Path != "route.rules.*.rules.*.outbound" || out.Reference != "outbound" {
			t.Errorf("got path %q reference %q, want an outbound reference inside a logical rule", out.Path, out.Reference)
		}
	})

	t.Run("a shared shape keeps the conditions of the form it sits in", func(t *testing.T) {
		out := field(t, "inbounds.0.fallback.host_key")

		found := slices.ContainsFunc(out.When, func(c fieldCondition) bool {
			return c.Path == "inbounds.*" && c.Key == "type" && slices.Equal(c.Values, []string{"ssh"})
		})
		if !found {
			t.Errorf("when %v, want type ssh at inbounds.*", out.When)
		}
	})

	t.Run("map value lists only its own keys", func(t *testing.T) {
		out := field(t, "inbounds.0.fallback_for_alpn.h2")
		if out.Path != "inbounds.*.fallback_for_alpn.{}" || !slices.Contains(out.Keys, "server") || slices.Contains(out.Keys, "host_key") {
			t.Errorf("got path %q keys %v, want the server keys of a fallback target", out.Path, out.Keys)
		}
	})

	t.Run("forms with different values under one key are both reachable", func(t *testing.T) {
		bond := field(t, "outbounds.0.outbounds.0.outbound.type")
		if !slices.Contains(bond.Values, "vless") {
			t.Errorf("bond member outbound types %v lack vless", bond.Values)
		}

		if out := field(t, "outbounds.0.outbounds.0.download_ratio"); out.Path != "outbounds.*.outbounds.*.download_ratio" {
			t.Errorf("got path %q for a bond member field", out.Path)
		}
	})

	t.Run("unknown key is a tool error naming the known prefix", func(t *testing.T) {
		result, err := session.CallTool(t.Context(), &sdk.CallToolParams{
			Name:      "metabox_config_field",
			Arguments: map[string]any{"path": "route.rules.0.nope"},
		})
		if err != nil {
			t.Fatalf("call: %v", err)
		}

		if !result.IsError || !strings.Contains(text(result), `"route.rules.*" has no key "nope"`) {
			t.Errorf("result %q, want a tool error naming route.rules.*", text(result))
		}
	})
}

func TestConfigFieldCatalog(t *testing.T) {
	english := newBenchIn(t, nil, &memoryStore{}, locale.English, nil)
	russian := newBenchIn(t, nil, &memoryStore{}, locale.Russian, nil)
	en := english.session(english.enable())
	ru := russian.session(russian.enable())

	field := func(t *testing.T, session *sdk.ClientSession, path string) fieldOut {
		t.Helper()

		return call[fieldOut](t, session, "metabox_config_field", map[string]any{"path": path})
	}

	t.Run("a remote rule-set field has a localized replacement hint", func(t *testing.T) {
		const path = "route.rule_set.0.download_detour"
		englishField := field(t, en, path)
		russianField := field(t, ru, path)

		for _, out := range []fieldOut{englishField, russianField} {
			if out.Deprecated == nil || !*out.Deprecated || out.Replacement != "http_client" {
				t.Errorf("field metadata %+v does not identify the replacement of the deprecated field", out)
			}

			if out.Reference != "outbound" || !strings.Contains(out.Doc, "Deprecated: use http_client") {
				t.Errorf("existing reference %q and doc %q were not preserved", out.Reference, out.Doc)
			}

			if !strings.Contains(out.Source, "#download_detour") {
				t.Errorf("source %q does not identify the fork's rule-set field", out.Source)
			}
		}

		if englishField.Label == "" || russianField.Label == "" || englishField.Label == russianField.Label {
			t.Errorf("labels got English %q and Russian %q, want localized labels", englishField.Label, russianField.Label)
		}

		if englishField.Description == "" || russianField.Description == "" ||
			englishField.Description == russianField.Description {
			t.Errorf("descriptions got English %q and Russian %q, want localized text",
				englishField.Description, russianField.Description)
		}
	})

	t.Run("same key on a provider keeps its own status", func(t *testing.T) {
		out := field(t, en, "providers.0.download_detour")
		if out.Deprecated != nil || out.Replacement != "" {
			t.Errorf("provider field metadata %+v reports the rule-set deprecation", out)
		}
	})

	t.Run("English description is the fallback and absence stays empty", func(t *testing.T) {
		const documented = "route.rule_set.0.path"
		englishField := field(t, en, documented)
		russianField := field(t, ru, documented)
		if englishField.Description == "" || englishField.Description != russianField.Description {
			t.Errorf("description got English %q and Russian %q, want a shared English fallback",
				englishField.Description, russianField.Description)
		}

		if out := field(t, ru, "route.rule_set.0.type"); out.Description != "" {
			t.Errorf("description %q, want an absent description for the discriminator", out.Description)
		}
	})

	t.Run("the platform restriction comes from the fork docs", func(t *testing.T) {
		out := field(t, en, "route.default_mark")
		if !strings.Contains(strings.ToLower(out.Platform), "linux") {
			t.Errorf("platform %q does not identify the Linux restriction", out.Platform)
		}
	})

	t.Run("ambiguous descriptions and sources stay absent", func(t *testing.T) {
		out := field(t, en, "outbounds.0.outbounds")
		if out.Description != "" || out.Source != "" || out.Note == "" {
			t.Errorf("description %q, source %q, note %q; want only the pre-existing manual note",
				out.Description, out.Source, out.Note)
		}
	})
}

func conditionEqual(a, b fieldCondition) bool {
	return a.Path == b.Path && a.Key == b.Key && slices.Equal(a.Values, b.Values)
}

// A note keyed by a path the reference lacks never reaches the agent, and a note without
// one of the languages reaches it in English only: a fork update that renames the field,
// or a note added in one language, must fail here instead.
func TestFieldNotesNameKnownPathsInBothLanguages(t *testing.T) {
	data, err := os.ReadFile(filepath.Join("..", "..", "..", "..", "tools", "schemagen", "fieldnotes.json"))
	if err != nil {
		t.Fatal(err)
	}

	var catalog struct {
		Notes map[string]map[locale.Lang]string `json:"notes"`
	}
	if err := json.Unmarshal(data, &catalog); err != nil {
		t.Fatalf("parse notes: %v", err)
	}

	for _, lang := range []locale.Lang{locale.English, locale.Russian} {
		b := newBenchIn(t, nil, &memoryStore{}, lang, nil)
		session := b.session(b.enable())

		for path, texts := range catalog.Notes {
			if texts[lang] == "" {
				t.Errorf("note for %q has no %s text", path, lang)

				continue
			}

			out := call[fieldOut](t, session, "metabox_config_field", map[string]any{"path": path})
			if out.Path != path || out.Note != texts[lang] {
				t.Errorf("%s note for %q came back at %q as %q", lang, path, out.Path, out.Note)
			}
		}
	}
}

func TestRegenerateInvalidatesOldToken(t *testing.T) {
	b := newBench(t, nil, &memoryStore{})
	old := b.enable()
	fresh := b.enable()

	if resp := b.post("/mcp", map[string]string{"Authorization": "Bearer " + old}, initializeBody); resp.status != http.StatusUnauthorized {
		t.Errorf("old token: status %d, want 401", resp.status)
	}

	if resp := b.post("/mcp", map[string]string{"Authorization": "Bearer " + fresh}, initializeBody); resp.status != http.StatusOK {
		t.Errorf("new token: status %d, want 200", resp.status)
	}
}

func TestTokenFileHoldsOnlyHash(t *testing.T) {
	stateDir := filepath.Join(t.TempDir(), "metabox")

	store, err := config.NewStore(t.TempDir(), "config.json", stateDir)
	if err != nil {
		t.Fatalf("store: %v", err)
	}

	access, err := mcp.NewAccess(t.Context(), store)
	if err != nil {
		t.Fatalf("access: %v", err)
	}

	token, err := access.Issue(t.Context())
	if err != nil {
		t.Fatalf("issue: %v", err)
	}

	path := filepath.Join(stateDir, "mcp.json")

	info, err := os.Stat(path)
	if err != nil {
		t.Fatalf("stat: %v", err)
	}

	if perm := info.Mode().Perm(); perm != 0o600 {
		t.Errorf("mode %o, want 600", perm)
	}

	data, err := os.ReadFile(path)
	if err != nil {
		t.Fatal(err)
	}

	if strings.Contains(string(data), token) {
		t.Error("token file holds the token itself")
	}

	var rec struct {
		Hash []byte `json:"hash"`
	}
	if err := json.Unmarshal(data, &rec); err != nil {
		t.Fatalf("token file: %v", err)
	}

	if sum := sha256.Sum256([]byte(token)); !bytes.Equal(rec.Hash, sum[:]) {
		t.Error("token file does not hold the token sha256")
	}

	reread, err := mcp.NewAccess(t.Context(), store)
	if err != nil {
		t.Fatalf("reread: %v", err)
	}

	if reread.Permissions(token) == nil {
		t.Error("token does not survive a daemon restart")
	}
}

func TestPanelEndpointsManageToken(t *testing.T) {
	b := newBench(t, nil, &memoryStore{})
	origin := map[string]string{"Origin": b.srv.URL}

	state := func() contract.MCP {
		t.Helper()

		resp, err := b.srv.Client().Get(b.srv.URL + "/api/mcp")
		if err != nil {
			t.Fatal(err)
		}
		defer func() { _ = resp.Body.Close() }()

		var body contract.MCP
		if err := json.NewDecoder(resp.Body).Decode(&body); err != nil {
			t.Fatal(err)
		}

		return body
	}

	if got := state(); got.Enabled || got.Endpoint != "/mcp" {
		t.Errorf("initial state %+v, want disabled at /mcp", got)
	}

	if resp := b.post("/api/mcp/token", nil, ""); resp.status != http.StatusForbidden {
		t.Errorf("token without Origin: status %d, want 403", resp.status)
	}

	resp := b.post("/api/mcp/token", origin, "")
	if resp.status != http.StatusOK {
		t.Fatalf("issue: status %d", resp.status)
	}

	if cache := resp.header.Get("Cache-Control"); cache != "no-store" {
		t.Errorf("Cache-Control %q, want no-store", cache)
	}

	var issued contract.MCPToken
	if err := json.Unmarshal(resp.body, &issued); err != nil {
		t.Fatal(err)
	}

	if issued.Token == "" || !slices.Equal(issued.Permissions, []contract.MCPPermission{contract.MCPRead}) {
		t.Errorf("issued %+v", issued)
	}

	if got := state(); !got.Enabled {
		t.Error("MCP not enabled after issuing a token")
	}

	b.session(issued.Token)

	req, err := http.NewRequestWithContext(t.Context(), http.MethodDelete, b.srv.URL+"/api/mcp/token", nil)
	if err != nil {
		t.Fatal(err)
	}
	req.Header.Set("Origin", b.srv.URL)

	del, err := b.srv.Client().Do(req)
	if err != nil {
		t.Fatal(err)
	}
	_ = del.Body.Close()

	if del.StatusCode != http.StatusNoContent {
		t.Fatalf("disable: status %d, want 204", del.StatusCode)
	}

	resp = b.send(http.MethodGet, "/mcp", map[string]string{"Authorization": "Bearer " + issued.Token}, "")
	if unknown := b.send(http.MethodGet, "/no-such-page", nil, ""); resp.status != unknown.status {
		t.Errorf("after disable: status %d, an unknown path %d", resp.status, unknown.status)
	}
}

// newBareBench serves only the tools the given options enable, behind a panel server
// with the given options.
func newBareBench(t *testing.T, store mcp.Store, opts mcp.Options, panel httpapi.Options) *bench {
	t.Helper()

	access, err := mcp.NewAccess(t.Context(), store)
	if err != nil {
		t.Fatalf("access: %v", err)
	}

	b := &bench{t: t, access: access, logBuf: &syncBuffer{}}
	log := slog.New(slog.NewTextHandler(b.logBuf, &slog.HandlerOptions{Level: slog.LevelDebug}))

	panel.Version = "test"
	panel.MCP = mcp.New(access, log, opts)
	b.srv = httptest.NewServer(httpapi.NewServer(idleApplier{}, fakeConfig{}, log, panel))
	t.Cleanup(b.srv.Close)

	return b
}

type fakePlane struct {
	snap dataplane.Snapshot
	err  error
}

func (f fakePlane) Snapshot(context.Context) (dataplane.Snapshot, error) { return f.snap, f.err }

func TestStatusNamesRoutingMode(t *testing.T) {
	type routing struct {
		Read    bool   `json:"read"`
		Enabled bool   `json:"enabled"`
		Mode    string `json:"mode"`
	}

	tests := []struct {
		name  string
		plane fakePlane
		want  routing
	}{
		{
			"the section from UCI",
			fakePlane{snap: dataplane.Snapshot{Exists: true, Type: "dataplane", Options: map[string][]string{"enabled": {"0"}, "acl_mode": {"all"}}}},
			routing{Read: true, Enabled: false, Mode: "all"},
		},
		{"an unread section", fakePlane{err: errors.New("uci failed")}, routing{}},
	}

	for _, tt := range tests {
		t.Run(tt.name, func(t *testing.T) {
			b := newBareBench(t, &memoryStore{}, mcp.Options{Version: "test", Dataplane: tt.plane}, httpapi.Options{})
			session := b.session(b.enable())

			out := call[struct {
				Routing routing `json:"routing"`
			}](t, session, "metabox_status", nil)

			if out.Routing != tt.want {
				t.Errorf("routing %+v, want %+v", out.Routing, tt.want)
			}
		})
	}
}

func TestFailedToolCallLogsTheReason(t *testing.T) {
	b := newBench(t, nil, &memoryStore{})
	session := b.session(b.enable())

	result, err := session.CallTool(t.Context(), &sdk.CallToolParams{Name: "metabox_config_version", Arguments: map[string]any{"id": 7}})
	if err != nil {
		t.Fatalf("call: %v", err)
	}

	if !result.IsError {
		t.Fatal("reading a missing version did not return a tool error")
	}

	var lines []string

	for line := range strings.Lines(b.logBuf.String()) {
		if strings.Contains(line, "tool=metabox_config_version") {
			lines = append(lines, line)
		}
	}

	if len(lines) != 1 {
		t.Fatalf("log lines for the call %q, want one", lines)
	}

	for _, attr := range []string{"addr=127.0.0.1:", "duration_ms=", `err="no config version"`} {
		if !strings.Contains(lines[0], attr) {
			t.Errorf("log line %q has no %s", lines[0], attr)
		}
	}
}

// The server has neither a config reader nor a runtime, and the reference still answers:
// it does not read the config on the router.
func TestConfigFieldNeedsNoConfig(t *testing.T) {
	b := newBareBench(t, &memoryStore{}, mcp.Options{Version: "test"}, httpapi.Options{})
	session := b.session(b.enable())

	list, err := session.ListTools(t.Context(), nil)
	if err != nil {
		t.Fatalf("list: %v", err)
	}

	for _, tool := range list.Tools {
		if tool.Name == "metabox_config_version" {
			t.Fatal("the bench offers a config reader")
		}
	}

	out := call[fieldOut](t, session, "metabox_config_field", map[string]any{"path": "route.rules.3.outbound"})
	if out.Path != "route.rules.*.outbound" || out.Reference != "outbound" {
		t.Errorf("got path %q reference %q, want route.rules.*.outbound naming an outbound", out.Path, out.Reference)
	}
}

type recordingService struct {
	mu    sync.Mutex
	calls []string
}

func (s *recordingService) record(call string) error {
	s.mu.Lock()
	defer s.mu.Unlock()

	s.calls = append(s.calls, call)

	return nil
}

func (s *recordingService) State(context.Context) (singbox.State, error) {
	return singbox.State{Running: true}, nil
}

func (s *recordingService) Start(context.Context) error   { return s.record("start") }
func (s *recordingService) Stop(context.Context) error    { return s.record("stop") }
func (s *recordingService) Restart(context.Context) error { return s.record("restart") }

func (s *recordingService) recorded() []string {
	s.mu.Lock()
	defer s.mu.Unlock()

	return slices.Clone(s.calls)
}

func TestTurningMCPOnAndOffRestartsNothing(t *testing.T) {
	singboxService, daemon := &recordingService{}, &recordingService{}
	b := newBareBench(t, &memoryStore{}, mcp.Options{Version: "test"}, httpapi.Options{Service: singboxService, Restart: daemon})
	origin := map[string]string{"Origin": b.srv.URL}

	for _, step := range []string{"enable", "regenerate"} {
		resp := b.post("/api/mcp/token", origin, "")
		if resp.status != http.StatusOK {
			t.Fatalf("%s: status %d", step, resp.status)
		}

		var issued contract.MCPToken
		if err := json.Unmarshal(resp.body, &issued); err != nil {
			t.Fatal(err)
		}

		b.session(issued.Token)
	}

	if resp := b.send(http.MethodDelete, "/api/mcp/token", origin, ""); resp.status != http.StatusNoContent {
		t.Fatalf("disable: status %d, want 204", resp.status)
	}

	if calls := singboxService.recorded(); len(calls) != 0 {
		t.Errorf("sing-box service calls %v, want none", calls)
	}

	if calls := daemon.recorded(); len(calls) != 0 {
		t.Errorf("daemon restarts %v, want none", calls)
	}
}

// Removing the token file over SSH and restarting the daemon turns MCP off without
// reinstalling the package.
func TestRemovingTheTokenFileTurnsMCPOff(t *testing.T) {
	stateDir := filepath.Join(t.TempDir(), "metabox")

	store, err := config.NewStore(t.TempDir(), "config.json", stateDir)
	if err != nil {
		t.Fatalf("store: %v", err)
	}

	token := newBareBench(t, store, mcp.Options{Version: "test"}, httpapi.Options{}).enable()

	if err := os.Remove(filepath.Join(stateDir, "mcp.json")); err != nil {
		t.Fatalf("remove the token file: %v", err)
	}

	b := newBareBench(t, store, mcp.Options{Version: "test"}, httpapi.Options{})

	var state contract.MCP
	if err := json.Unmarshal(b.send(http.MethodGet, "/api/mcp", nil, "").body, &state); err != nil {
		t.Fatal(err)
	}

	if state.Enabled {
		t.Error("the panel shows MCP on after the token file was removed")
	}

	resp := b.send(http.MethodGet, "/mcp", map[string]string{"Authorization": "Bearer " + token}, "")
	if unknown := b.send(http.MethodGet, "/no-such-page", nil, ""); resp.status != unknown.status || !bytes.Equal(resp.body, unknown.body) {
		t.Errorf("/mcp answered %d %q, an unknown path %d %q", resp.status, resp.body, unknown.status, unknown.body)
	}
}

func TestStatusReflectsLiveCoreBuild(t *testing.T) {
	liveVersion := "1.14.3-extended-2.7.3"
	liveTags := []string{"with_quic"}

	b := newBareBench(t, &memoryStore{}, mcp.Options{
		Version:        "0.2.0",
		SingboxVersion: "1.14.3-extended-2.7.3",
		SingboxTags:    []string{"with_quic"},
		LiveCoreBuild: func() (string, []string) {
			return liveVersion, liveTags
		},
	}, httpapi.Options{})
	session := b.session(b.enable())

	liveVersion = "1.14.10-extended-2.7.6"
	liveTags = []string{"with_quic", "with_utls"}

	out := call[struct {
		Core           contract.Core `json:"core"`
		SingboxVersion string        `json:"singbox_version"`
		SingboxTags    []string      `json:"singbox_tags"`
	}](t, session, "metabox_status", nil)

	if out.Core.Version != "1.14.10-extended-2.7.6" || out.Core.Variant != "extended" || out.SingboxVersion != "1.14.10-extended-2.7.6" {
		t.Fatalf("metabox_status core = %+v, singbox_version = %q", out.Core, out.SingboxVersion)
	}
	if out.Core.Build == nil || len(out.Core.Build.Tags) != 2 || len(out.SingboxTags) != 2 {
		t.Fatalf("metabox_status build tags = %+v / %v", out.Core.Build, out.SingboxTags)
	}
}
