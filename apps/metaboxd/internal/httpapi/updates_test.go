package httpapi_test

import (
	"bytes"
	"context"
	"encoding/json"
	"io"
	"log/slog"
	"net/http"
	"net/http/httptest"
	"net/netip"
	"path/filepath"
	"strings"
	"testing"
	"time"

	"metabox/internal/auth"
	"metabox/internal/cachefile"
	"metabox/internal/config"
	"metabox/internal/contract"
	"metabox/internal/egress"
	"metabox/internal/httpapi"
	"metabox/internal/locale"
	"metabox/internal/ruleset"
	"metabox/internal/update"
)

const testPinManifest = "" +
	"493c942e9429431df8aae2ed7df589bf3ab285f32f49d49453ee133dbd842f38  sing-box-extended_1.14.3-extended-2.7.3_openwrt_aarch64_cortex-a53.apk\n" +
	"f4252d7982755ed07a1d530beeeb01da31a9d635812fc07a4fa32e65e4822dd8  sing-box-extended_1.14.3-extended-2.7.3_openwrt_aarch64_generic.apk\n"

func newUpdatesTestServer(t *testing.T, lang locale.Lang, upstreamURL string, withPassword bool) (*httptest.Server, *config.Store, *ruleset.GitHub) {
	t.Helper()

	cfgDir := t.TempDir()
	stateDir := t.TempDir()
	store, err := config.NewStore(cfgDir, "config.json", stateDir)
	if err != nil {
		t.Fatal(err)
	}
	if err := store.Write(t.Context(), []byte(`{"outbounds":[{"type":"direct","tag":"direct"}]}`)); err != nil {
		t.Fatal(err)
	}

	log := slog.New(slog.NewTextHandler(io.Discard, nil))
	var router *egress.Router

	checker, err := update.New(t.Context(), store, log, update.Options{
		Version:       "0.1.0",
		InstalledCore: "1.14.3-extended-2.7.3",
		EmbeddedPin:   testPinManifest,
		Lang:          lang,
		FeedFile:      filepath.Join(t.TempDir(), "absent-metabox.list"),
		GitHubAPI:     upstreamURL,
		Open: func(ctx context.Context) (http.RoundTripper, func() error, error) {
			return router.OpenRoundTripper(ctx)
		},
		Now: func() time.Time { return time.Unix(1_700_000_200, 0) },
	})
	if err != nil {
		t.Fatal(err)
	}

	router, err = egress.New(egress.Options{
		ConfigDir: cfgDir,
		Cache:     cachefile.NewSnapshotter(),
		Config:    store,
		Route:     checker.Route,
	})
	if err != nil {
		t.Fatal(err)
	}

	gh := ruleset.NewGitHub(upstreamURL, "metaboxd/test", 5*time.Second).WithTransport(router.OpenRoundTripper)

	var guard httpapi.Guard
	if withPassword {
		g, err := auth.New(t.Context(), store, auth.Options{Log: log, Iterations: 1000})
		if err != nil {
			t.Fatal(err)
		}
		if _, err := g.SetPassword(t.Context(), netip.MustParseAddr("127.0.0.1"), "", "", "correct-horse-battery"); err != nil {
			t.Fatal(err)
		}
		guard = g
	}

	api := httpapi.NewServer(&fakeApplier{}, store, log, httpapi.Options{
		Lang:           lang,
		Version:        "0.1.0",
		SingboxVersion: "1.14.3-extended-2.7.3",
		Auth:           guard,
		Updates:        checker,
	})

	srv := httptest.NewServer(api)
	t.Cleanup(func() {
		srv.Close()
		checker.Close()
	})

	return srv, store, gh
}

