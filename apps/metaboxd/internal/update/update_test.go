package update_test

import (
	"bytes"
	"context"
	"encoding/json"
	"errors"
	"fmt"
	"io"
	"io/fs"
	"log/slog"
	"net/http"
	"net/http/httptest"
	"os"
	"path/filepath"
	"strings"
	"sync"
	"sync/atomic"
	"testing"
	"testing/synctest"
	"time"

	"metabox/internal/config"
	"metabox/internal/egress"
	"metabox/internal/locale"
	"metabox/internal/update"
)

const samplePinV1 = "" +
	"493c942e9429431df8aae2ed7df589bf3ab285f32f49d49453ee133dbd842f38  sing-box-extended_1.14.3-extended-2.7.3_openwrt_aarch64_cortex-a53.apk\n" +
	"f4252d7982755ed07a1d530beeeb01da31a9d635812fc07a4fa32e65e4822dd8  sing-box-extended_1.14.3-extended-2.7.3_openwrt_aarch64_generic.apk\n" +
	"57189d2d2fcfa108aa82e6e9f06ff7e66f71a67f0f8ab7dca16a7ff58ed7b5b0  sing-box-extended_1.14.3-extended-2.7.3_openwrt_x86_64.apk\n"

const samplePinV2 = "" +
	"aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa  sing-box-extended_1.14.10-extended-2.7.6_openwrt_aarch64_cortex-a53.apk\n" +
	"bbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbb  sing-box-extended_1.14.10-extended-2.7.6_openwrt_aarch64_generic.apk\n" +
	"cccccccccccccccccccccccccccccccccccccccccccccccccccccccccccccccc  sing-box-extended_1.14.10-extended-2.7.6_openwrt_x86_64.apk\n"

func discardLogger() *slog.Logger {
	return slog.New(slog.NewTextHandler(io.Discard, nil))
}

func makeExecutableFile(t *testing.T, dir, name string) string {
	t.Helper()
	p := filepath.Join(dir, name)
	if err := os.WriteFile(p, []byte("#!/bin/sh\n"), 0o755); err != nil {
		t.Fatal(err)
	}

	return p
}

type memUpdateStore struct {
	mu   sync.Mutex
	data []byte
}

func (m *memUpdateStore) ReadUpdates(context.Context) ([]byte, error) {
	m.mu.Lock()
	defer m.mu.Unlock()

	if m.data == nil {
		return nil, fs.ErrNotExist
	}

	return bytes.Clone(m.data), nil
}

func (m *memUpdateStore) WriteUpdates(_ context.Context, data []byte) error {
	m.mu.Lock()
	defer m.mu.Unlock()

	m.data = bytes.Clone(data)

	return nil
}

type roundTripFunc func(*http.Request) (*http.Response, error)

func (f roundTripFunc) RoundTrip(r *http.Request) (*http.Response, error) { return f(r) }

func TestParsePinAndSemverOrdering(t *testing.T) {
	pin, err := update.ParsePin(samplePinV2)
	if err != nil {
		t.Fatalf("ParsePin: %v", err)
	}
	if pin.Version != "1.14.10-extended-2.7.6" || len(pin.SHA256) != 3 {
		t.Fatalf("unexpected pin: %+v", pin)
	}
	if pin.SHA256["aarch64_cortex-a53"] != "aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa" {
		t.Errorf("unexpected cortex-a53 hash: %q", pin.SHA256["aarch64_cortex-a53"])
	}

	for _, bad := range []string{
		"",
		"not-hex  sing-box-extended_1.0.0_openwrt_x86_64.apk",
		"aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa  wrong_1.0.0_openwrt_x86_64.apk",
		"aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa  sing-box-extended_1.0.0_openwrt_x86_64.apk\nbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbb  sing-box-extended_2.0.0_openwrt_aarch64_generic.apk",
	} {
		if _, err := update.ParsePin(bad); !errors.Is(err, update.ErrInvalidPin) {
			t.Errorf("ParsePin(%q): got %v, want ErrInvalidPin", bad, err)
		}
	}

	orderedAPK := []string{
		"0.1.0_alpha2-r0",
		"0.1.0_beta1-r0",
		"0.1.0_rc2-r0",
		"0.1.0_rc10-r0",
		"0.1.0-r0",
		"0.2.0_rc1-r0",
		"0.2.0-r0",
	}
	wantSem := []string{
		"0.1.0-alpha.2",
		"0.1.0-beta.1",
		"0.1.0-rc.2",
		"0.1.0-rc.10",
		"0.1.0",
		"0.2.0-rc.1",
		"0.2.0",
	}

	for i, raw := range orderedAPK {
		got, err := update.APKVersionToSemver(raw)
		if err != nil {
			t.Fatalf("APKVersionToSemver(%q): %v", raw, err)
		}
		if got != wantSem[i] {
			t.Errorf("APKVersionToSemver(%q) = %q, want %q", raw, got, wantSem[i])
		}
		if i > 0 && update.CompareSemver(wantSem[i-1], got) >= 0 {
			t.Errorf("CompareSemver(%q, %q) >= 0, want < 0", wantSem[i-1], got)
		}
	}

	if got := update.DefaultChannel("0.1.0-rc.2"); got != update.ChannelTesting {
		t.Errorf("DefaultChannel(0.1.0-rc.2) = %q, want testing", got)
	}
	if got := update.DefaultChannel("0.1.0"); got != update.ChannelStable {
		t.Errorf("DefaultChannel(0.1.0) = %q, want stable", got)
	}
	if got := update.DefaultChannel("dev"); got != update.ChannelStable {
		t.Errorf("DefaultChannel(dev) = %q, want stable", got)
	}
}

