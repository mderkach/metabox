package update_test

import (
	"bytes"
	"context"
	"encoding/json"
	"errors"
	"fmt"
	"net/http"
	"net/http/httptest"
	"os"
	"os/exec"
	"path/filepath"
	"slices"
	"strings"
	"sync"
	"sync/atomic"
	"testing"
	"time"

	"metabox/internal/config"
	"metabox/internal/update"
)

func TestPanelInstallFromFeedGitHubFallbackBrowserUploadAndGates(t *testing.T) {
	const (
		pkgV1Bytes   = "signed-metaboxd-0.1.0-r0-apk"
		pkgV2Bytes   = "signed-metaboxd-0.2.0-r0-apk"
		badSigBytes  = "untrusted-metaboxd-apk"
		foreignBytes = "signed-other-pkg-apk"
	)

	var feedDown atomic.Bool
	var srvURL string

	srv := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		if strings.HasPrefix(r.URL.Path, "/apk/") && feedDown.Load() {
			http.Error(w, "feed offline", http.StatusBadGateway)

			return
		}
		switch r.URL.Path {
		case "/apk/stable/packages.adb":
			_, _ = w.Write([]byte("signed-feed-index"))
		case "/apk/stable/metaboxd-0.2.0-r0.apk":
			_, _ = w.Write([]byte(pkgV2Bytes))
		case "/apk/stable/metaboxd-0.1.0-r0.apk":
			_, _ = w.Write([]byte(pkgV1Bytes))
		case "/repos/mderkach/metabox/releases":
			_ = json.NewEncoder(w).Encode([]map[string]any{
				{
					"tag_name":   "v0.2.0",
					"draft":      false,
					"prerelease": false,
					"body":       "0.2.0 notes",
					"assets": []map[string]any{
						{
							"name":                 "metaboxd-0.2.0-r0.apk",
							"browser_download_url": srvURL + "/gh/metaboxd-0.2.0-r0.apk",
							"size":                 len(pkgV2Bytes),
						},
					},
				},
				{
					"tag_name":   "v0.1.0",
					"draft":      false,
					"prerelease": false,
					"body":       "0.1.0 notes",
					"assets": []map[string]any{
						{
							"name":                 "metaboxd-0.1.0-r0.apk",
							"browser_download_url": srvURL + "/gh/metaboxd-0.1.0-r0.apk",
							"size":                 len(pkgV1Bytes),
						},
					},
				},
			})
		case "/gh/metaboxd-0.2.0-r0.apk":
			_, _ = w.Write([]byte(pkgV2Bytes))
		case "/gh/metaboxd-0.1.0-r0.apk":
			_, _ = w.Write([]byte(pkgV1Bytes))
		default:
			http.NotFound(w, r)
		}
	}))
	defer srv.Close()
	srvURL = srv.URL

	dir := t.TempDir()
	apkBin := makeExecutableFile(t, dir, "apk")
	ubusBin := makeExecutableFile(t, dir, "ubus")
	helperScript := makeExecutableFile(t, dir, "self-update")
	metaboxBin := makeExecutableFile(t, dir, "metaboxd")
	keysDir := filepath.Join(dir, "keys")
	if err := os.MkdirAll(keysDir, 0o700); err != nil {
		t.Fatal(err)
	}
	feedFile := filepath.Join(dir, "metabox.list")
	if err := os.WriteFile(feedFile, []byte(srv.URL+"/apk/stable/packages.adb\n"), 0o600); err != nil {
		t.Fatal(err)
	}

	var mu sync.Mutex
	var lastUbusSet string
	procdRunning := false

	runner := func(_ context.Context, name string, args ...string) (string, string, int, error) {
		switch name {
		case apkBin:
			for _, a := range args {
				if a == "--allow-untrusted" {
					t.Fatal("panel install invoked apk with --allow-untrusted")
				}
			}
			switch args[0] {
			case "verify":
				content, err := os.ReadFile(args[3])
				if err != nil {
					return "", err.Error(), 1, nil
				}
				if string(content) == badSigBytes {
					return "", "UNTRUSTED signature", 1, nil
				}

				return "OK", "", 0, nil
			case "adbdump":
				content, err := os.ReadFile(args[3])
				if err != nil {
					return "", err.Error(), 1, nil
				}
				switch string(content) {
				case "signed-feed-index":
					return `{"packages":[` +
						`{"name":"metaboxd","version":"0.1.0-r0","size":28},` +
						`{"name":"metaboxd","version":"0.2.0-r0","size":28}` +
						`]}`, "", 0, nil
				case pkgV1Bytes:
					return `{"info":{"name":"metaboxd","version":"0.1.0-r0","arch":"aarch64_cortex-a53","depends":["sing-box-extended>=1.14.3.2.7.3"]}}`, "", 0, nil
				case pkgV2Bytes:
					return `{"info":{"name":"metaboxd","version":"0.2.0-r0","arch":"aarch64_cortex-a53","depends":["sing-box-extended>=1.14.10.2.7.6"]}}`, "", 0, nil
				case foreignBytes:
					return `{"info":{"name":"htop","version":"3.0.0-r0","arch":"aarch64_cortex-a53"}}`, "", 0, nil
				default:
					return "", "corrupt adb archive", 1, nil
				}
			}
		case ubusBin:
			if len(args) >= 3 && args[0] == "call" && args[1] == "service" {
				switch args[2] {
				case "list":
					mu.Lock()
					running := procdRunning
					mu.Unlock()
					if running {
						return `{"metabox-update":{"instances":{"update":{"running":true}}}}`, "", 0, nil
					}

					return `{}`, "", 0, nil
				case "set":
					mu.Lock()
					lastUbusSet = args[3]
					mu.Unlock()

					return `{}`, "", 0, nil
				}
			}
		}

		return "", fmt.Sprintf("unexpected %s %v", name, args), 1, nil
	}

	newChecker := func(t *testing.T, installedCore, tempRoot, ghURL, customFeed string) (*update.Checker, *config.Store) {
		t.Helper()
		store, err := config.NewStore(t.TempDir(), "config.json", t.TempDir())
		if err != nil {
			t.Fatal(err)
		}
		c, err := update.New(t.Context(), store, discardLogger(), update.Options{
			Version:          "0.1.0",
			InstalledCore:    installedCore,
			EmbeddedPin:      samplePinV1,
			APK:              apkBin,
			APKKeysDir:       keysDir,
			FeedFile:         customFeed,
			GitHubAPI:        ghURL,
			MetaboxBinary:    metaboxBin,
			UBus:             ubusBin,
			SelfUpdateScript: helperScript,
			HealthURL:        "http://127.0.0.1:8088/healthz",
			TempDir:          tempRoot,
			Space: update.SpaceProbe{
				MemAvailable:    func() (int64, bool, error) { return 256 << 20, true, nil },
				StatfsAvailable: func(string) (int64, error) { return 256 << 20, nil },
			},
			Command: runner,
			Now:     func() time.Time { return time.Unix(1_700_000_500, 0) },
		})
		if err != nil {
			t.Fatal(err)
		}

		return c, store
	}

	t.Run("enforces depends:sing-box-extended>=<fork> before launching helper", func(t *testing.T) {
		c, _ := newChecker(t, "1.14.3-extended-2.7.3", filepath.Join(t.TempDir(), "tmp"), srv.URL, feedFile)
		_, err := c.InstallPanel(t.Context(), update.PanelInstallRequest{})
		depErr, ok := errors.AsType[*update.CoreDependencyError](err)
		if !ok {
			t.Fatalf("expected CoreDependencyError, got %v", err)
		}
		if depErr.Required != "1.14.10.2.7.6" || depErr.Installed != "1.14.3-extended-2.7.3" {
			t.Errorf("unexpected dependency error fields: %+v", depErr)
		}
	})

	t.Run("installs from subscribed apk feed, stages previous.apk and registers one-shot procd service", func(t *testing.T) {
		tempRoot := filepath.Join(t.TempDir(), "tmp")
		c, store := newChecker(t, "1.14.10-extended-2.7.6", tempRoot, srv.URL, feedFile)

		out, err := c.InstallPanel(t.Context(), update.PanelInstallRequest{})
		if err != nil {
			t.Fatalf("InstallPanel from feed: %v", err)
		}
		if out.Phase != update.PanelApplying || out.TargetVersion != "0.2.0" || out.PreviousVersion != "0.1.0" {
			t.Fatalf("unexpected PanelUpdate outcome: %+v", out)
		}

		candData, err := os.ReadFile(filepath.Join(tempRoot, "metabox-self-update", "candidate.apk"))
		if err != nil || string(candData) != pkgV2Bytes {
			t.Fatalf("staged candidate.apk = %q, err=%v", candData, err)
		}
		prevData, err := os.ReadFile(filepath.Join(tempRoot, "metabox-self-update", "previous.apk"))
		if err != nil || string(prevData) != pkgV1Bytes {
			t.Fatalf("staged previous.apk = %q, err=%v", prevData, err)
		}

		rawUpdateJSON, err := store.ReadPanelUpdate(t.Context())
		if err != nil {
			t.Fatalf("ReadPanelUpdate: %v", err)
		}
		if !strings.Contains(string(rawUpdateJSON), `"phase":"applying"`) {
			t.Errorf("unexpected update.json: %s", rawUpdateJSON)
		}

		mu.Lock()
		ubusPayload := lastUbusSet
		mu.Unlock()

		var parsed struct {
			Name      string `json:"name"`
			Instances map[string]struct {
				Command []string    `json:"command"`
				Stdout  bool        `json:"stdout"`
				Stderr  bool        `json:"stderr"`
				Respawn interface{} `json:"respawn"`
			} `json:"instances"`
		}
		if err := json.Unmarshal([]byte(ubusPayload), &parsed); err != nil {
			t.Fatalf("parse ubus service set payload: %v", err)
		}
		inst, ok := parsed.Instances["update"]
		if parsed.Name != "metabox-update" || !ok || !inst.Stdout || !inst.Stderr || inst.Respawn != nil {
			t.Fatalf("unexpected procd service registration: %+v", parsed)
		}
		if inst.Command[0] != helperScript || !slices.Contains(inst.Command, "0.2.0") || !slices.Contains(inst.Command, "http://127.0.0.1:8088/healthz") {
			t.Fatalf("unexpected helper argv: %v", inst.Command)
		}
	})

	t.Run("falls back to GitHub Releases when feed is unreachable", func(t *testing.T) {
		feedDown.Store(true)
		defer feedDown.Store(false)

		tempRoot := filepath.Join(t.TempDir(), "tmp")
		c, _ := newChecker(t, "1.14.10-extended-2.7.6", tempRoot, srv.URL, feedFile)

		out, err := c.InstallPanel(t.Context(), update.PanelInstallRequest{})
		if err != nil {
			t.Fatalf("InstallPanel GitHub fallback: %v", err)
		}
		if out.TargetVersion != "0.2.0" {
			t.Fatalf("TargetVersion = %q, want 0.2.0", out.TargetVersion)
		}
		if _, err := os.Stat(filepath.Join(tempRoot, "metabox-self-update", "previous.apk")); err != nil {
			t.Fatalf("expected previous.apk staged from GitHub fallback: %v", err)
		}
	})

	t.Run("manual browser upload rejects untrusted or non-metaboxd packages and refuses offline without previous.apk", func(t *testing.T) {
		offlineSrv := httptest.NewServer(http.NotFoundHandler())
		defer offlineSrv.Close()

		tempRoot := filepath.Join(t.TempDir(), "tmp")
		absentFeed := filepath.Join(t.TempDir(), "no-feed.list")
		c, _ := newChecker(t, "1.14.10-extended-2.7.6", tempRoot, offlineSrv.URL, absentFeed)

		_, err := c.InstallPanel(t.Context(), update.PanelInstallRequest{
			Upload:     strings.NewReader(badSigBytes),
			UploadSize: int64(len(badSigBytes)),
		})
		if !errors.Is(err, update.ErrVerificationFailed) {
			t.Fatalf("untrusted upload: got %v, want ErrVerificationFailed", err)
		}

		_, err = c.InstallPanel(t.Context(), update.PanelInstallRequest{
			Upload:     strings.NewReader(foreignBytes),
			UploadSize: int64(len(foreignBytes)),
		})
		if !errors.Is(err, update.ErrVerificationFailed) {
			t.Fatalf("foreign package upload: got %v, want ErrVerificationFailed", err)
		}

		_, err = c.InstallPanel(t.Context(), update.PanelInstallRequest{
			Upload:     strings.NewReader(pkgV2Bytes),
			UploadSize: int64(len(pkgV2Bytes)),
		})
		if !errors.Is(err, update.ErrRollbackUnavailable) {
			t.Fatalf("offline upload without previous.apk: got %v, want ErrRollbackUnavailable", err)
		}

		out, err := c.InstallPanel(t.Context(), update.PanelInstallRequest{
			Upload:             bytes.NewReader([]byte(pkgV2Bytes)),
			UploadSize:         int64(len(pkgV2Bytes)),
			PreviousUpload:     bytes.NewReader([]byte(pkgV1Bytes)),
			PreviousUploadSize: int64(len(pkgV1Bytes)),
		})
		if err != nil {
			t.Fatalf("offline upload with supplied previous.apk: %v", err)
		}
		if out.Phase != update.PanelApplying || out.TargetVersion != "0.2.0" {
			t.Fatalf("unexpected outcome: %+v", out)
		}
	})
}

