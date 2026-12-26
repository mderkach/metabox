package egress

import (
	"bytes"
	"context"
	"crypto/tls"
	"crypto/x509"
	"encoding/json"
	"errors"
	"fmt"
	"io"
	"net"
	"net/http"
	"net/http/httptest"
	"os"
	"path/filepath"
	"strings"
	"sync"
	"sync/atomic"
	"syscall"
	"testing"
	"time"

	"metabox/internal/cachefile"
	"metabox/internal/config"
	"metabox/internal/dataplane"
)

func TestMain(m *testing.M) {
	if len(os.Args) >= 3 && os.Args[1] == "tools" && os.Args[2] == "connect" {
		os.Exit(runFakeToolsConnect(os.Args[3:]))
	}

	os.Exit(m.Run())
}

// runFakeToolsConnect emulates `sing-box tools connect -c <cfg> -D <dir> -o <tag> <host:port>`
// over stdin/stdout so tests exercise real child-process pipes, keep-alive reuse, staging layout
// and process cleanup without external binaries.
func runFakeToolsConnect(args []string) int {
	var cfgPath, workdir, outbound, target string
	for i := 0; i < len(args); i++ {
		switch args[i] {
		case "-c":
			if i+1 < len(args) {
				cfgPath = args[i+1]
				i++
			}
		case "-D":
			if i+1 < len(args) {
				workdir = args[i+1]
				i++
			}
		case "-o":
			if i+1 < len(args) {
				outbound = args[i+1]
				i++
			}
		default:
			target = args[i]
		}
	}

	if cfgPath == "" || workdir == "" || outbound == "" || target == "" {
		fmt.Fprintf(os.Stderr, "FATAL missing tools connect arguments: %v\n", args)

		return 2
	}

	raw, err := os.ReadFile(cfgPath)
	if err != nil {
		fmt.Fprintf(os.Stderr, "FATAL read staged config: %v\n", err)

		return 1
	}

	var staged struct {
		Log struct {
			Output string `json:"output"`
		} `json:"log"`
		Inbounds     []any `json:"inbounds"`
		Services     []any `json:"services"`
		Experimental struct {
			CacheFile struct {
				Enabled bool   `json:"enabled"`
				Path    string `json:"path"`
			} `json:"cache_file"`
		} `json:"experimental"`
		Route struct {
			DefaultMark uint32 `json:"default_mark"`
		} `json:"route"`
	}
	if err := json.Unmarshal(stripTestLineComments(raw), &staged); err != nil {
		fmt.Fprintf(os.Stderr, "FATAL invalid staged JSON: %v\n", err)

		return 1
	}
	if len(staged.Inbounds) != 0 || len(staged.Services) != 0 {
		fmt.Fprintf(os.Stderr, "FATAL inbounds or services were not stripped\n")

		return 1
	}
	if staged.Log.Output != "" && staged.Log.Output != "stderr" {
		fmt.Fprintf(os.Stderr, "FATAL unexpected staged log.output %q\n", staged.Log.Output)

		return 1
	}

	// Emulate bbolt's exclusive flock on experimental.cache_file during PreStart.
	if staged.Experimental.CacheFile.Enabled {
		cachePath := staged.Experimental.CacheFile.Path
		if !filepath.IsAbs(cachePath) {
			cachePath = filepath.Join(workdir, cachePath)
		}
		f, err := os.OpenFile(cachePath, os.O_RDWR, 0o600)
		if err != nil {
			fmt.Fprintf(os.Stderr, "FATAL open staged cache: %v\n", err)

			return 1
		}
		defer func() { _ = f.Close() }()
		if err := syscall.Flock(int(f.Fd()), syscall.LOCK_EX|syscall.LOCK_NB); err != nil {
			fmt.Fprintf(os.Stderr, "FATAL staged cache is locked: %v\n", err)

			return 1
		}
	}

	if logFile := filepath.Join(workdir, ".connect-log"); fileExists(logFile) {
		entry := fmt.Sprintf("outbound=%s mark=%d cache=%s target=%s\n",
			outbound, staged.Route.DefaultMark, staged.Experimental.CacheFile.Path, target)
		f, err := os.OpenFile(logFile, os.O_WRONLY|os.O_APPEND, 0o600)
		if err == nil {
			_, _ = f.WriteString(entry)
			_ = f.Close()
		}
	}

	if outbound == "fail-dial" {
		fmt.Fprintf(os.Stderr, "FATAL connect to server: proxy unreachable\n")

		return 1
	}
	if strings.HasSuffix(outbound, "/missing-member") {
		fmt.Fprintf(os.Stderr, "FATAL outbound not found: %s\n", outbound)

		return 1
	}

	conn, err := net.DialTimeout("tcp", target, 5*time.Second)
	if err != nil {
		fmt.Fprintf(os.Stderr, "FATAL dial %s: %v\n", target, err)

		return 1
	}
	defer func() { _ = conn.Close() }()

	var wg sync.WaitGroup
	wg.Add(2)
	go func() {
		defer wg.Done()
		_, _ = io.Copy(conn, os.Stdin)
		if tcp, ok := conn.(*net.TCPConn); ok {
			_ = tcp.CloseWrite()
		}
	}()
	go func() {
		defer wg.Done()
		_, _ = io.Copy(os.Stdout, conn)
	}()
	wg.Wait()

	return 0
}

