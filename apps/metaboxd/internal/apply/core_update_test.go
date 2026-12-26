package apply_test

import (
	"context"
	"crypto/sha256"
	"encoding/hex"
	"errors"
	"io"
	"log/slog"
	"os"
	"path/filepath"
	"slices"
	"strings"
	"sync"
	"sync/atomic"
	"testing"
	"time"

	"metabox/internal/apply"
	"metabox/internal/clashapi"
	"metabox/internal/config"
)

type coreClock struct {
	mu      sync.Mutex
	timers  []chan time.Time
	waiting chan struct{}
}

func newCoreClock() *coreClock {
	return &coreClock{waiting: make(chan struct{}, 8)}
}

func (c *coreClock) After(_ time.Duration) <-chan time.Time {
	c.mu.Lock()
	defer c.mu.Unlock()

	ch := make(chan time.Time, 1)
	c.timers = append(c.timers, ch)
	select {
	case c.waiting <- struct{}{}:
	default:
	}

	return ch
}

func (c *coreClock) expireNext(t *testing.T) {
	t.Helper()
	select {
	case <-c.waiting:
	case <-time.After(3 * time.Second):
		t.Fatal("timed out waiting for confirmation window timer")
	}

	c.mu.Lock()
	if len(c.timers) == 0 {
		c.mu.Unlock()
		t.Fatal("no confirmation window timer armed")
	}
	ch := c.timers[0]
	c.timers = c.timers[1:]
	c.mu.Unlock()

	ch <- time.Now()
}

type coreFakeService struct {
	mu         sync.Mutex
	pid        int
	restarts   int
	restartErr error
	crash      string
}

func (s *coreFakeService) Restart(context.Context) error {
	s.mu.Lock()
	defer s.mu.Unlock()
	if s.restartErr != nil {
		return s.restartErr
	}
	s.restarts++
	s.pid += 10

	return nil
}

func (s *coreFakeService) PID(context.Context) (int, error) {
	s.mu.Lock()
	defer s.mu.Unlock()

	return s.pid, nil
}

func (s *coreFakeService) CrashMark(context.Context) string { return "" }

func (s *coreFakeService) Crash(context.Context, string) (string, error) {
	s.mu.Lock()
	defer s.mu.Unlock()

	return s.crash, nil
}

type coreFakeHealth struct {
	fn func(context.Context, clashapi.Settings) error
}

func (h coreFakeHealth) Wait(ctx context.Context, settings clashapi.Settings) error {
	if h.fn != nil {
		return h.fn(ctx, settings)
	}

	return nil
}

func waitCorePhase(t *testing.T, coreTx *apply.Core, want apply.Phase) apply.Transaction {
	t.Helper()
	deadline := time.Now().Add(3 * time.Second)
	for time.Now().Before(deadline) {
		cur := coreTx.Current()
		if cur.Phase == want {
			return cur
		}
		time.Sleep(5 * time.Millisecond)
	}
	t.Fatalf("core transaction phase = %q, want %q (reason_code=%q reason=%q)",
		coreTx.Current().Phase, want, coreTx.Current().ReasonCode, coreTx.Current().Reason)

	return apply.Transaction{}
}

func makeCandidateStage(t *testing.T, root, payload string) apply.CoreCandidate {
	t.Helper()
	stageDir := filepath.Join(root, "metabox-core-update")
	if err := os.MkdirAll(stageDir, 0o700); err != nil {
		t.Fatal(err)
	}
	candPath := filepath.Join(stageDir, "candidate.apk")
	if err := os.WriteFile(candPath, []byte(payload), 0o600); err != nil {
		t.Fatal(err)
	}
	sum := sha256.Sum256([]byte(payload))

	return apply.CoreCandidate{
		Version:       "1.14.10-extended-2.7.6",
		SHA256:        hex.EncodeToString(sum[:]),
		StageDir:      stageDir,
		CandidatePath: candPath,
	}
}

