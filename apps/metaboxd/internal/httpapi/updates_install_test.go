package httpapi_test

import (
	"bytes"
	"context"
	"crypto/sha256"
	"encoding/hex"
	"encoding/json"
	"io"
	"log/slog"
	"net/http"
	"net/http/httptest"
	"os"
	"path/filepath"
	"strings"
	"sync"
	"sync/atomic"
	"testing"
	"time"

	"metabox/internal/apply"
	"metabox/internal/clashapi"
	"metabox/internal/config"
	"metabox/internal/contract"
	"metabox/internal/httpapi"
	"metabox/internal/locale"
	"metabox/internal/procd"
	"metabox/internal/update"
)

type stubApplyService struct {
	mu  sync.Mutex
	pid int
}

func (s *stubApplyService) Check(context.Context, string, string) error  { return nil }
func (s *stubApplyService) Halt(context.Context) error                   { return nil }
func (s *stubApplyService) Start(context.Context) error                  { return nil }
func (s *stubApplyService) Launch(context.Context) (procd.Launch, error) { return procd.Launch{}, nil }
func (s *stubApplyService) CrashMark(context.Context) string             { return "" }
func (s *stubApplyService) Crash(context.Context, string) (string, error) {
	return "", nil
}

func (s *stubApplyService) Restart(context.Context) error {
	s.mu.Lock()
	defer s.mu.Unlock()
	s.pid++

	return nil
}

func (s *stubApplyService) PID(context.Context) (int, error) {
	s.mu.Lock()
	defer s.mu.Unlock()

	return s.pid, nil
}

type stubApplyHealth struct{}

func (stubApplyHealth) Wait(context.Context, clashapi.Settings) error { return nil }