func fileExists(path string) bool {
	_, err := os.Stat(path)

	return err == nil
}

func stripTestLineComments(data []byte) []byte {
	var out bytes.Buffer
	for line := range bytes.SplitSeq(data, []byte("\n")) {
		trimmed := bytes.TrimSpace(line)
		if bytes.HasPrefix(trimmed, []byte("//")) {
			out.WriteByte('\n')

			continue
		}
		out.Write(line)
		out.WriteByte('\n')
	}

	return out.Bytes()
}

type fakePlane struct {
	model dataplane.Model
	err   error
}

func (f fakePlane) Model(context.Context) (dataplane.Model, error) {
	return f.model, f.err
}

type memConfig struct {
	data []byte
	err  error
}

func (m memConfig) Read(context.Context) ([]byte, error) {
	if m.err != nil {
		return nil, m.err
	}

	return bytes.Clone(m.data), nil
}

func TestDirectModeSocketMarkAndInterceptionRefusal(t *testing.T) {
	var hits atomic.Int32
	srv := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, _ *http.Request) {
		hits.Add(1)
		w.WriteHeader(http.StatusNoContent)
	}))
	defer srv.Close()

	linuxSupported := true

	t.Run("attaches self_mark on Linux when interception is enabled", func(t *testing.T) {
		var observedMark atomic.Uint32
		router, err := New(Options{
			Plane: fakePlane{model: dataplane.Model{Enabled: true, SelfMark: 100}},
			Route: DefaultRoute,

			markSupported: &linuxSupported,
			setMark: func(_ uintptr, mark uint32) error {
				observedMark.Store(mark)

				return nil
			},
		})
		if err != nil {
			t.Fatal(err)
		}

		batch, err := router.Open(t.Context())
		if err != nil {
			t.Fatal(err)
		}
		defer func() { _ = batch.Close() }()

		req, err := http.NewRequestWithContext(t.Context(), http.MethodGet, srv.URL, nil)
		if err != nil {
			t.Fatal(err)
		}
		resp, err := batch.Client(5 * time.Second).Do(req)
		if err != nil {
			t.Fatalf("direct request: %v", err)
		}
		_ = resp.Body.Close()

		if got := observedMark.Load(); got != 100 {
			t.Errorf("SO_MARK: got %d, want 100", got)
		}
	})

	t.Run("dials cleanly when interception is disabled without CAP_NET_ADMIN", func(t *testing.T) {
		router, err := New(Options{
			Plane: fakePlane{model: dataplane.Model{Enabled: false, SelfMark: 100}},
			Route: DefaultRoute,

			markSupported: &linuxSupported,
			setMark: func(uintptr, uint32) error {
				return syscall.EPERM
			},
		})
		if err != nil {
			t.Fatal(err)
		}

		batch, err := router.Open(t.Context())
		if err != nil {
			t.Fatal(err)
		}
		defer func() { _ = batch.Close() }()

		req, err := http.NewRequestWithContext(t.Context(), http.MethodGet, srv.URL, nil)
		if err != nil {
			t.Fatal(err)
		}
		resp, err := batch.Client(5 * time.Second).Do(req)
		if err != nil {
			t.Fatalf("direct request without CAP_NET_ADMIN: %v", err)
		}
		_ = resp.Body.Close()
	})

	t.Run("refuses without unmarked fallback when SO_MARK fails under active interception", func(t *testing.T) {
		beforeHits := hits.Load()
		router, err := New(Options{
			Plane: fakePlane{model: dataplane.Model{Enabled: true, SelfMark: 100}},
			Route: DefaultRoute,

			markSupported: &linuxSupported,
			setMark: func(uintptr, uint32) error {
				return syscall.EPERM
			},
		})
		if err != nil {
			t.Fatal(err)
		}

		batch, err := router.Open(t.Context())
		if err != nil {
			t.Fatal(err)
		}
		defer func() { _ = batch.Close() }()

		req, err := http.NewRequestWithContext(t.Context(), http.MethodGet, srv.URL, nil)
		if err != nil {
			t.Fatal(err)
		}
		resp, err := batch.Client(5 * time.Second).Do(req)
		if resp != nil {
			_ = resp.Body.Close()
		}
		routeErr, ok := errors.AsType[*RouteError](err)
		if !ok || routeErr.Reason != ReasonMarkFailed {
			t.Fatalf("expected mark_failed RouteError, got %v", err)
		}
		if hits.Load() != beforeHits {
			t.Fatal("unmarked TCP connection reached server while interception was enabled")
		}
	})
}