func TestCheckerDefaultOffSendsNoNetworkRequests(t *testing.T) {
	synctest.Test(t, func(t *testing.T) {
		var opened atomic.Int32
		store := &memUpdateStore{}

		checker, err := update.New(t.Context(), store, discardLogger(), update.Options{
			Version:       "0.1.0",
			InstalledCore: "1.14.3-extended-2.7.3",
			EmbeddedPin:   samplePinV1,
			Interval:      24 * time.Hour,
			Retry:         time.Hour,
			Open: func(context.Context) (http.RoundTripper, func() error, error) {
				opened.Add(1)

				return nil, nil, errors.New("unexpected network call while checks are disabled")
			},
		})
		if err != nil {
			t.Fatal(err)
		}

		checker.Start()
		defer checker.Close()

		time.Sleep(48 * time.Hour)
		synctest.Wait()

		if got := opened.Load(); got != 0 {
			t.Fatalf("network batches opened while disabled: got %d, want 0", got)
		}
		status := checker.Status()
		if status.Enabled || status.CheckedAt != nil || status.Metabox != nil {
			t.Fatalf("unexpected status while disabled: %+v", status)
		}
	})
}

func TestCheckerReadsSubscribedAPKFeedVerifiesSignatureAndReadsPinAndNotes(t *testing.T) {
	notes := "## What's Changed\n- Fast updates"
	var notesStatus atomic.Int32
	notesStatus.Store(http.StatusOK)

	srv := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		switch r.URL.Path {
		case "/apk/testing/packages.adb":
			_, _ = w.Write([]byte("signed-adb-bytes"))
		case "/apk/testing/sing-box-extended.sha256":
			_, _ = w.Write([]byte(samplePinV2))
		case "/apk/testing/release-notes.md":
			code := int(notesStatus.Load())
			w.WriteHeader(code)
			if code == http.StatusOK {
				_, _ = w.Write([]byte(notes + "\n"))
			}
		default:
			http.NotFound(w, r)
		}
	}))
	defer srv.Close()

	dir := t.TempDir()
	apkBin := makeExecutableFile(t, dir, "apk")
	keysDir := filepath.Join(dir, "keys")
	if err := os.MkdirAll(keysDir, 0o700); err != nil {
		t.Fatal(err)
	}
	feedFile := filepath.Join(dir, "metabox.list")
	if err := os.WriteFile(feedFile, []byte("# comment\n"+srv.URL+"/apk/testing/packages.adb\n"), 0o600); err != nil {
		t.Fatal(err)
	}

	store, err := config.NewStore(t.TempDir(), "config.json", t.TempDir())
	if err != nil {
		t.Fatal(err)
	}

	var verifyCalls atomic.Int32
	runner := func(_ context.Context, name string, args ...string) (string, string, int, error) {
		if name != apkBin || len(args) == 0 {
			return "", "", 1, fmt.Errorf("unexpected command %s %v", name, args)
		}
		switch args[0] {
		case "verify":
			verifyCalls.Add(1)
			if len(args) != 4 || args[1] != "--keys-dir" || args[2] != keysDir {
				return "", "bad verify args", 1, nil
			}
			content, err := os.ReadFile(args[3])
			if err != nil || string(content) != "signed-adb-bytes" {
				return "", "corrupt adb file", 1, nil
			}

			return "OK", "", 0, nil
		case "adbdump":
			dump := `{"packages":[` +
				`{"name":"metaboxd","version":"0.1.0_rc2-r0"},` +
				`{"name":"metaboxd","version":"0.1.0_rc10-r0"},` +
				`{"name":"other","version":"9.9.9-r0"}` +
				`]}`

			return dump, "", 0, nil
		default:
			return "", "unknown subcommand", 1, nil
		}
	}

	router, err := egress.New(egress.Options{})
	if err != nil {
		t.Fatal(err)
	}

	checker, err := update.New(t.Context(), store, discardLogger(), update.Options{
		Version:       "0.1.0-rc.2",
		InstalledCore: "1.14.3-extended-2.7.3",
		EmbeddedPin:   samplePinV1,
		APK:           apkBin,
		APKKeysDir:    keysDir,
		FeedFile:      feedFile,
		GitHubAPI:     srv.URL + "/unused-github",
		Open:          router.OpenRoundTripper,
		Command:       runner,
		Now:           func() time.Time { return time.Unix(1_700_000_000, 0) },
	})
	if err != nil {
		t.Fatal(err)
	}

	snap, err := checker.Check(t.Context())
	if err != nil {
		t.Fatalf("Check: %v", err)
	}
	if verifyCalls.Load() != 1 {
		t.Fatalf("apk verify calls: got %d, want 1", verifyCalls.Load())
	}
	if snap.Channel != update.ChannelTesting || !snap.FeedConfigured || !snap.PackageManagerAvailable {
		t.Fatalf("unexpected channel/feed metadata: %+v", snap)
	}
	if snap.Metabox == nil || snap.Metabox.Latest != "0.1.0-rc.10" || snap.Metabox.Source != update.SourceFeed || snap.Metabox.Notes != notes {
		t.Fatalf("unexpected metabox release: %+v", snap.Metabox)
	}
	if snap.Core == nil || snap.Core.Latest != "1.14.10-extended-2.7.6" || snap.Core.SHA256["aarch64_cortex-a53"] == "" {
		t.Fatalf("unexpected core release: %+v", snap.Core)
	}
	if snap.PinnedCore != "1.14.3-extended-2.7.3" {
		t.Errorf("PinnedCore: got %q, want 1.14.3-extended-2.7.3", snap.PinnedCore)
	}

	notesStatus.Store(http.StatusNotFound)
	snapNoNotes, err := checker.Check(t.Context())
	if err != nil {
		t.Fatalf("Check without notes: %v", err)
	}
	if snapNoNotes.Metabox == nil || snapNoNotes.Metabox.Latest != "0.1.0-rc.10" || snapNoNotes.Metabox.Notes != "" || snapNoNotes.LastErrorCode != "" {
		t.Fatalf("unexpected result when release-notes.md is 404: %+v, metabox=%+v", snapNoNotes, snapNoNotes.Metabox)
	}
}