func TestHTTPUpdatesCoreAndPanelInstallEndpoints(t *testing.T) {
	coreBytes := []byte("valid-singbox-extended-1.14.10-apk")
	coreSum := sha256.Sum256(coreBytes)
	coreHex := hex.EncodeToString(coreSum[:])
	pinV2 := coreHex + "  sing-box-extended_1.14.10-extended-2.7.6_openwrt_aarch64_cortex-a53.apk\n"

	const (
		panelV1 = "signed-panel-0.1.0-r0"
		panelV2 = "signed-panel-0.2.0-r0"
	)

	var tamperCore atomic.Bool
	var upstreamURL string

	upstream := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		switch r.URL.Path {
		case "/repos/mderkach/metabox/releases":
			_ = json.NewEncoder(w).Encode([]map[string]any{
				{
					"tag_name":   "v0.2.0",
					"draft":      false,
					"prerelease": false,
					"body":       "0.2.0 changelog",
					"assets": []map[string]any{
						{"name": "metaboxd-0.2.0-r0.apk", "browser_download_url": upstreamURL + "/dl/metaboxd-0.2.0-r0.apk", "size": len(panelV2)},
						{"name": "sing-box-extended.sha256", "browser_download_url": upstreamURL + "/dl/sing-box-extended.sha256", "size": len(pinV2)},
					},
				},
				{
					"tag_name":   "v0.1.0",
					"draft":      false,
					"prerelease": false,
					"body":       "0.1.0 changelog",
					"assets": []map[string]any{
						{"name": "metaboxd-0.1.0-r0.apk", "browser_download_url": upstreamURL + "/dl/metaboxd-0.1.0-r0.apk", "size": len(panelV1)},
					},
				},
			})
		case "/dl/sing-box-extended.sha256":
			_, _ = w.Write([]byte(pinV2))
		case "/dl/metaboxd-0.2.0-r0.apk":
			_, _ = w.Write([]byte(panelV2))
		case "/dl/metaboxd-0.1.0-r0.apk":
			_, _ = w.Write([]byte(panelV1))
		case "/core/v1.14.10-extended-2.7.6/sing-box-extended_1.14.10-extended-2.7.6_openwrt_aarch64_cortex-a53.apk":
			if tamperCore.Load() {
				_, _ = w.Write([]byte("corrupted-core-bytes"))

				return
			}
			_, _ = w.Write(coreBytes)
		default:
			http.NotFound(w, r)
		}
	}))
	defer upstream.Close()
	upstreamURL = upstream.URL

	dir := t.TempDir()
	cfgDir := filepath.Join(dir, "cfg")
	stateDir := filepath.Join(dir, "state")
	tempRoot := filepath.Join(dir, "tmp")
	binDir := filepath.Join(dir, "bin")
	keysDir := filepath.Join(dir, "keys")
	for _, d := range []string{cfgDir, stateDir, tempRoot, binDir, keysDir} {
		if err := os.MkdirAll(d, 0o700); err != nil {
			t.Fatal(err)
		}
	}

	store, err := config.NewStore(cfgDir, "config.json", stateDir)
	if err != nil {
		t.Fatal(err)
	}
	if err := store.Write(t.Context(), []byte(`{"experimental":{"clash_api":{"external_controller":"127.0.0.1:9090"}}}`)); err != nil {
		t.Fatal(err)
	}

	mkExec := func(name, content string) string {
		p := filepath.Join(binDir, name)
		if writeErr := os.WriteFile(p, []byte(content), 0o755); writeErr != nil {
			t.Fatal(writeErr)
		}

		return p
	}
	apkBin := mkExec("apk", "#!/bin/sh\n")
	ubusBin := mkExec("ubus", "#!/bin/sh\n")
	helperScript := mkExec("self-update", "#!/bin/sh\n")
	singboxBin := mkExec("sing-box", "singbox-1.14.3")
	metaboxBin := mkExec("metaboxd", "metaboxd-0.1.0")
	archFile := filepath.Join(dir, "arch")
	if err := os.WriteFile(archFile, []byte("aarch64_cortex-a53\n"), 0o600); err != nil {
		t.Fatal(err)
	}

	var activeCoreVer atomic.Value
	activeCoreVer.Store("1.14.3-extended-2.7.3")

	var availMem atomic.Int64
	availMem.Store(512 << 20)

	runner := func(_ context.Context, name string, args ...string) (string, string, int, error) {
		switch name {
		case apkBin:
			switch args[0] {
			case "add":
				_ = os.WriteFile(singboxBin, []byte("singbox-1.14.10"), 0o755)
				activeCoreVer.Store("1.14.10-extended-2.7.6")

				return "OK", "", 0, nil
			case "verify":
				raw, readErr := os.ReadFile(args[3])
				if readErr != nil || strings.HasPrefix(string(raw), "bad-") {
					return "", "UNTRUSTED", 1, nil
				}

				return "OK", "", 0, nil
			case "adbdump":
				raw, _ := os.ReadFile(args[3])
				switch string(raw) {
				case panelV1:
					return `{"info":{"name":"metaboxd","version":"0.1.0-r0","arch":"aarch64_cortex-a53","depends":["sing-box-extended>=1.14.3.2.7.3"]}}`, "", 0, nil
				case panelV2:
					return `{"info":{"name":"metaboxd","version":"0.2.0-r0","arch":"aarch64_cortex-a53","depends":["sing-box-extended>=1.14.10.2.7.6"]}}`, "", 0, nil
				default:
					return "", "invalid package", 1, nil
				}
			}
		case ubusBin:
			return `{}`, "", 0, nil
		}

		return "", "", 1, nil
	}

	log := slog.New(slog.NewTextHandler(io.Discard, nil))
	svc := &stubApplyService{pid: 10}
	mgr := apply.New(store, svc, stubApplyHealth{}, nil, log, apply.Options{
		Window:          time.Minute,
		CycleTimeout:    5 * time.Second,
		ConfigDir:       cfgDir,
		ConfigName:      "config.json",
		ProcessInterval: 5 * time.Millisecond,
	})
	defer mgr.Close()

	coreTx := apply.NewCore(mgr, store, svc, stubApplyHealth{}, nil, log, apply.CoreOptions{
		Window:        time.Minute,
		CycleTimeout:  5 * time.Second,
		APK:           apkBin,
		SingboxBinary: singboxBin,
		Command:       runner,
	})
	defer coreTx.Close()

	checker, err := update.New(t.Context(), store, log, update.Options{
		Version:       "0.1.0",
		InstalledCore: "1.14.3-extended-2.7.3",
		LiveInstalledCore: func() string {
			v, _ := activeCoreVer.Load().(string)

			return v
		},
		EmbeddedPin:        testPinManifest,
		Lang:               locale.English,
		APK:                apkBin,
		APKKeysDir:         keysDir,
		APKArchFile:        archFile,
		FeedFile:           filepath.Join(dir, "absent.list"),
		GitHubAPI:          upstream.URL,
		CoreReleaseBaseURL: upstream.URL + "/core",
		SingboxBinary:      singboxBin,
		MetaboxBinary:      metaboxBin,
		UBus:               ubusBin,
		SelfUpdateScript:   helperScript,
		TempDir:            tempRoot,
		Space: update.SpaceProbe{
			MemAvailable:    func() (int64, bool, error) { return availMem.Load(), true, nil },
			StatfsAvailable: func(string) (int64, error) { return 512 << 20, nil },
		},
		Command: runner,
		Now:     func() time.Time { return time.Unix(1_700_001_000, 0) },
	})
	if err != nil {
		t.Fatal(err)
	}

	api := httpapi.NewServer(mgr, store, log, httpapi.Options{
		Lang:           locale.English,
		Version:        "0.1.0",
		SingboxVersion: "1.14.3-extended-2.7.3",
		LiveCoreBuild: func() (string, []string) {
			v, _ := activeCoreVer.Load().(string)

			return v, nil
		},
		Updates:       checker,
		CoreUpdates:   coreTx,
		ConfirmWindow: time.Minute,
	})
	srv := httptest.NewServer(api)
	defer srv.Close()

	doPost := func(path, contentType string, body []byte) *http.Response {
		t.Helper()
		var reader io.Reader
		if body != nil {
			reader = bytes.NewReader(body)
		}
		req, reqErr := http.NewRequestWithContext(t.Context(), http.MethodPost, srv.URL+path, reader)
		if reqErr != nil {
			t.Fatal(reqErr)
		}
		req.Header.Set("Origin", srv.URL)
		if contentType != "" {
			req.Header.Set("Content-Type", contentType)
		}
		resp, doErr := http.DefaultClient.Do(req)
		if doErr != nil {
			t.Fatal(doErr)
		}

		return resp
	}

	checkRes := doPost("/api/updates/check", "", nil)
	_ = checkRes.Body.Close()
	if checkRes.StatusCode != http.StatusOK {
		t.Fatalf("POST /api/updates/check status = %d", checkRes.StatusCode)
	}

	panelEarlyRes := doPost("/api/updates/panel", "", nil)
	var depErrResp contract.Error
	_ = json.NewDecoder(panelEarlyRes.Body).Decode(&depErrResp)
	_ = panelEarlyRes.Body.Close()
	if panelEarlyRes.StatusCode != http.StatusConflict || depErrResp.Code != contract.ErrCoreDependencyUnsatisfied {
		t.Fatalf("early POST /api/updates/panel: got %d %+v, want 409 core_dependency_unsatisfied", panelEarlyRes.StatusCode, depErrResp)
	}

	availMem.Store(10 << 20)
	shortageRes := doPost("/api/updates/core", "", nil)
	var shortageResp struct {
		Code    contract.ErrorCode                `json:"code"`
		Details contract.InsufficientSpaceDetails `json:"details"`
	}
	_ = json.NewDecoder(shortageRes.Body).Decode(&shortageResp)
	_ = shortageRes.Body.Close()
	if shortageRes.StatusCode != http.StatusInsufficientStorage || shortageResp.Code != contract.ErrInsufficientSpace ||
		shortageResp.Details.Resource != contract.SpaceResourceMemory || shortageResp.Details.AvailableBytes != (10<<20) {
		t.Fatalf("low RAM POST /api/updates/core: got %d %+v", shortageRes.StatusCode, shortageResp)
	}
	availMem.Store(512 << 20)

	tamperCore.Store(true)
	tamperRes := doPost("/api/updates/core", "", nil)
	var tamperErr contract.Error
	_ = json.NewDecoder(tamperRes.Body).Decode(&tamperErr)
	_ = tamperRes.Body.Close()
	if tamperRes.StatusCode != http.StatusUnprocessableEntity || tamperErr.Code != contract.ErrPackageVerificationFailed {
		t.Fatalf("tampered POST /api/updates/core: got %d %+v", tamperRes.StatusCode, tamperErr)
	}
	tamperCore.Store(false)

	startCoreRes := doPost("/api/updates/core", "", nil)
	var startedTx contract.Transaction
	_ = json.NewDecoder(startCoreRes.Body).Decode(&startedTx)
	_ = startCoreRes.Body.Close()
	if startCoreRes.StatusCode != http.StatusAccepted || startedTx.ID == "" {
		t.Fatalf("POST /api/updates/core: got %d %+v", startCoreRes.StatusCode, startedTx)
	}

	var awaitingTx contract.Transaction
	deadline := time.Now().Add(3 * time.Second)
	for time.Now().Before(deadline) {
		pollRes, pollErr := http.Get(srv.URL + "/api/updates/core/" + startedTx.ID)
		if pollErr != nil {
			t.Fatal(pollErr)
		}
		_ = json.NewDecoder(pollRes.Body).Decode(&awaitingTx)
		_ = pollRes.Body.Close()
		if awaitingTx.Phase == contract.PhaseAwaitingConfirm {
			break
		}
		time.Sleep(5 * time.Millisecond)
	}
	if awaitingTx.Phase != contract.PhaseAwaitingConfirm {
		t.Fatalf("core transaction did not reach awaiting_confirm: %+v", awaitingTx)
	}

	statusRes, err := http.Get(srv.URL + "/api/status")
	if err != nil {
		t.Fatal(err)
	}
	var statusBody contract.Status
	_ = json.NewDecoder(statusRes.Body).Decode(&statusBody)
	_ = statusRes.Body.Close()
	if statusBody.CoreTransaction == nil || statusBody.CoreTransaction.ID != startedTx.ID ||
		statusBody.CoreTransactionHref != "/api/updates/core/"+startedTx.ID {
		t.Fatalf("GET /api/status missing active CoreTransaction reference: %+v", statusBody)
	}

	busyPanelRes := doPost("/api/updates/panel", "", nil)
	var busyErr contract.Error
	_ = json.NewDecoder(busyPanelRes.Body).Decode(&busyErr)
	_ = busyPanelRes.Body.Close()
	if busyPanelRes.StatusCode != http.StatusConflict || busyErr.Code != contract.ErrApplyInProgress {
		t.Fatalf("POST /api/updates/panel during core window: got %d %+v, want 409 apply_in_progress", busyPanelRes.StatusCode, busyErr)
	}

	confirmRes := doPost("/api/updates/core/"+startedTx.ID+"/confirm", "", nil)
	var confirmedTx contract.Transaction
	_ = json.NewDecoder(confirmRes.Body).Decode(&confirmedTx)
	_ = confirmRes.Body.Close()
	if confirmRes.StatusCode != http.StatusOK || confirmedTx.Phase != contract.PhaseConfirmed {
		t.Fatalf("POST /api/updates/core/{id}/confirm: got %d %+v", confirmRes.StatusCode, confirmedTx)
	}

	badUploadRes := doPost("/api/updates/panel", "application/octet-stream", []byte("bad-unsigned-apk"))
	var badUploadErr contract.Error
	_ = json.NewDecoder(badUploadRes.Body).Decode(&badUploadErr)
	_ = badUploadRes.Body.Close()
	if badUploadRes.StatusCode != http.StatusUnprocessableEntity || badUploadErr.Code != contract.ErrPackageVerificationFailed {
		t.Fatalf("untrusted browser upload: got %d %+v", badUploadRes.StatusCode, badUploadErr)
	}

	uploadRes := doPost("/api/updates/panel", "application/octet-stream", []byte(panelV2))
	var panelOut contract.PanelUpdate
	_ = json.NewDecoder(uploadRes.Body).Decode(&panelOut)
	_ = uploadRes.Body.Close()
	if uploadRes.StatusCode != http.StatusAccepted || panelOut.Phase != contract.PanelUpdateApplying || panelOut.TargetVersion != "0.2.0" {
		t.Fatalf("POST /api/updates/panel upload: got %d %+v", uploadRes.StatusCode, panelOut)
	}

	updatesRes, err := http.Get(srv.URL + "/api/updates")
	if err != nil {
		t.Fatal(err)
	}
	var updatesSnap contract.Updates
	_ = json.NewDecoder(updatesRes.Body).Decode(&updatesSnap)
	_ = updatesRes.Body.Close()
	if updatesSnap.InstalledCore != "1.14.10-extended-2.7.6" || updatesSnap.SelfUpdate == nil || updatesSnap.SelfUpdate.TargetVersion != "0.2.0" {
		t.Fatalf("GET /api/updates after core confirm + panel launch: %+v", updatesSnap)
	}

	delReq, err := http.NewRequestWithContext(t.Context(), http.MethodDelete, srv.URL+"/api/updates/panel", nil)
	if err != nil {
		t.Fatal(err)
	}
	delReq.Header.Set("Origin", srv.URL)
	delRes, err := http.DefaultClient.Do(delReq)
	if err != nil {
		t.Fatal(err)
	}
	_ = delRes.Body.Close()
	if delRes.StatusCode != http.StatusNoContent {
		t.Fatalf("DELETE /api/updates/panel: got %d, want 204", delRes.StatusCode)
	}
}