func TestOutboundModeRejectsMissingConfigAndUnknownTagBeforeSpawningBinary(t *testing.T) {
	exe, err := os.Executable()
	if err != nil {
		t.Fatal(err)
	}
	cfgDir := t.TempDir()
	logPath := filepath.Join(cfgDir, ".connect-log")
	if err := os.WriteFile(logPath, nil, 0o600); err != nil {
		t.Fatal(err)
	}

	t.Run("missing config", func(t *testing.T) {
		router, err := New(Options{
			Binary:    exe,
			ConfigDir: cfgDir,
			Config:    memConfig{err: config.ErrNoConfig},
			Route:     func() Route { return Route{Mode: ModeOutbound, Outbound: "proxy"} },
		})
		if err != nil {
			t.Fatal(err)
		}

		_, err = router.Open(t.Context())
		routeErr, ok := errors.AsType[*RouteError](err)
		if !ok || routeErr.Reason != ReasonConfigMissing {
			t.Fatalf("got %v, want config_missing RouteError", err)
		}
	})

	t.Run("unknown, block, or invalid provider outbound tag", func(t *testing.T) {
		cfg := []byte(`{
			"outbounds":[{"type":"vless","tag":"proxy"},{"type":"block","tag":"ads"}],
			"providers":[
				{"type":"inline","tag":"inline-p","outbounds":[{"type":"trojan","tag":"ok"},{"type":"block","tag":"blocked"}]},
				{"type":"remote","tag":"remote-p"},
				{"type":"local","tag":"local-p","path":"sub.txt"}
			]
		}`)
		for _, tag := range []string{"missing", "ads", "ok", "inline-p/blocked", "inline-p/absent", "remote-p", "local-p", "unknown-p/node"} {
			router, err := New(Options{
				Binary:    exe,
				ConfigDir: cfgDir,
				Config:    memConfig{data: cfg},
				Route:     func() Route { return Route{Mode: ModeOutbound, Outbound: tag} },
			})
			if err != nil {
				t.Fatal(err)
			}

			_, err = router.Open(t.Context())
			routeErr, ok := errors.AsType[*RouteError](err)
			if !ok || routeErr.Reason != ReasonOutboundMissing {
				t.Fatalf("tag %q: got %v, want outbound_missing RouteError", tag, err)
			}
		}

		logged, err := os.ReadFile(logPath)
		if err != nil {
			t.Fatal(err)
		}
		if len(logged) != 0 {
			t.Fatalf("helper binary spawned on invalid tag: %s", logged)
		}
	})
}