func TestCheckerFallsBackToGitHubReleasesRejectsUntrustedFeedAndIgnoresUnpinnedFork(t *testing.T) {
	var forkHits atomic.Int32
	var srvURL string

	srv := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		switch r.URL.Path {
		case "/apk/stable/packages.adb":
			_, _ = w.Write([]byte("tampered-adb"))
		case "/repos/mderkach/metabox/releases":
			releases := []map[string]any{
				{
					"tag_name":   "v0.3.0",
					"draft":      true,
					"prerelease": false,
					"body":       "draft notes",
					"assets": []map[string]string{
						{"name": "metaboxd-0.3.0-r0.apk", "browser_download_url": srvURL + "/dl/metaboxd-0.3.0-r0.apk"},
					},
				},
				{
					"tag_name":   "v0.3.0-rc.1",
					"draft":      false,
					"prerelease": true,
					"body":       "rc notes",
					"assets": []map[string]string{
						{"name": "metaboxd-0.3.0_rc1-r0.apk", "browser_download_url": srvURL + "/dl/metaboxd-0.3.0_rc1-r0.apk"},
					},
				},
				{
					"tag_name":   "v0.1.0",
					"draft":      false,
					"prerelease": false,
					"body":       "older stable",
					"assets": []map[string]string{
						{"name": "metaboxd-0.1.0-r0.apk", "browser_download_url": srvURL + "/dl/metaboxd-0.1.0-r0.apk"},
					},
				},
				{
					"tag_name":   "v0.2.0",
					"draft":      false,
					"prerelease": false,
					"body":       "Stable 0.2.0 changelog",
					"assets": []map[string]string{
						{"name": "metaboxd-0.2.0-r0.apk", "browser_download_url": srvURL + "/dl/metaboxd-0.2.0-r0.apk"},
						{"name": "sing-box-extended.sha256", "browser_download_url": srvURL + "/dl/v0.2.0/sing-box-extended.sha256"},
					},
				},
			}
			_ = json.NewEncoder(w).Encode(releases)
		case "/dl/v0.2.0/sing-box-extended.sha256":
			_, _ = w.Write([]byte(samplePinV2))
		case "/repos/shtorm-7/sing-box-extended/releases":
			forkHits.Add(1)
			_ = json.NewEncoder(w).Encode([]map[string]any{
				{"tag_name": "v1.99.0-extended-9.9.9"},
			})
		default:
			http.NotFound(w, r)
		}
	}))
	defer srv.Close()
	srvURL = srv.URL

	dir := t.TempDir()
	apkBin := makeExecutableFile(t, dir, "apk")
	keysDir := filepath.Join(dir, "keys")
	if err := os.MkdirAll(keysDir, 0o700); err != nil {
		t.Fatal(err)
	}
	feedFile := filepath.Join(dir, "metabox.list")
	if err := os.WriteFile(feedFile, []byte(srv.URL+"/apk/stable/packages.adb\n"), 0o600); err != nil {
		t.Fatal(err)
	}

	var adbdumpCalled atomic.Bool
	runner := func(_ context.Context, _ string, args ...string) (string, string, int, error) {
		if len(args) > 0 && args[0] == "verify" {
			return "", "UNTRUSTED signature", 1, nil
		}
		if len(args) > 0 && args[0] == "adbdump" {
			adbdumpCalled.Store(true)

			return `{"packages":[{"name":"metaboxd","version":"9.9.9-r0"}]}`, "", 0, nil
		}

		return "", "", 1, nil
	}

	store, err := config.NewStore(t.TempDir(), "config.json", t.TempDir())
	if err != nil {
		t.Fatal(err)
	}

	checker, err := update.New(t.Context(), store, discardLogger(), update.Options{
		Version:       "0.1.0",
		InstalledCore: "1.14.3-extended-2.7.3",
		EmbeddedPin:   samplePinV1,
		APK:           apkBin,
		APKKeysDir:    keysDir,
		FeedFile:      feedFile,
		GitHubAPI:     srv.URL,
		Command:       runner,
	})
	if err != nil {
		t.Fatal(err)
	}

	snap, err := checker.Check(t.Context())
	if err != nil {
		t.Fatalf("Check fallback: %v", err)
	}
	if adbdumpCalled.Load() {
		t.Fatal("adbdump ran on an index that failed apk verify")
	}
	if forkHits.Load() != 0 {
		t.Fatal("checker queried upstream fork repository directly")
	}
	if snap.Metabox == nil || snap.Metabox.Latest != "0.2.0" || snap.Metabox.Source != update.SourceGitHub || snap.Metabox.Notes != "Stable 0.2.0 changelog" {
		t.Fatalf("unexpected GitHub fallback metabox release: %+v", snap.Metabox)
	}
	if snap.Core == nil || snap.Core.Latest != "1.14.10-extended-2.7.6" {
		t.Fatalf("expected pinned core 1.14.10-extended-2.7.6 (ignoring newer fork releases), got %+v", snap.Core)
	}
}