func TestSelfUpdateHelperScriptConfirmsAndRollsBackUnderPOSIXSh(t *testing.T) {
	sh, err := exec.LookPath("sh")
	if err != nil {
		t.Skip("no sh on this host")
	}

	scriptPath, err := filepath.Abs("../../package/lib/metabox/self-update")
	if err != nil {
		t.Fatal(err)
	}

	t.Run("healthy target version writes confirmed, caches candidate as previous.apk and deletes procd service", func(t *testing.T) {
		var reportedVersion atomic.Value
		reportedVersion.Store("0.1.0")

		healthSrv := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
			if r.URL.Path != "/healthz" {
				http.NotFound(w, r)

				return
			}
			ver, _ := reportedVersion.Load().(string)
			_ = json.NewEncoder(w).Encode(map[string]string{"status": "ok", "version": ver})
		}))
		defer healthSrv.Close()

		dir := t.TempDir()
		stageDir := filepath.Join(dir, "tmp", "metabox-self-update")
		if err := os.MkdirAll(stageDir, 0o700); err != nil {
			t.Fatal(err)
		}
		candPath := filepath.Join(stageDir, "candidate.apk")
		prevPath := filepath.Join(stageDir, "previous.apk")
		if err := os.WriteFile(candPath, []byte("pkg-0.2.0"), 0o600); err != nil {
			t.Fatal(err)
		}
		if err := os.WriteFile(prevPath, []byte("pkg-0.1.0"), 0o600); err != nil {
			t.Fatal(err)
		}

		apkLog := filepath.Join(dir, "apk.log")
		ubusLog := filepath.Join(dir, "ubus.log")
		versionMarker := filepath.Join(dir, "active-version")

		fakeAPK := filepath.Join(dir, "apk")
		apkScript := fmt.Sprintf("#!/bin/sh\nprintf '%%s\\n' \"$*\" >> %q\nfor a in \"$@\"; do [ \"$a\" = \"--allow-untrusted\" ] && exit 99; done\ncp \"$3\" %q 2>/dev/null || cp \"$2\" %q\nexit 0\n",
			apkLog, versionMarker, versionMarker)
		if err := os.WriteFile(fakeAPK, []byte(apkScript), 0o755); err != nil {
			t.Fatal(err)
		}

		fakeInit := filepath.Join(dir, "metaboxd-init")
		if err := os.WriteFile(fakeInit, []byte("#!/bin/sh\nexit 0\n"), 0o755); err != nil {
			t.Fatal(err)
		}

		fakeUBus := filepath.Join(dir, "ubus")
		if err := os.WriteFile(fakeUBus, []byte(fmt.Sprintf("#!/bin/sh\nprintf '%%s\\n' \"$*\" >> %q\nexit 0\n", ubusLog)), 0o755); err != nil {
			t.Fatal(err)
		}

		go func() {
			time.Sleep(150 * time.Millisecond)
			reportedVersion.Store("0.2.0")
		}()

		stateFile := filepath.Join(dir, "state", "update.json")
		cmd := exec.CommandContext(t.Context(), sh, scriptPath,
			"--state-file", stateFile,
			"--candidate", candPath,
			"--previous", prevPath,
			"--target-version", "0.2.0",
			"--previous-version", "0.1.0",
			"--health-url", healthSrv.URL+"/healthz",
			"--apk", fakeAPK,
			"--init-script", fakeInit,
			"--ubus", fakeUBus,
			"--started-at", "1700000500",
			"--timeout", "3",
		)
		out, err := cmd.CombinedOutput()
		if err != nil {
			t.Fatalf("self-update happy path failed: %v\noutput: %s", err, out)
		}

		rawState, err := os.ReadFile(stateFile)
		if err != nil {
			t.Fatalf("read update.json: %v", err)
		}
		var result update.PanelUpdate
		if err := json.Unmarshal(rawState, &result); err != nil {
			t.Fatalf("parse update.json %q: %v", rawState, err)
		}
		if result.Phase != update.PanelConfirmed || result.TargetVersion != "0.2.0" || result.PreviousVersion != "0.1.0" {
			t.Fatalf("unexpected confirmed update.json: %+v", result)
		}
		if _, err := os.Stat(candPath); !errors.Is(err, os.ErrNotExist) {
			t.Errorf("candidate.apk was not removed after success")
		}
		cachedPrev, err := os.ReadFile(prevPath)
		if err != nil || string(cachedPrev) != "pkg-0.2.0" {
			t.Errorf("expected winning package cached at previous.apk, got %q err=%v", cachedPrev, err)
		}
		ubusCalls, _ := os.ReadFile(ubusLog)
		if !strings.Contains(string(ubusCalls), `call service delete {"name":"metabox-update"}`) {
			t.Errorf("expected transient procd service deletion, got %q", ubusCalls)
		}
	})

	t.Run("unresponsive target daemon downgrades to previous.apk via apk and records rolled_back", func(t *testing.T) {
		dir := t.TempDir()
		installedMarker := filepath.Join(dir, "installed-pkg")

		healthSrv := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, _ *http.Request) {
			cur, _ := os.ReadFile(installedMarker)
			if string(cur) == "pkg-0.1.0" {
				_ = json.NewEncoder(w).Encode(map[string]string{"status": "ok", "version": "0.1.0"})

				return
			}
			http.Error(w, "crashed", http.StatusBadGateway)
		}))
		defer healthSrv.Close()

		stageDir := filepath.Join(dir, "tmp", "metabox-self-update")
		if err := os.MkdirAll(stageDir, 0o700); err != nil {
			t.Fatal(err)
		}
		candPath := filepath.Join(stageDir, "candidate.apk")
		prevPath := filepath.Join(stageDir, "previous.apk")
		if err := os.WriteFile(candPath, []byte("pkg-0.2.0-broken"), 0o600); err != nil {
			t.Fatal(err)
		}
		if err := os.WriteFile(prevPath, []byte("pkg-0.1.0"), 0o600); err != nil {
			t.Fatal(err)
		}

		apkLog := filepath.Join(dir, "apk.log")
		fakeAPK := filepath.Join(dir, "apk")
		apkScript := fmt.Sprintf("#!/bin/sh\nprintf '%%s\\n' \"$*\" >> %q\nfor a in \"$@\"; do [ \"$a\" = \"--allow-untrusted\" ] && exit 99; last=\"$a\"; done\ncp \"$last\" %q\nexit 0\n",
			apkLog, installedMarker)
		if err := os.WriteFile(fakeAPK, []byte(apkScript), 0o755); err != nil {
			t.Fatal(err)
		}

		fakeInit := filepath.Join(dir, "metaboxd-init")
		if err := os.WriteFile(fakeInit, []byte("#!/bin/sh\nexit 0\n"), 0o755); err != nil {
			t.Fatal(err)
		}
		fakeUBus := filepath.Join(dir, "ubus")
		if err := os.WriteFile(fakeUBus, []byte("#!/bin/sh\nexit 0\n"), 0o755); err != nil {
			t.Fatal(err)
		}

		stateFile := filepath.Join(dir, "state", "update.json")
		cmd := exec.CommandContext(t.Context(), sh, scriptPath,
			"--state-file", stateFile,
			"--candidate", candPath,
			"--previous", prevPath,
			"--target-version", "0.2.0",
			"--previous-version", "0.1.0",
			"--health-url", healthSrv.URL+"/healthz",
			"--apk", fakeAPK,
			"--init-script", fakeInit,
			"--ubus", fakeUBus,
			"--started-at", "1700000600",
			"--timeout", "1",
		)
		_ = cmd.Run()

		rawState, err := os.ReadFile(stateFile)
		if err != nil {
			t.Fatalf("read update.json after rollback: %v", err)
		}
		var result update.PanelUpdate
		if err := json.Unmarshal(rawState, &result); err != nil {
			t.Fatalf("parse update.json %q: %v", rawState, err)
		}
		if result.Phase != update.PanelRolledBack || !strings.Contains(result.Reason, "0.2.0") {
			t.Fatalf("expected rolled_back outcome with reason, got %+v", result)
		}
		restoredPkg, err := os.ReadFile(installedMarker)
		if err != nil || string(restoredPkg) != "pkg-0.1.0" {
			t.Fatalf("installed package after rollback = %q, err=%v; want pkg-0.1.0", restoredPkg, err)
		}
		callsRaw, _ := os.ReadFile(apkLog)
		if strings.Contains(string(callsRaw), "--allow-untrusted") {
			t.Fatalf("apk invoked with --allow-untrusted: %s", callsRaw)
		}
	})
}