func TestCoreInstallConfirmKeepsForkInitDisabledAndBlocksConcurrentApply(t *testing.T) {
	cfgDir := t.TempDir()
	stateDir := t.TempDir()
	tmpRoot := t.TempDir()
	binDir := t.TempDir()

	store, err := config.NewStore(cfgDir, "config.json", stateDir)
	if err != nil {
		t.Fatal(err)
	}
	if err := store.Write(t.Context(), []byte(`{"experimental":{"clash_api":{"external_controller":"127.0.0.1:9090"}}}`)); err != nil {
		t.Fatal(err)
	}

	singboxBin := filepath.Join(binDir, "sing-box")
	if err := os.WriteFile(singboxBin, []byte("old-singbox-v1"), 0o755); err != nil {
		t.Fatal(err)
	}
	forkInit := filepath.Join(binDir, "sing-box-init")
	if err := os.WriteFile(forkInit, []byte("#!/bin/sh\n"), 0o755); err != nil {
		t.Fatal(err)
	}
	apkBin := filepath.Join(binDir, "apk")
	if err := os.WriteFile(apkBin, []byte("#!/bin/sh\n"), 0o755); err != nil {
		t.Fatal(err)
	}

	var mu sync.Mutex
	var cmdCalls []string
	forkEnabled := false

	runner := func(_ context.Context, name string, args ...string) (string, string, int, error) {
		mu.Lock()
		defer mu.Unlock()

		switch name {
		case apkBin:
			cmdCalls = append(cmdCalls, "apk "+strings.Join(args[:3], " "))
			if !slices.Equal(args[:3], []string{"add", "--allow-untrusted", "--no-network"}) {
				return "", "missing --allow-untrusted --no-network", 1, nil
			}
			if writeErr := os.WriteFile(singboxBin, []byte("new-singbox-v2"), 0o755); writeErr != nil {
				return "", writeErr.Error(), 1, nil
			}
			forkEnabled = true

			return "OK", "", 0, nil
		case forkInit:
			action := args[0]
			cmdCalls = append(cmdCalls, "fork-init "+action)
			switch action {
			case "enabled", "running":
				if forkEnabled {
					return "", "", 0, nil
				}

				return "", "", 1, nil
			case "stop":
				return "", "", 0, nil
			case "disable":
				forkEnabled = false

				return "", "", 0, nil
			}
		}

		return "", "unexpected command", 1, nil
	}

	log := slog.New(slog.NewTextHandler(io.Discard, nil))
	clock := newCoreClock()
	mgrSvc := &fakeService{rec: &recorder{}, pid: 100}
	coreSvc := &coreFakeService{pid: 100}
	health := coreFakeHealth{}

	mgr := apply.New(store, mgrSvc, health, clock, log, apply.Options{
		Window:          time.Minute,
		CycleTimeout:    10 * time.Second,
		ConfigDir:       cfgDir,
		ConfigName:      "config.json",
		ProcessInterval: 5 * time.Millisecond,
	})
	defer mgr.Close()

	var installedNotified atomic.Int32
	coreTx := apply.NewCore(mgr, store, coreSvc, health, clock, log, apply.CoreOptions{
		Window:         time.Minute,
		CycleTimeout:   10 * time.Second,
		APK:            apkBin,
		SingboxBinary:  singboxBin,
		ForkInitScript: forkInit,
		OnInstalled:    func(context.Context) { installedNotified.Add(1) },
		Command:        runner,
	})
	defer coreTx.Close()

	cand := makeCandidateStage(t, tmpRoot, "core-apk-bytes")
	tx, err := coreTx.Start(t.Context(), func(context.Context) (apply.CoreCandidate, error) {
		return cand, nil
	})
	if err != nil {
		t.Fatalf("coreTx.Start: %v", err)
	}

	awaiting := waitCorePhase(t, coreTx, apply.PhaseAwaitingConfirm)
	if awaiting.ID != tx.ID {
		t.Fatalf("transaction ID changed: %q vs %q", awaiting.ID, tx.ID)
	}

	if _, err := mgr.Start(t.Context(), []byte(`{}`), apply.Lists{}, "", ""); !errors.Is(err, apply.ErrBusy) {
		t.Fatalf("competing Manager.Start during core window: got %v, want ErrBusy", err)
	}

	mu.Lock()
	stillEnabled := forkEnabled
	callsSnap := slices.Clone(cmdCalls)
	mu.Unlock()
	if stillEnabled {
		t.Fatal("fork /etc/init.d/sing-box stayed enabled after apk add")
	}
	if !slices.Contains(callsSnap, "apk add --allow-untrusted --no-network") || !slices.Contains(callsSnap, "fork-init disable") {
		t.Fatalf("expected apk add --allow-untrusted --no-network and fork-init disable, got %v", callsSnap)
	}

	confirmed, err := coreTx.Confirm(t.Context(), tx.ID)
	if err != nil {
		t.Fatalf("coreTx.Confirm: %v", err)
	}
	if confirmed.Phase != apply.PhaseConfirmed {
		t.Fatalf("confirmed phase = %q, want confirmed", confirmed.Phase)
	}
	if _, err := store.ReadCoreState(t.Context()); !errors.Is(err, config.ErrNoState) {
		t.Errorf("core-apply.json remained after Confirm: %v", err)
	}
	if _, err := os.Stat(cand.StageDir); !errors.Is(err, os.ErrNotExist) {
		t.Errorf("staging dir %s remained after Confirm: %v", cand.StageDir, err)
	}
	gotBin, err := os.ReadFile(singboxBin)
	if err != nil || string(gotBin) != "new-singbox-v2" {
		t.Fatalf("installed binary = %q, err=%v; want new-singbox-v2", gotBin, err)
	}
	if installedNotified.Load() == 0 {
		t.Error("expected OnInstalled callback to fire")
	}
}