func TestCheckerPreChangeReleaseWithoutPinAssetFallsBackToEmbeddedPin(t *testing.T) {
	srv := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		if r.URL.Path == "/repos/mderkach/metabox/releases" {
			_ = json.NewEncoder(w).Encode([]map[string]any{
				{
					"tag_name":   "v0.1.0-rc.5",
					"draft":      false,
					"prerelease": true,
					"body":       "pre-change release",
					"assets": []map[string]string{
						{"name": "metaboxd-0.1.0_rc5-r0.apk", "browser_download_url": "http://example.invalid/pkg.apk"},
					},
				},
			})

			return
		}
		http.NotFound(w, r)
	}))
	defer srv.Close()

	store, err := config.NewStore(t.TempDir(), "config.json", t.TempDir())
	if err != nil {
		t.Fatal(err)
	}

	checker, err := update.New(t.Context(), store, discardLogger(), update.Options{
		Version:       "0.1.0-rc.2",
		InstalledCore: "1.14.3-extended-2.7.3",
		EmbeddedPin:   samplePinV1,
		FeedFile:      filepath.Join(t.TempDir(), "absent-metabox.list"),
		GitHubAPI:     srv.URL,
	})
	if err != nil {
		t.Fatal(err)
	}

	snap, err := checker.Check(t.Context())
	if err != nil {
		t.Fatal(err)
	}
	if snap.Channel != update.ChannelTesting || snap.FeedConfigured {
		t.Fatalf("expected unconfigured feed to default to testing channel, got %+v", snap)
	}
	if snap.Metabox == nil || snap.Metabox.Latest != "0.1.0-rc.5" {
		t.Fatalf("unexpected metabox release: %+v", snap.Metabox)
	}
	if snap.Core == nil || snap.Core.Latest != "1.14.3-extended-2.7.3" {
		t.Fatalf("expected fallback to embedded core pin 1.14.3-extended-2.7.3, got %+v", snap.Core)
	}
}