func TestOutboundModeStagesLockedCacheReusesKeepAliveAndNeverFallsBack(t *testing.T) {
	exe, err := os.Executable()
	if err != nil {
		t.Fatal(err)
	}

	var serverHits atomic.Int32
	srv := httptest.NewTLSServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		serverHits.Add(1)
		_, _ = fmt.Fprintf(w, "ok:%s", r.URL.Path)
	}))
	defer srv.Close()

	cfgDir := t.TempDir()
	stageParent := t.TempDir()
	connectLog := filepath.Join(cfgDir, ".connect-log")
	if err := os.WriteFile(connectLog, nil, 0o600); err != nil {
		t.Fatal(err)
	}

	cacheBytes, err := os.ReadFile(filepath.Join("..", "cachefile", "testdata", "cache.db"))
	if err != nil {
		t.Fatal(err)
	}
	liveCache := filepath.Join(cfgDir, "cache.db")
	if err := os.WriteFile(liveCache, cacheBytes, 0o600); err != nil {
		t.Fatal(err)
	}

	lockedFile, err := os.OpenFile(liveCache, os.O_RDWR, 0o600)
	if err != nil {
		t.Fatal(err)
	}
	defer func() { _ = lockedFile.Close() }()
	if err := syscall.Flock(int(lockedFile.Fd()), syscall.LOCK_EX|syscall.LOCK_NB); err != nil {
		t.Fatalf("lock live cache.db: %v", err)
	}

	originalCfg := []byte(`{
		// Comment must stay intact in /etc/sing-box/config.json
		"log": {"level": "info", "output": "stdout"},
		"inbounds": [{"type": "redirect", "listen_port": 5331}],
		"services": [{"type": "derp"}],
		"experimental": {
			"cache_file": {"enabled": true, "path": "cache.db"}
		},
		"outbounds": [
			{"type": "selector", "tag": "proxy"},
			{"type": "vless", "tag": "fail-dial"}
		],
		"providers": [
			{"type": "remote", "tag": "remote-p"},
			{"type": "local", "tag": "local-p", "path": "sub.txt"},
			{"type": "inline", "tag": "inline-p", "outbounds": [{"type": "trojan", "tag": "node-1"}]}
		]
	}`)
	cfgPath := filepath.Join(cfgDir, "config.json")
	if err := os.WriteFile(cfgPath, originalCfg, 0o600); err != nil {
		t.Fatal(err)
	}

	store, err := config.NewStore(cfgDir, "config.json", t.TempDir())
	if err != nil {
		t.Fatal(err)
	}

	activeTag := "proxy"
	router, err := New(Options{
		Binary:    exe,
		ConfigDir: cfgDir,
		Cache:     cachefile.NewSnapshotter(),
		Plane:     fakePlane{model: dataplane.Model{Enabled: true, SelfMark: 100}},
		Config:    store,
		Route:     func() Route { return Route{Mode: ModeOutbound, Outbound: activeTag} },
		TempDir:   stageParent,
	})
	if err != nil {
		t.Fatal(err)
	}

	batch, err := router.Open(t.Context())
	if err != nil {
		t.Fatalf("Open outbound batch: %v", err)
	}

	roots := x509.NewCertPool()
	roots.AddCert(srv.Certificate())
	batch.transport.TLSClientConfig = &tls.Config{RootCAs: roots, MinVersion: tls.VersionTLS12}

	client := batch.Client(10 * time.Second)
	for _, path := range []string{"/first", "/second"} {
		req, err := http.NewRequestWithContext(t.Context(), http.MethodGet, srv.URL+path, nil)
		if err != nil {
			t.Fatal(err)
		}
		resp, err := client.Do(req)
		if err != nil {
			t.Fatalf("GET %s over tools connect: %v", path, err)
		}
		body, err := io.ReadAll(resp.Body)
		_ = resp.Body.Close()
		if err != nil {
			t.Fatal(err)
		}
		if string(body) != "ok:"+path {
			t.Errorf("GET %s: got %q, want %q", path, body, "ok:"+path)
		}
	}

	if err := batch.Close(); err != nil {
		t.Fatalf("batch.Close: %v", err)
	}

	invocations, err := os.ReadFile(connectLog)
	if err != nil {
		t.Fatal(err)
	}
	lines := strings.Split(strings.TrimSpace(string(invocations)), "\n")
	if len(lines) != 1 {
		t.Fatalf("tools connect invocations: got %d (%q), want 1 keep-alive connection", len(lines), invocations)
	}
	if !strings.Contains(lines[0], "outbound=proxy") || !strings.Contains(lines[0], "mark=100") || !strings.Contains(lines[0], stageParent) {
		t.Errorf("unexpected tools connect invocation: %s", lines[0])
	}

	entries, err := os.ReadDir(stageParent)
	if err != nil {
		t.Fatal(err)
	}
	if len(entries) != 0 {
		t.Errorf("staging directories left behind: %v", entries)
	}
	diskCfg, err := os.ReadFile(cfgPath)
	if err != nil {
		t.Fatal(err)
	}
	if !bytes.Equal(diskCfg, originalCfg) {
		t.Error("live config.json on disk changed during outbound batch")
	}

	activeTag = "fail-dial"
	failBatch, err := router.Open(t.Context())
	if err != nil {
		t.Fatal(err)
	}
	defer func() { _ = failBatch.Close() }()
	failBatch.transport.TLSClientConfig = &tls.Config{RootCAs: roots, MinVersion: tls.VersionTLS12}

	beforeHits := serverHits.Load()
	req, err := http.NewRequestWithContext(t.Context(), http.MethodGet, srv.URL+"/never", nil)
	if err != nil {
		t.Fatal(err)
	}
	failResp, err := failBatch.Client(5 * time.Second).Do(req)
	if failResp != nil {
		_ = failResp.Body.Close()
	}
	routeErr, ok := errors.AsType[*RouteError](err)
	if !ok || routeErr.Reason != ReasonConnectFailed || routeErr.Outbound != "fail-dial" {
		t.Fatalf("expected connect_failed RouteError for fail-dial, got %v", err)
	}
	if !strings.Contains(routeErr.Error(), "proxy unreachable") {
		t.Errorf("expected stderr detail in RouteError, got %q", routeErr.Error())
	}
	if serverHits.Load() != beforeHits {
		t.Fatal("failed outbound silently fell back to direct")
	}

	for _, providerTag := range []string{"remote-p/hk-1", "local-p/de-1", "inline-p/node-1"} {
		activeTag = providerTag
		provBatch, err := router.Open(t.Context())
		if err != nil {
			t.Fatalf("Open provider outbound %q: %v", providerTag, err)
		}
		provBatch.transport.TLSClientConfig = &tls.Config{RootCAs: roots, MinVersion: tls.VersionTLS12}
		provReq, err := http.NewRequestWithContext(t.Context(), http.MethodGet, srv.URL+"/provider", nil)
		if err != nil {
			t.Fatal(err)
		}
		provResp, err := provBatch.Client(5 * time.Second).Do(provReq)
		if err != nil {
			_ = provBatch.Close()
			t.Fatalf("GET via %q: %v", providerTag, err)
		}
		_ = provResp.Body.Close()
		_ = provBatch.Close()
	}

	activeTag = "remote-p/missing-member"
	missingMemberBatch, err := router.Open(t.Context())
	if err != nil {
		t.Fatal(err)
	}
	defer func() { _ = missingMemberBatch.Close() }()
	missingMemberBatch.transport.TLSClientConfig = &tls.Config{RootCAs: roots, MinVersion: tls.VersionTLS12}
	missingReq, err := http.NewRequestWithContext(t.Context(), http.MethodGet, srv.URL+"/never", nil)
	if err != nil {
		t.Fatal(err)
	}
	missingResp, err := missingMemberBatch.Client(5 * time.Second).Do(missingReq)
	if missingResp != nil {
		_ = missingResp.Body.Close()
	}
	missingErr, ok := errors.AsType[*RouteError](err)
	if !ok || missingErr.Reason != ReasonOutboundMissing || missingErr.Outbound != "remote-p/missing-member" {
		t.Fatalf("expected outbound_missing RouteError for remote-p/missing-member, got %v", err)
	}
}