func TestCoreRollbackOnHealthcheckFailureAndWindowExpiryVerifiesRestoredCore(t *testing.T) {
	t.Run("post-install healthcheck failure restores previous binary and verifies health", func(t *testing.T) {
		cfgDir := t.TempDir()
		stateDir := t.TempDir()
		tmpRoot := t.TempDir()
		binDir := t.TempDir()

		store, err := config.NewStore(cfgDir, "config.json", stateDir)
		if err != nil {
			t.Fatal(err)
		}
		if err := store.Write(t.Context(), []byte(`{"experimental":{"clash_api":{"external_controller":"127.0.0.1:9090"}}}`)); err != nil {
			t.Fatal(err)
		}

		singboxBin := filepath.Join(binDir, "sing-box")
		if err := os.WriteFile(singboxBin, []byte("good-singbox-v1"), 0o755); err != nil {
			t.Fatal(err)
		}
		apkBin := filepath.Join(binDir, "apk")
		if err := os.WriteFile(apkBin, []byte("#!/bin/sh\n"), 0o755); err != nil {
			t.Fatal(err)
		}

		runner := func(_ context.Context, _ string, _ ...string) (string, string, int, error) {
			if writeErr := os.WriteFile(singboxBin, []byte("broken-singbox-v2"), 0o755); writeErr != nil {
				return "", writeErr.Error(), 1, nil
			}

			return "OK", "", 0, nil
		}

		health := coreFakeHealth{
			fn: func(context.Context, clashapi.Settings) error {
				cur, _ := os.ReadFile(singboxBin)
				if string(cur) == "broken-singbox-v2" {
					return errors.New("broken core controller unreachable")
				}

				return nil
			},
		}

		log := slog.New(slog.NewTextHandler(io.Discard, nil))
		clock := newCoreClock()
		mgr := apply.New(store, &fakeService{rec: &recorder{}, pid: 1}, health, clock, log, apply.Options{
			Window:          time.Minute,
			CycleTimeout:    5 * time.Second,
			ConfigDir:       cfgDir,
			ConfigName:      "config.json",
			ProcessInterval: 5 * time.Millisecond,
		})
		defer mgr.Close()

		coreSvc := &coreFakeService{pid: 10}
		coreTx := apply.NewCore(mgr, store, coreSvc, health, clock, log, apply.CoreOptions{
			Window:        time.Minute,
			CycleTimeout:  5 * time.Second,
			APK:           apkBin,
			SingboxBinary: singboxBin,
			Command:       runner,
		})
		defer coreTx.Close()

		cand := makeCandidateStage(t, tmpRoot, "broken-core-apk")
		if _, err := coreTx.Start(t.Context(), func(context.Context) (apply.CoreCandidate, error) {
			return cand, nil
		}); err != nil {
			t.Fatal(err)
		}

		rolledBack := waitCorePhase(t, coreTx, apply.PhaseRolledBack)
		if rolledBack.ReasonCode != apply.ReasonHealthcheckFailed {
			t.Errorf("ReasonCode = %q, want healthcheck_failed", rolledBack.ReasonCode)
		}
		restoredBytes, err := os.ReadFile(singboxBin)
		if err != nil || string(restoredBytes) != "good-singbox-v1" {
			t.Fatalf("binary after rollback = %q, err=%v; want good-singbox-v1", restoredBytes, err)
		}
	})

	t.Run("rollback reinstalls backup/previous.apk with --no-network so apk db matches binary", func(t *testing.T) {
		cfgDir := t.TempDir()
		stateDir := t.TempDir()
		tmpRoot := t.TempDir()
		binDir := t.TempDir()

		store, err := config.NewStore(cfgDir, "config.json", stateDir)
		if err != nil {
			t.Fatal(err)
		}
		if err := store.Write(t.Context(), []byte(`{"experimental":{"clash_api":{"external_controller":"127.0.0.1:9090"}}}`)); err != nil {
			t.Fatal(err)
		}

		singboxBin := filepath.Join(binDir, "sing-box")
		if err := os.WriteFile(singboxBin, []byte("good-singbox-v1"), 0o755); err != nil {
			t.Fatal(err)
		}
		apkBin := filepath.Join(binDir, "apk")
		if err := os.WriteFile(apkBin, []byte("#!/bin/sh\n"), 0o755); err != nil {
			t.Fatal(err)
		}

		cand := makeCandidateStage(t, tmpRoot, "broken-core-apk")
		prevAPK := filepath.Join(cand.StageDir, "backup", "previous.apk")
		if err := os.MkdirAll(filepath.Dir(prevAPK), 0o700); err != nil {
			t.Fatal(err)
		}
		if err := os.WriteFile(prevAPK, []byte("good-core-v1-apk"), 0o600); err != nil {
			t.Fatal(err)
		}
		cand.BackupAPKPath = prevAPK

		var mu sync.Mutex
		var apkInstalls [][]string
		apkDBVersion := "1.14.3"

		runner := func(_ context.Context, name string, args ...string) (string, string, int, error) {
			if name != apkBin {
				return "", "unexpected binary", 1, nil
			}
			mu.Lock()
			apkInstalls = append(apkInstalls, slices.Clone(args))
			mu.Unlock()

			if len(args) != 4 || !slices.Equal(args[:3], []string{"add", "--allow-untrusted", "--no-network"}) {
				return "", "expected add --allow-untrusted --no-network <pkg>", 1, nil
			}
			pkgBytes, readErr := os.ReadFile(args[3])
			if readErr != nil {
				return "", readErr.Error(), 1, nil
			}
			if string(pkgBytes) == "broken-core-apk" {
				apkDBVersion = "1.14.10-broken"
				_ = os.WriteFile(singboxBin, []byte("broken-singbox-v2"), 0o755)
			} else if string(pkgBytes) == "good-core-v1-apk" {
				apkDBVersion = "1.14.3"
				_ = os.WriteFile(singboxBin, []byte("good-singbox-v1"), 0o755)
			}

			return "OK", "", 0, nil
		}

		health := coreFakeHealth{
			fn: func(context.Context, clashapi.Settings) error {
				cur, _ := os.ReadFile(singboxBin)
				if string(cur) == "broken-singbox-v2" {
					return errors.New("broken core controller unreachable")
				}

				return nil
			},
		}

		log := slog.New(slog.NewTextHandler(io.Discard, nil))
		clock := newCoreClock()
		mgr := apply.New(store, &fakeService{rec: &recorder{}, pid: 1}, health, clock, log, apply.Options{
			Window:          time.Minute,
			CycleTimeout:    5 * time.Second,
			ConfigDir:       cfgDir,
			ConfigName:      "config.json",
			ProcessInterval: 5 * time.Millisecond,
		})
		defer mgr.Close()

		coreTx := apply.NewCore(mgr, store, &coreFakeService{pid: 10}, health, clock, log, apply.CoreOptions{
			Window:        time.Minute,
			CycleTimeout:  5 * time.Second,
			APK:           apkBin,
			SingboxBinary: singboxBin,
			Command:       runner,
		})
		defer coreTx.Close()

		if _, err := coreTx.Start(t.Context(), func(context.Context) (apply.CoreCandidate, error) {
			return cand, nil
		}); err != nil {
			t.Fatal(err)
		}

		rolledBack := waitCorePhase(t, coreTx, apply.PhaseRolledBack)
		if rolledBack.ReasonCode != apply.ReasonHealthcheckFailed {
			t.Errorf("ReasonCode = %q, want healthcheck_failed", rolledBack.ReasonCode)
		}
		if apkDBVersion != "1.14.3" {
			t.Fatalf("apk DB version = %q, want 1.14.3 restored via previous.apk", apkDBVersion)
		}
		mu.Lock()
		callCount := len(apkInstalls)
		mu.Unlock()
		if callCount != 2 {
			t.Fatalf("expected 2 apk add calls (install + rollback), got %d", callCount)
		}
	})

	t.Run("confirmation window expiry rolls back and reports rollback_failed if restored core also fails", func(t *testing.T) {
		cfgDir := t.TempDir()
		stateDir := t.TempDir()
		tmpRoot := t.TempDir()
		binDir := t.TempDir()

		store, err := config.NewStore(cfgDir, "config.json", stateDir)
		if err != nil {
			t.Fatal(err)
		}
		if err := store.Write(t.Context(), []byte(`{"experimental":{"clash_api":{"external_controller":"127.0.0.1:9090"}}}`)); err != nil {
			t.Fatal(err)
		}

		singboxBin := filepath.Join(binDir, "sing-box")
		if err := os.WriteFile(singboxBin, []byte("prev-singbox-v1"), 0o755); err != nil {
			t.Fatal(err)
		}
		apkBin := filepath.Join(binDir, "apk")
		if err := os.WriteFile(apkBin, []byte("#!/bin/sh\n"), 0o755); err != nil {
			t.Fatal(err)
		}

		var failHealth atomic.Bool
		health := coreFakeHealth{
			fn: func(context.Context, clashapi.Settings) error {
				if failHealth.Load() {
					return errors.New("restored core failed healthcheck")
				}

				return nil
			},
		}

		log := slog.New(slog.NewTextHandler(io.Discard, nil))
		clock := newCoreClock()
		mgr := apply.New(store, &fakeService{rec: &recorder{}, pid: 1}, health, clock, log, apply.Options{
			Window:          time.Minute,
			CycleTimeout:    5 * time.Second,
			ConfigDir:       cfgDir,
			ConfigName:      "config.json",
			ProcessInterval: 5 * time.Millisecond,
		})
		defer mgr.Close()

		coreTx := apply.NewCore(mgr, store, &coreFakeService{pid: 10}, health, clock, log, apply.CoreOptions{
			Window:        time.Minute,
			CycleTimeout:  5 * time.Second,
			APK:           apkBin,
			SingboxBinary: singboxBin,
			Command: func(context.Context, string, ...string) (string, string, int, error) {
				_ = os.WriteFile(singboxBin, []byte("next-singbox-v2"), 0o755)

				return "OK", "", 0, nil
			},
		})
		defer coreTx.Close()

		cand := makeCandidateStage(t, tmpRoot, "next-core-apk")
		if _, err := coreTx.Start(t.Context(), func(context.Context) (apply.CoreCandidate, error) {
			return cand, nil
		}); err != nil {
			t.Fatal(err)
		}

		waitCorePhase(t, coreTx, apply.PhaseAwaitingConfirm)
		failHealth.Store(true)
		clock.expireNext(t)

		failed := waitCorePhase(t, coreTx, apply.PhaseFailed)
		if failed.ReasonCode != apply.ReasonRollbackFailed {
			t.Fatalf("ReasonCode = %q, want rollback_failed", failed.ReasonCode)
		}
	})
}