func TestCheckerPersistsStateAcrossRestartAndRetainsStaleResultOnFailure(t *testing.T) {
	var failUpstream atomic.Bool
	srv := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		if failUpstream.Load() {
			http.Error(w, "bad gateway", http.StatusBadGateway)

			return
		}
		if r.URL.Path == "/repos/mderkach/metabox/releases" {
			_ = json.NewEncoder(w).Encode([]map[string]any{
				{
					"tag_name":   "v0.2.0",
					"draft":      false,
					"prerelease": false,
					"body":       "notes",
					"assets": []map[string]string{
						{"name": "metaboxd-0.2.0-r0.apk", "browser_download_url": "http://example.invalid/a.apk"},
					},
				},
			})

			return
		}
		http.NotFound(w, r)
	}))
	defer srv.Close()

	cfgDir := t.TempDir()
	stateDir := t.TempDir()
	store, err := config.NewStore(cfgDir, "config.json", stateDir)
	if err != nil {
		t.Fatal(err)
	}

	now := time.Unix(1_700_000_100, 0)
	first, err := update.New(t.Context(), store, discardLogger(), update.Options{
		Version:       "0.1.0",
		InstalledCore: "1.14.3-extended-2.7.3",
		EmbeddedPin:   samplePinV1,
		Lang:          locale.English,
		GitHubAPI:     srv.URL,
		Now:           func() time.Time { return now },
	})
	if err != nil {
		t.Fatal(err)
	}

	if _, err := first.UpdateSettings(t.Context(), update.Settings{
		Enabled: true,
		Route:   egress.Route{Mode: egress.ModeOutbound, Outbound: "proxy-a"},
	}); err != nil {
		t.Fatalf("UpdateSettings: %v", err)
	}
	if _, err := first.Check(t.Context()); err != nil {
		t.Fatalf("initial Check: %v", err)
	}

	info, err := os.Stat(filepath.Join(stateDir, "updates.json"))
	if err != nil {
		t.Fatalf("stat updates.json: %v", err)
	}
	if info.Mode().Perm() != 0o600 {
		t.Errorf("updates.json mode: got %o, want 0600", info.Mode().Perm())
	}

	failUpstream.Store(true)
	restarted, err := update.New(t.Context(), store, discardLogger(), update.Options{
		Version:       "0.1.0",
		InstalledCore: "1.14.3-extended-2.7.3",
		EmbeddedPin:   samplePinV1,
		Lang:          locale.English,
		GitHubAPI:     srv.URL,
		Now:           func() time.Time { return now.Add(10 * time.Minute) },
	})
	if err != nil {
		t.Fatal(err)
	}

	restored := restarted.Status()
	if !restored.Enabled || restored.Route.Mode != egress.ModeOutbound || restored.Route.Outbound != "proxy-a" {
		t.Fatalf("settings lost on restart: %+v", restored)
	}
	if restored.CheckedAt == nil || *restored.CheckedAt != now.Unix() || restored.Metabox == nil || restored.Metabox.Latest != "0.2.0" {
		t.Fatalf("cached check result lost on restart: %+v", restored)
	}

	afterFail, err := restarted.Check(t.Context())
	if err != nil {
		t.Fatalf("failed Check returned unexpected persistence error: %v", err)
	}
	if afterFail.Metabox == nil || afterFail.Metabox.Latest != "0.2.0" || afterFail.CheckedAt == nil || *afterFail.CheckedAt != now.Unix() {
		t.Fatalf("stale result was wiped on failed check: %+v", afterFail)
	}
	if afterFail.LastErrorCode != update.ErrCodeSourcesUnavailable || afterFail.LastError == "" {
		t.Fatalf("expected sources_unavailable error recorded, got code=%q msg=%q", afterFail.LastErrorCode, afterFail.LastError)
	}
}

