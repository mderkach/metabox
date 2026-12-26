package update_test

import (
	"bytes"
	"context"
	"crypto/sha256"
	"encoding/hex"
	"errors"
	"fmt"
	"net/http"
	"net/http/httptest"
	"os"
	"path/filepath"
	"strconv"
	"strings"
	"sync/atomic"
	"testing"

	"metabox/internal/config"
	"metabox/internal/device"
	"metabox/internal/update"
)

func TestPreflightChecksMemoryTmpAndStorageMarginsAndRejectsOverlay(t *testing.T) {
	procDir := t.TempDir()
	const memAvailKB = 96 * 1024 // 96 MiB
	if err := os.WriteFile(filepath.Join(procDir, "meminfo"),
		[]byte(fmt.Sprintf("MemTotal: 524288 kB\nMemAvailable: %d kB\n", memAvailKB)), 0o600); err != nil {
		t.Fatal(err)
	}

	gotMem, err := device.MemAvailable(procDir)
	if err != nil {
		t.Fatalf("device.MemAvailable: %v", err)
	}
	if want := int64(memAvailKB) * 1024; gotMem != want {
		t.Fatalf("device.MemAvailable = %d, want %d", gotMem, want)
	}

	tmpDir := t.TempDir()
	usrBinDir := t.TempDir()

	for _, forbidden := range []string{"/overlay", "/overlay/upper/tmp"} {
		if _, err := update.ValidateStagingDir(forbidden); !errors.Is(err, update.ErrOverlayStagingForbidden) {
			t.Errorf("ValidateStagingDir(%q): got %v, want ErrOverlayStagingForbidden", forbidden, err)
		}
	}

	const pkgSize int64 = 10 << 20   // 10 MiB
	const extraSize int64 = 25 << 20 // 25 MiB

	t.Run("memory shortage reports needed and available bytes", func(t *testing.T) {
		probe := update.SpaceProbe{
			ProcDir: procDir, // 96 MiB available, needs 10+25+64 = 99 MiB
			StatfsAvailable: func(string) (int64, error) {
				return 512 << 20, nil
			},
		}
		err := update.CheckPreflight(probe, tmpDir, usrBinDir, pkgSize, extraSize)
		shortage, ok := errors.AsType[*update.InsufficientSpaceError](err)
		if !ok {
			t.Fatalf("expected InsufficientSpaceError, got %v", err)
		}
		if shortage.Resource != update.ResourceMemory || shortage.NeededBytes != (99<<20) || shortage.AvailableBytes != (96<<20) {
			t.Errorf("unexpected memory shortage details: %+v", shortage)
		}
	})

	t.Run("tmp shortage reports needed and available bytes", func(t *testing.T) {
		probe := update.SpaceProbe{
			MemAvailable: func() (int64, bool, error) { return 512 << 20, true, nil },
			StatfsAvailable: func(path string) (int64, error) {
				if strings.HasPrefix(path, tmpDir) {
					return 60 << 20, nil // needs 10+25+32 = 67 MiB
				}

				return 512 << 20, nil
			},
		}
		err := update.CheckPreflight(probe, tmpDir, usrBinDir, pkgSize, extraSize)
		shortage, ok := errors.AsType[*update.InsufficientSpaceError](err)
		if !ok {
			t.Fatalf("expected InsufficientSpaceError, got %v", err)
		}
		if shortage.Resource != update.ResourceTmp || shortage.NeededBytes != (67<<20) || shortage.AvailableBytes != (60<<20) {
			t.Errorf("unexpected tmp shortage details: %+v", shortage)
		}
	})

	t.Run("target storage shortage reports needed and available bytes", func(t *testing.T) {
		probe := update.SpaceProbe{
			MemAvailable: func() (int64, bool, error) { return 512 << 20, true, nil },
			StatfsAvailable: func(path string) (int64, error) {
				if strings.HasPrefix(path, usrBinDir) {
					return 30 << 20, nil // needs 2*10 + 16 = 36 MiB
				}

				return 512 << 20, nil
			},
		}
		err := update.CheckPreflight(probe, tmpDir, usrBinDir, pkgSize, extraSize)
		shortage, ok := errors.AsType[*update.InsufficientSpaceError](err)
		if !ok {
			t.Fatalf("expected InsufficientSpaceError, got %v", err)
		}
		if shortage.Resource != update.ResourceStorage || shortage.NeededBytes != (36<<20) || shortage.AvailableBytes != (30<<20) {
			t.Errorf("unexpected storage shortage details: %+v", shortage)
		}
	})

	t.Run("sufficient budgets pass", func(t *testing.T) {
		probe := update.SpaceProbe{
			MemAvailable:    func() (int64, bool, error) { return 256 << 20, true, nil },
			StatfsAvailable: func(string) (int64, error) { return 256 << 20, nil },
		}
		if err := update.CheckPreflight(probe, tmpDir, usrBinDir, pkgSize, extraSize); err != nil {
			t.Fatalf("CheckPreflight: %v", err)
		}
	})
}