func TestCoreReplayInManagerSettleRestoresOrResumesAndReportsLostTmpBackupHonestly(t *testing.T) {
	t.Run("interrupted applying restores staged backup in Settle", func(t *testing.T) {
		cfgDir := t.TempDir()
		stateDir := t.TempDir()
		tmpRoot := t.TempDir()
		binDir := t.TempDir()

		store, err := config.NewStore(cfgDir, "config.json", stateDir)
		if err != nil {
			t.Fatal(err)
		}
		if err := store.Write(t.Context(), []byte(`{"experimental":{"clash_api":{"external_controller":"127.0.0.1:9090"}}}`)); err != nil {
			t.Fatal(err)
		}

		singboxBin := filepath.Join(binDir, "sing-box")
		oldBytes := []byte("old-singbox-before-crash")
		oldSum := sha256.Sum256(oldBytes)
		if err := os.WriteFile(singboxBin, []byte("half-applied-singbox"), 0o755); err != nil {
			t.Fatal(err)
		}

		stageDir := filepath.Join(tmpRoot, "metabox-core-update")
		backupBin := filepath.Join(stageDir, "backup", "sing-box")
		if err := os.MkdirAll(filepath.Dir(backupBin), 0o700); err != nil {
			t.Fatal(err)
		}
		if err := os.WriteFile(backupBin, oldBytes, 0o755); err != nil {
			t.Fatal(err)
		}

		rawState := `{"id":"tx-interrupted","phase":"applying","window":60000000000,` +
			`"previous_binary_sha256":"` + hex.EncodeToString(oldSum[:]) + `",` +
			`"stage_dir":` + `"` + stageDir + `",` +
			`"backup_binary_path":` + `"` + backupBin + `"}`
		if err := store.WriteCoreState(t.Context(), []byte(rawState)); err != nil {
			t.Fatal(err)
		}

		log := slog.New(slog.NewTextHandler(io.Discard, nil))
		clock := newCoreClock()
		health := coreFakeHealth{}
		coreSvc := &coreFakeService{pid: 20}
		// Restart increments pid so coreUp sees a new process.
		go func() {
			time.Sleep(10 * time.Millisecond)
			_ = coreSvc.Restart(context.Background())
		}()

		mgr := apply.New(store, &fakeService{rec: &recorder{}, pid: 1}, health, clock, log, apply.Options{
			Window:          time.Minute,
			CycleTimeout:    5 * time.Second,
			ConfigDir:       cfgDir,
			ConfigName:      "config.json",
			ProcessInterval: 5 * time.Millisecond,
		})
		defer mgr.Close()

		coreTx := apply.NewCore(mgr, store, coreSvc, health, clock, log, apply.CoreOptions{
			Window:        time.Minute,
			CycleTimeout:  5 * time.Second,
			SingboxBinary: singboxBin,
		})
		defer coreTx.Close()

		settled := mgr.Settle(t.Context(), nil, coreTx)
		<-settled

		if got := coreTx.Current().Phase; got != apply.PhaseRolledBack {
			t.Fatalf("replayed phase = %q, want rolled_back (reason=%q)", got, coreTx.Current().Reason)
		}
		restored, err := os.ReadFile(singboxBin)
		if err != nil || string(restored) != string(oldBytes) {
			t.Fatalf("restored binary = %q, err=%v; want %q", restored, err, oldBytes)
		}
	})

	t.Run("awaiting_confirm resumes window and wiped /tmp backup reports failed no_backup honestly", func(t *testing.T) {
		cfgDir := t.TempDir()
		stateDir := t.TempDir()
		binDir := t.TempDir()

		store, err := config.NewStore(cfgDir, "config.json", stateDir)
		if err != nil {
			t.Fatal(err)
		}
		if err := store.Write(t.Context(), []byte(`{"experimental":{"clash_api":{"external_controller":"127.0.0.1:9090"}}}`)); err != nil {
			t.Fatal(err)
		}

		singboxBin := filepath.Join(binDir, "sing-box")
		newBytes := []byte("new-singbox-after-reboot")
		newSum := sha256.Sum256(newBytes)
		if err := os.WriteFile(singboxBin, newBytes, 0o755); err != nil {
			t.Fatal(err)
		}

		missingBackup := filepath.Join(t.TempDir(), "wiped-tmp", "backup", "sing-box")
		rawState := `{"id":"tx-window","phase":"awaiting_confirm","window":60000000000,` +
			`"previous_binary_sha256":"0000000000000000000000000000000000000000000000000000000000000001",` +
			`"target_binary_sha256":"` + hex.EncodeToString(newSum[:]) + `",` +
			`"backup_binary_path":` + `"` + missingBackup + `"}`
		if err := store.WriteCoreState(t.Context(), []byte(rawState)); err != nil {
			t.Fatal(err)
		}

		log := slog.New(slog.NewTextHandler(io.Discard, nil))
		clock := newCoreClock()
		health := coreFakeHealth{}
		coreSvc := &coreFakeService{pid: 55}

		mgr := apply.New(store, &fakeService{rec: &recorder{}, pid: 55}, health, clock, log, apply.Options{
			Window:          time.Minute,
			CycleTimeout:    5 * time.Second,
			ConfigDir:       cfgDir,
			ConfigName:      "config.json",
			ProcessInterval: 5 * time.Millisecond,
		})
		defer mgr.Close()

		coreTx := apply.NewCore(mgr, store, coreSvc, health, clock, log, apply.CoreOptions{
			Window:        time.Minute,
			CycleTimeout:  5 * time.Second,
			SingboxBinary: singboxBin,
		})
		defer coreTx.Close()

		settled := mgr.Settle(t.Context(), nil, coreTx)
		<-settled

		if got := coreTx.Current().Phase; got != apply.PhaseAwaitingConfirm {
			t.Fatalf("restored phase = %q, want awaiting_confirm", got)
		}

		clock.expireNext(t)
		failed := waitCorePhase(t, coreTx, apply.PhaseFailed)
		if failed.ReasonCode != apply.ReasonNoBackup {
			t.Fatalf("ReasonCode = %q, want no_backup (reason=%q)", failed.ReasonCode, failed.Reason)
		}
	})
}