func TestCheckerDailyScheduleAndRetryLoop(t *testing.T) {
	synctest.Test(t, func(t *testing.T) {
		var attempts atomic.Int32
		var mode atomic.Int32

		store := &memUpdateStore{}
		inProcOpen := func(context.Context) (http.RoundTripper, func() error, error) {
			attempts.Add(1)
			if mode.Load() == 0 {
				return nil, nil, &egress.RouteError{
					Mode:     egress.ModeOutbound,
					Outbound: "proxy-a",
					Reason:   egress.ReasonConnectFailed,
					Err:      errors.New("proxy down"),
				}
			}

			rt := roundTripFunc(func(r *http.Request) (*http.Response, error) {
				if r.URL.Path == "/repos/mderkach/metabox/releases" {
					body := `[{"tag_name":"v0.2.0","draft":false,"prerelease":false,"body":"ok","assets":[{"name":"metaboxd-0.2.0-r0.apk","browser_download_url":"http://inmem.test/pkg.apk"}]}]`

					return &http.Response{
						StatusCode: http.StatusOK,
						Header:     make(http.Header),
						Body:       io.NopCloser(strings.NewReader(body)),
					}, nil
				}

				return &http.Response{
					StatusCode: http.StatusNotFound,
					Header:     make(http.Header),
					Body:       io.NopCloser(strings.NewReader("")),
				}, nil
			})

			return rt, nil, nil
		}

		checker, err := update.New(t.Context(), store, discardLogger(), update.Options{
			Version:     "0.1.0",
			EmbeddedPin: samplePinV1,
			GitHubAPI:   "http://inmem.test",
			Interval:    24 * time.Hour,
			Retry:       time.Hour,
			Open:        inProcOpen,
		})
		if err != nil {
			t.Fatal(err)
		}

		checker.Start()
		defer checker.Close()

		if _, err := checker.UpdateSettings(t.Context(), update.Settings{
			Enabled: true,
			Route:   egress.DefaultRoute(),
		}); err != nil {
			t.Fatal(err)
		}
		synctest.Wait()
		if got := attempts.Load(); got != 1 {
			t.Fatalf("immediate attempt on enable: got %d, want 1", got)
		}
		if got := checker.Status().LastErrorCode; got != update.ErrCodeRouteFailed {
			t.Fatalf("after attempt 1: code = %q, want route_failed", got)
		}

		time.Sleep(59 * time.Minute)
		synctest.Wait()
		if got := attempts.Load(); got != 1 {
			t.Fatalf("before 1h retry: got %d, want 1", got)
		}

		mode.Store(1)
		time.Sleep(2 * time.Minute)
		synctest.Wait()
		if got := attempts.Load(); got != 2 {
			t.Fatalf("at 1h retry: got %d, want 2", got)
		}
		snap := checker.Status()
		if snap.LastErrorCode != "" || snap.Metabox == nil || snap.Metabox.Latest != "0.2.0" {
			t.Fatalf("after healed retry: %+v", snap)
		}

		time.Sleep(23 * time.Hour)
		synctest.Wait()
		if got := attempts.Load(); got != 2 {
			t.Fatalf("after 23h: got %d, want 2", got)
		}
		time.Sleep(2 * time.Hour)
		synctest.Wait()
		if got := attempts.Load(); got != 3 {
			t.Fatalf("after 25h: got %d, want 3", got)
		}
	})
}