func TestStageCoreCandidateRefusesOnShortageBeforeTransferAndVerifiesSHA256(t *testing.T) {
	goodPayload := []byte("verified-core-apk-binary-payload")
	sum := sha256.Sum256(goodPayload)
	goodHex := hex.EncodeToString(sum[:])
	pinManifest := fmt.Sprintf("%s  sing-box-extended_1.14.10-extended-2.7.6_openwrt_aarch64_cortex-a53.apk\n", goodHex)

	var getTransferred atomic.Int32
	var serveTampered atomic.Bool
	const advertisedBytes int64 = 40 << 20

	srv := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		if r.URL.Path != "/v1.14.10-extended-2.7.6/sing-box-extended_1.14.10-extended-2.7.6_openwrt_aarch64_cortex-a53.apk" {
			http.NotFound(w, r)

			return
		}
		if r.Method == http.MethodHead {
			w.Header().Set("Content-Length", strconv.FormatInt(advertisedBytes, 10))
			w.WriteHeader(http.StatusOK)

			return
		}
		getTransferred.Add(1)
		if serveTampered.Load() {
			_, _ = w.Write([]byte("tampered-core-apk-payload"))

			return
		}
		_, _ = w.Write(goodPayload)
	}))
	defer srv.Close()

	dir := t.TempDir()
	apkBin := makeExecutableFile(t, dir, "apk")
	archFile := filepath.Join(dir, "arch")
	if err := os.WriteFile(archFile, []byte("aarch64_cortex-a53\n"), 0o600); err != nil {
		t.Fatal(err)
	}
	singboxBin := makeExecutableFile(t, dir, "sing-box")
	tempRoot := filepath.Join(dir, "tmp")

	var availTmp atomic.Int64
	availTmp.Store(50 << 20) // 40 MiB package + 32 MiB margin = 72 MiB needed -> shortage!

	store, err := config.NewStore(t.TempDir(), "config.json", t.TempDir())
	if err != nil {
		t.Fatal(err)
	}

	var apkInvoked atomic.Int32
	if err := store.WriteUpdates(t.Context(), []byte(fmt.Sprintf(
		`{"enabled":false,"route":{"mode":"direct"},"core":{"latest":"1.14.10-extended-2.7.6","sha256":{"aarch64_cortex-a53":%q}}}`,
		goodHex))); err != nil {
		t.Fatal(err)
	}
	checker, err := update.New(t.Context(), store, discardLogger(), update.Options{
		Version:            "0.2.0",
		InstalledCore:      "1.14.3-extended-2.7.3",
		EmbeddedPin:        pinManifest,
		APK:                apkBin,
		APKArchFile:        archFile,
		CoreReleaseBaseURL: srv.URL,
		SingboxBinary:      singboxBin,
		TempDir:            tempRoot,
		Space: update.SpaceProbe{
			MemAvailable: func() (int64, bool, error) { return 512 << 20, true, nil },
			StatfsAvailable: func(path string) (int64, error) {
				if strings.HasPrefix(path, tempRoot) || path == dir {
					return availTmp.Load(), nil
				}

				return 512 << 20, nil
			},
		},
		Command: func(context.Context, string, ...string) (string, string, int, error) {
			apkInvoked.Add(1)

			return "", "", 0, nil
		},
	})
	if err != nil {
		t.Fatal(err)
	}

	_, err = checker.StageCoreCandidate(t.Context())
	shortage, ok := errors.AsType[*update.InsufficientSpaceError](err)
	if !ok {
		t.Fatalf("expected InsufficientSpaceError before GET transfer, got %v", err)
	}
	if shortage.Resource != update.ResourceTmp || shortage.AvailableBytes != (50<<20) {
		t.Errorf("unexpected shortage details: %+v", shortage)
	}
	if got := getTransferred.Load(); got != 0 {
		t.Fatalf("package GET ran despite preflight shortage: got %d requests, want 0", got)
	}

	availTmp.Store(256 << 20)
	serveTampered.Store(true)

	_, err = checker.StageCoreCandidate(t.Context())
	if !errors.Is(err, update.ErrVerificationFailed) {
		t.Fatalf("expected ErrVerificationFailed on bad SHA-256, got %v", err)
	}
	if apkInvoked.Load() != 0 {
		t.Fatalf("apk ran after SHA-256 mismatch: calls=%d", apkInvoked.Load())
	}
	if _, statErr := os.Stat(filepath.Join(tempRoot, "metabox-core-update", "candidate.apk")); !errors.Is(statErr, os.ErrNotExist) {
		t.Fatalf("tampered candidate.apk was not deleted: %v", statErr)
	}

	serveTampered.Store(false)
	staged, err := checker.StageCoreCandidate(t.Context())
	if err != nil {
		t.Fatalf("StageCoreCandidate valid: %v", err)
	}
	if staged.Version != "1.14.10-extended-2.7.6" || staged.SHA256 != goodHex {
		t.Fatalf("unexpected staged metadata: %+v", staged)
	}
	info, err := os.Stat(staged.CandidatePath)
	if err != nil {
		t.Fatalf("stat candidate.apk: %v", err)
	}
	if info.Mode().Perm() != 0o600 {
		t.Errorf("candidate.apk mode: got %o, want 0600", info.Mode().Perm())
	}

	t.Run("stages backup/previous.apk via CoreReleaseBaseURL and refuses chunked stream before exceeding margin", func(t *testing.T) {
		prevPayload := []byte("verified-prev-core-1.14.3-apk")
		prevSum := sha256.Sum256(prevPayload)
		prevHex := hex.EncodeToString(prevSum[:])
		prevPin := fmt.Sprintf("%s  sing-box-extended_1.14.3-extended-2.7.3_openwrt_aarch64_cortex-a53.apk\n", prevHex)

		chunkedPayload := bytes.Repeat([]byte("c"), 64<<10)
		chunkedSum := sha256.Sum256(chunkedPayload)
		chunkedHex := hex.EncodeToString(chunkedSum[:])

		mirror := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
			if r.Method == http.MethodHead {
				w.WriteHeader(http.StatusMethodNotAllowed)

				return
			}
			switch r.URL.Path {
			case "/v1.14.10-extended-2.7.6/sing-box-extended_1.14.10-extended-2.7.6_openwrt_aarch64_cortex-a53.apk":
				flusher, _ := w.(http.Flusher)
				for off := 0; off < len(chunkedPayload); off += 4 << 10 {
					_, _ = w.Write(chunkedPayload[off : off+(4<<10)])
					if flusher != nil {
						flusher.Flush()
					}
				}
			case "/v1.14.3-extended-2.7.3/sing-box-extended_1.14.3-extended-2.7.3_openwrt_aarch64_cortex-a53.apk":
				_, _ = w.Write(prevPayload)
			default:
				http.NotFound(w, r)
			}
		}))
		defer mirror.Close()

		subStore, err := config.NewStore(t.TempDir(), "config.json", t.TempDir())
		if err != nil {
			t.Fatal(err)
		}
		if err := subStore.WriteUpdates(t.Context(), []byte(fmt.Sprintf(
			`{"enabled":false,"route":{"mode":"direct"},"core":{"latest":"1.14.10-extended-2.7.6","sha256":{"aarch64_cortex-a53":%q}}}`,
			chunkedHex))); err != nil {
			t.Fatal(err)
		}

		subTmp := filepath.Join(t.TempDir(), "tmp")
		var memLimit atomic.Int64
		memLimit.Store(update.MemorySafetyMargin + (8 << 10))

		subChecker, err := update.New(t.Context(), subStore, discardLogger(), update.Options{
			Version:            "0.1.0",
			InstalledCore:      "1.14.3-extended-2.7.3",
			EmbeddedPin:        prevPin,
			APK:                apkBin,
			APKArchFile:        archFile,
			CoreReleaseBaseURL: mirror.URL,
			SingboxBinary:      singboxBin,
			TempDir:            subTmp,
			Space: update.SpaceProbe{
				MemAvailable:    func() (int64, bool, error) { return memLimit.Load(), true, nil },
				StatfsAvailable: func(string) (int64, error) { return 512 << 20, nil },
			},
		})
		if err != nil {
			t.Fatal(err)
		}

		_, err = subChecker.StageCoreCandidate(t.Context())
		shortage, ok := errors.AsType[*update.InsufficientSpaceError](err)
		if !ok || shortage.Resource != update.ResourceMemory {
			t.Fatalf("chunked core shortage: got %v, want memory InsufficientSpaceError", err)
		}

		memLimit.Store(256 << 20)
		withPrev, err := subChecker.StageCoreCandidate(t.Context())
		if err != nil {
			t.Fatalf("StageCoreCandidate with previous.apk: %v", err)
		}
		if withPrev.BackupAPKPath == "" {
			t.Fatal("expected BackupAPKPath to be staged")
		}
		gotPrev, err := os.ReadFile(withPrev.BackupAPKPath)
		if err != nil || !bytes.Equal(gotPrev, prevPayload) {
			t.Fatalf("staged previous.apk = %q, err=%v", gotPrev, err)
		}

		again, err := subChecker.StageCoreCandidate(t.Context())
		if err != nil {
			t.Fatalf("second StageCoreCandidate: %v", err)
		}
		if again.BackupAPKPath != withPrev.BackupAPKPath {
			t.Fatalf("BackupAPKPath changed: %q vs %q", again.BackupAPKPath, withPrev.BackupAPKPath)
		}
	})
}