func TestUpdatesEndpointsSettingsValidationCheckAndSharedRoute(t *testing.T) {
	upstream := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		switch r.URL.Path {
		case "/repos/mderkach/metabox/releases":
			_ = json.NewEncoder(w).Encode([]map[string]any{
				{
					"tag_name":   "v0.2.0",
					"draft":      false,
					"prerelease": false,
					"body":       "Release 0.2.0 notes",
					"assets": []map[string]string{
						{"name": "metaboxd-0.2.0-r0.apk", "browser_download_url": "http://example.invalid/pkg.apk"},
					},
				},
			})
		default:
			http.NotFound(w, r)
		}
	}))
	defer upstream.Close()

	srv, _, gh := newUpdatesTestServer(t, locale.English, upstream.URL, false)

	res, err := http.Get(srv.URL + "/api/updates")
	if err != nil {
		t.Fatal(err)
	}
	defer func() { _ = res.Body.Close() }()
	if res.StatusCode != http.StatusOK {
		t.Fatalf("GET /api/updates: status %d", res.StatusCode)
	}
	if got := res.Header.Get("Cache-Control"); got != "no-store" {
		t.Errorf("Cache-Control: got %q, want no-store", got)
	}

	var initial contract.Updates
	if err := json.NewDecoder(res.Body).Decode(&initial); err != nil {
		t.Fatal(err)
	}
	if initial.Enabled || initial.Route.Mode != contract.UpdateRouteDirect || initial.InstalledMetabox != "0.1.0" || initial.PinnedCore != "1.14.3-extended-2.7.3" {
		t.Fatalf("unexpected initial state: %+v", initial)
	}

	noOriginReq, err := http.NewRequestWithContext(t.Context(), http.MethodPut, srv.URL+"/api/updates/settings",
		strings.NewReader(`{"enabled":true,"route":{"mode":"direct"}}`))
	if err != nil {
		t.Fatal(err)
	}
	noOriginRes, err := http.DefaultClient.Do(noOriginReq)
	if err != nil {
		t.Fatal(err)
	}
	_ = noOriginRes.Body.Close()
	if noOriginRes.StatusCode != http.StatusForbidden {
		t.Fatalf("PUT without Origin: got %d, want 403", noOriginRes.StatusCode)
	}

	for _, badBody := range []string{
		`{`,
		`{"enabled":true,"route":{"mode":"unknown"}}`,
		`{"enabled":true,"route":{"mode":"outbound"}}`,
		`{"enabled":true,"route":{"mode":"direct","outbound":"proxy"}}`,
		`{"enabled":true,"route":{"mode":"direct"},"extra":1}`,
	} {
		req, err := http.NewRequestWithContext(t.Context(), http.MethodPut, srv.URL+"/api/updates/settings", strings.NewReader(badBody))
		if err != nil {
			t.Fatal(err)
		}
		req.Header.Set("Origin", srv.URL)
		badRes, err := http.DefaultClient.Do(req)
		if err != nil {
			t.Fatal(err)
		}
		var errBody contract.Error
		_ = json.NewDecoder(badRes.Body).Decode(&errBody)
		_ = badRes.Body.Close()
		if badRes.StatusCode != http.StatusBadRequest || errBody.Code != contract.ErrUpdateSettingsInvalid {
			t.Errorf("bad body %q: got status=%d code=%q, want 400 update_settings_invalid", badBody, badRes.StatusCode, errBody.Code)
		}
	}

	checkReq, err := http.NewRequestWithContext(t.Context(), http.MethodPost, srv.URL+"/api/updates/check", nil)
	if err != nil {
		t.Fatal(err)
	}
	checkReq.Header.Set("Origin", srv.URL)
	checkRes, err := http.DefaultClient.Do(checkReq)
	if err != nil {
		t.Fatal(err)
	}
	var checked contract.Updates
	if err := json.NewDecoder(checkRes.Body).Decode(&checked); err != nil {
		t.Fatal(err)
	}
	_ = checkRes.Body.Close()
	if checkRes.StatusCode != http.StatusOK || checked.Metabox == nil || checked.Metabox.Latest != "0.2.0" || checked.Metabox.Notes != "Release 0.2.0 notes" {
		t.Fatalf("unexpected POST /api/updates/check response: status=%d body=%+v", checkRes.StatusCode, checked)
	}

	putBody := bytes.NewBufferString(`{"enabled":false,"route":{"mode":"outbound","outbound":"missing-node"}}`)
	putReq, err := http.NewRequestWithContext(t.Context(), http.MethodPut, srv.URL+"/api/updates/settings", putBody)
	if err != nil {
		t.Fatal(err)
	}
	putReq.Header.Set("Origin", srv.URL)
	putRes, err := http.DefaultClient.Do(putReq)
	if err != nil {
		t.Fatal(err)
	}
	var updated contract.Updates
	if err := json.NewDecoder(putRes.Body).Decode(&updated); err != nil {
		t.Fatal(err)
	}
	_ = putRes.Body.Close()
	if putRes.StatusCode != http.StatusOK || updated.Route.Mode != contract.UpdateRouteOutbound || updated.Route.Outbound != "missing-node" {
		t.Fatalf("unexpected PUT /api/updates/settings response: status=%d body=%+v", putRes.StatusCode, updated)
	}

	if _, err := gh.List(t.Context(), ruleset.Tree{Owner: "o", Repo: "r", Ref: "main"}, ""); err == nil {
		t.Fatal("expected ruleset.GitHub to fail immediately on missing-node outbound route")
	}
}

func TestUpdatesRequireSessionAndLocalizeRussianOperatorErrors(t *testing.T) {
	upstream := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, _ *http.Request) {
		http.Error(w, "down", http.StatusBadGateway)
	}))
	defer upstream.Close()

	authSrv, _, _ := newUpdatesTestServer(t, locale.Russian, upstream.URL, true)
	res, err := http.Get(authSrv.URL + "/api/updates")
	if err != nil {
		t.Fatal(err)
	}
	_ = res.Body.Close()
	if res.StatusCode != http.StatusUnauthorized {
		t.Fatalf("unauthenticated GET /api/updates: got %d, want 401", res.StatusCode)
	}

	ruSrv, _, _ := newUpdatesTestServer(t, locale.Russian, upstream.URL, false)
	putReq, err := http.NewRequestWithContext(t.Context(), http.MethodPut, ruSrv.URL+"/api/updates/settings",
		strings.NewReader(`{"enabled":false,"route":{"mode":"outbound","outbound":"absent"}}`))
	if err != nil {
		t.Fatal(err)
	}
	putReq.Header.Set("Origin", ruSrv.URL)
	putRes, err := http.DefaultClient.Do(putReq)
	if err != nil {
		t.Fatal(err)
	}
	_ = putRes.Body.Close()

	checkReq, err := http.NewRequestWithContext(t.Context(), http.MethodPost, ruSrv.URL+"/api/updates/check", nil)
	if err != nil {
		t.Fatal(err)
	}
	checkReq.Header.Set("Origin", ruSrv.URL)
	checkRes, err := http.DefaultClient.Do(checkReq)
	if err != nil {
		t.Fatal(err)
	}
	var checked contract.Updates
	if err := json.NewDecoder(checkRes.Body).Decode(&checked); err != nil {
		t.Fatal(err)
	}
	_ = checkRes.Body.Close()

	if checked.LastErrorCode != contract.UpdateErrOutboundMissing {
		t.Fatalf("LastErrorCode: got %q, want outbound_missing", checked.LastErrorCode)
	}
	if !strings.Contains(checked.LastError, "выхода") {
		t.Errorf("expected Russian operator text in LastError, got %q", checked.LastError)
	}
}