func TestVerifyAndInspectAPKPackageChecksKeysAndCoreVersionComparison(t *testing.T) {
	dir := t.TempDir()
	apkBin := makeExecutableFile(t, dir, "apk")
	keysDir := filepath.Join(dir, "keys")
	if err := os.MkdirAll(keysDir, 0o700); err != nil {
		t.Fatal(err)
	}
	pkgPath := filepath.Join(dir, "metaboxd.apk")
	if err := os.WriteFile(pkgPath, []byte("signed-pkg"), 0o600); err != nil {
		t.Fatal(err)
	}

	untrustedRunner := func(_ context.Context, _ string, args ...string) (string, string, int, error) {
		for _, a := range args {
			if a == "--allow-untrusted" {
				t.Fatal("VerifyAPKSignature passed --allow-untrusted")
			}
		}

		return "", "UNTRUSTED signature", 1, nil
	}
	if err := update.VerifyAPKSignature(t.Context(), untrustedRunner, apkBin, keysDir, pkgPath); !errors.Is(err, update.ErrVerificationFailed) {
		t.Fatalf("expected ErrVerificationFailed for untrusted signature, got %v", err)
	}

	trustedRunner := func(_ context.Context, _ string, args ...string) (string, string, int, error) {
		switch args[0] {
		case "verify":
			if args[1] != "--keys-dir" || args[2] != keysDir {
				return "", "wrong keys dir", 1, nil
			}

			return "OK", "", 0, nil
		case "adbdump":
			return `{"info":{"name":"metaboxd","version":"0.2.0_rc1-r0","arch":"aarch64_cortex-a53","depends":["libc","sing-box-extended>=1.14.10.2.7.6"]}}`, "", 0, nil
		default:
			return "", "unexpected", 1, nil
		}
	}

	if err := update.VerifyAPKSignature(t.Context(), trustedRunner, apkBin, keysDir, pkgPath); err != nil {
		t.Fatalf("VerifyAPKSignature: %v", err)
	}
	info, err := update.InspectAPKPackage(t.Context(), trustedRunner, apkBin, pkgPath)
	if err != nil {
		t.Fatalf("InspectAPKPackage: %v", err)
	}
	if info.Name != "metaboxd" || info.SemVer != "0.2.0-rc.1" || info.RequiredCore != "1.14.10.2.7.6" {
		t.Fatalf("unexpected inspected package info: %+v", info)
	}

	apkVer, err := update.SemverToAPKVersion("0.2.0-rc.1")
	if err != nil || apkVer != "0.2.0_rc1-r0" {
		t.Fatalf("SemverToAPKVersion(0.2.0-rc.1) = %q, %v", apkVer, err)
	}

	if cmp, err := update.CompareCoreVersion("1.14.3-extended-2.7.3", "1.14.10.2.7.6"); err != nil || cmp >= 0 {
		t.Errorf("CompareCoreVersion(1.14.3, 1.14.10) = %d, %v; want < 0", cmp, err)
	}
	if cmp, err := update.CompareCoreVersion("1.14.10-extended-2.7.6", "1.14.10.2.7.6"); err != nil || cmp != 0 {
		t.Errorf("CompareCoreVersion(equal) = %d, %v; want 0", cmp, err)
	}
	if cmp, err := update.CompareCoreVersion("1.14.11-extended-2.8.0", "1.14.10.2.7.6"); err != nil || cmp <= 0 {
		t.Errorf("CompareCoreVersion(newer) = %d, %v; want > 0", cmp, err)
	}
}
