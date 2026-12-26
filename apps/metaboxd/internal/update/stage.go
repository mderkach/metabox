package update

import (
	"context"
	"crypto/sha256"
	"encoding/hex"
	"errors"
	"fmt"
	"io"
	"io/fs"
	"net/http"
	"os"
	"path/filepath"
	"strings"

	"metabox/internal/egress"
)

const (
	// MaxCoreAPKBytes bounds a sing-box-extended .apk download (~33 MB compressed).
	MaxCoreAPKBytes int64 = 128 << 20
	// MaxPanelAPKBytes bounds a metaboxd .apk download or browser upload (~5.5 MB compressed).
	MaxPanelAPKBytes int64 = 64 << 20

	coreStageSubdir  = "metabox-core-update"
	panelStageSubdir = "metabox-self-update"

	defaultCoreReleaseBaseURL = "https://github.com/shtorm-7/sing-box-extended/releases/download"
	defaultAPKArchFile        = "/etc/apk/arch"
	defaultSingboxBinary      = "/usr/bin/sing-box"
	defaultMetaboxBinary      = "/usr/bin/metaboxd"
)

// StagedCore describes a verified core .apk downloaded to /tmp and ready for Apply.
type StagedCore struct {
	Version       string
	Arch          string
	SHA256        string
	StageDir      string
	CandidatePath string
}

type streamSpec struct {
	probe          SpaceProbe
	stageDir       string
	dstName        string
	targetDir      string
	knownSize      int64
	extraTmpBytes  int64
	maxBytes       int64
	expectedSHA256 string
}

type payloadTooLargeError struct {
	limit int64
}

func (e *payloadTooLargeError) Error() string {
	return fmt.Sprintf("package exceeds %d bytes", e.limit)
}

// IsTooLarge reports whether err rejected an oversized package stream.
func IsTooLarge(err error) bool {
	_, ok := errors.AsType[*payloadTooLargeError](err)

	return ok
}

func streamVerifiedPackage(r io.Reader, spec streamSpec) (written int64, digest string, dstPath string, err error) {
	cleanStage, err := ValidateStagingDir(spec.stageDir)
	if err != nil {
		return 0, "", "", err
	}

	if spec.knownSize > spec.maxBytes {
		return 0, "", "", &payloadTooLargeError{limit: spec.maxBytes}
	}

	preSize := max(0, spec.knownSize)
	if err := CheckPreflight(spec.probe, cleanStage, spec.targetDir, preSize, spec.extraTmpBytes); err != nil {
		return 0, "", "", err
	}

	if err := os.MkdirAll(cleanStage, 0o700); err != nil {
		return 0, "", "", fmt.Errorf("create staging directory: %w", err)
	}
	if err := os.Chmod(cleanStage, 0o700); err != nil { //nolint:gosec // G302: private staging directory requires owner search bit
		return 0, "", "", fmt.Errorf("chmod staging directory: %w", err)
	}

	tmp, err := os.CreateTemp(cleanStage, ".pkg-*")
	if err != nil {
		return 0, "", "", fmt.Errorf("create staged package file: %w", err)
	}
	tmpName := tmp.Name()
	keepTmp := false
	defer func() {
		if !keepTmp {
			_ = os.Remove(tmpName)
		}
	}()

	hasher := sha256.New()
	writer := io.MultiWriter(tmp, hasher)

	n, copyErr := io.Copy(writer, io.LimitReader(r, spec.maxBytes+1))
	if copyErr != nil {
		_ = tmp.Close()

		return 0, "", "", copyErr
	}
	if n == 0 {
		_ = tmp.Close()

		return 0, "", "", fmt.Errorf("%w: package is empty", ErrVerificationFailed)
	}
	if n > spec.maxBytes {
		_ = tmp.Close()

		return 0, "", "", &payloadTooLargeError{limit: spec.maxBytes}
	}

	if spec.knownSize <= 0 {
		if err := CheckPreflight(spec.probe, cleanStage, spec.targetDir, n, spec.extraTmpBytes); err != nil {
			_ = tmp.Close()

			return 0, "", "", err
		}
	}

	gotSum := hex.EncodeToString(hasher.Sum(nil))
	if wantSum := strings.ToLower(strings.TrimSpace(spec.expectedSHA256)); wantSum != "" {
		if !isLowerHex(wantSum, sha256HexLen) {
			_ = tmp.Close()

			return 0, "", "", fmt.Errorf("%w: invalid pinned sha256 %q", ErrVerificationFailed, spec.expectedSHA256)
		}
		if gotSum != wantSum {
			_ = tmp.Close()

			return 0, "", "", fmt.Errorf("%w: sha256 %s does not match pinned %s", ErrVerificationFailed, gotSum, wantSum)
		}
	}

	if err := tmp.Sync(); err != nil {
		_ = tmp.Close()

		return 0, "", "", fmt.Errorf("fsync staged package: %w", err)
	}
	if err := tmp.Close(); err != nil {
		return 0, "", "", fmt.Errorf("close staged package: %w", err)
	}
	if err := os.Chmod(tmpName, 0o600); err != nil {
		return 0, "", "", fmt.Errorf("chmod staged package: %w", err)
	}

	finalPath := filepath.Join(cleanStage, spec.dstName)
	if err := os.Rename(tmpName, finalPath); err != nil {
		return 0, "", "", fmt.Errorf("commit staged package: %w", err)
	}
	keepTmp = true

	return n, gotSum, finalPath, nil
}

func (c *Checker) downloadVerifiedPackage(ctx context.Context, client *http.Client, targetURL string, spec streamSpec) (int64, string, string, error) {
	if _, err := ValidateStagingDir(spec.stageDir); err != nil {
		return 0, "", "", err
	}

	if spec.knownSize > 0 {
		if err := CheckPreflight(spec.probe, spec.stageDir, spec.targetDir, spec.knownSize, spec.extraTmpBytes); err != nil {
			return 0, "", "", err
		}
	} else {
		if err := CheckPreflight(spec.probe, spec.stageDir, spec.targetDir, 0, spec.extraTmpBytes); err != nil {
			return 0, "", "", err
		}
		if headSize, ok, headErr := c.probeContentLength(ctx, client, targetURL); headErr != nil {
			return 0, "", "", headErr
		} else if ok {
			spec.knownSize = headSize
			if err := CheckPreflight(spec.probe, spec.stageDir, spec.targetDir, spec.knownSize, spec.extraTmpBytes); err != nil {
				return 0, "", "", err
			}
		}
	}

	req, err := c.newRequest(ctx, targetURL, "application/octet-stream")
	if err != nil {
		return 0, "", "", err
	}

	resp, err := client.Do(req)
	if err != nil {
		return 0, "", "", err
	}
	defer func() { _ = resp.Body.Close() }()

	if resp.StatusCode != http.StatusOK {
		return 0, "", "", fmt.Errorf("HTTP %d", resp.StatusCode)
	}

	if resp.ContentLength > 0 {
		spec.knownSize = resp.ContentLength
	}

	return streamVerifiedPackage(resp.Body, spec)
}

func (c *Checker) probeContentLength(ctx context.Context, client *http.Client, targetURL string) (int64, bool, error) {
	req, err := http.NewRequestWithContext(ctx, http.MethodHead, targetURL, nil)
	if err != nil {
		return 0, false, nil
	}
	ua := c.opts.UserAgent
	if ua == "" {
		ua = "metaboxd/" + c.opts.Version
	}
	req.Header.Set("User-Agent", ua)

	resp, err := client.Do(req)
	if err != nil {
		if ctx.Err() != nil {
			return 0, false, ctx.Err()
		}

		return 0, false, nil
	}
	_ = resp.Body.Close()

	if resp.StatusCode == http.StatusOK && resp.ContentLength > 0 {
		return resp.ContentLength, true, nil
	}

	return 0, false, nil
}

func (c *Checker) tempRoot() string {
	if strings.TrimSpace(c.opts.TempDir) != "" {
		return c.opts.TempDir
	}

	return defaultTempRoot
}

func (c *Checker) singboxBinaryPath() string {
	if strings.TrimSpace(c.opts.SingboxBinary) != "" {
		return c.opts.SingboxBinary
	}

	return defaultSingboxBinary
}

func (c *Checker) metaboxBinaryPath() string {
	if strings.TrimSpace(c.opts.MetaboxBinary) != "" {
		return c.opts.MetaboxBinary
	}

	return defaultMetaboxBinary
}

func (c *Checker) resolveCoreArch(hashes map[string]string) (arch, sum string, err error) {
	archFile := c.opts.APKArchFile
	if strings.TrimSpace(archFile) == "" {
		archFile = defaultAPKArchFile
	}

	raw, err := os.ReadFile(archFile) //nolint:gosec // G304: path comes from daemon configuration or test option
	if errors.Is(err, fs.ErrNotExist) {
		return "", "", fmt.Errorf("%w: %s is absent", ErrUnsupported, archFile)
	}
	if err != nil {
		return "", "", fmt.Errorf("read %s: %w", archFile, err)
	}

	var seen []string
	for line := range strings.SplitSeq(string(raw), "\n") {
		candidate := strings.TrimSpace(line)
		if candidate == "" {
			continue
		}
		seen = append(seen, candidate)
		if digest, ok := hashes[candidate]; ok && isLowerHex(strings.ToLower(digest), sha256HexLen) {
			return candidate, strings.ToLower(digest), nil
		}
	}

	if len(seen) == 0 {
		return "", "", fmt.Errorf("%w: %s is empty", ErrUnsupported, archFile)
	}

	return "", "", fmt.Errorf("%w: no pinned core package for arch %s", ErrUnsupported, strings.Join(seen, ","))
}

// StageCoreCandidate checks space and memory, downloads the pinned sing-box-extended .apk
// into /tmp/metabox-core-update/candidate.apk over the shared request-route transport,
// and verifies its SHA-256 against sing-box-extended.sha256 before apk runs.
func (c *Checker) StageCoreCandidate(ctx context.Context) (StagedCore, error) {
	if !fileExecutable(c.opts.APK) {
		return StagedCore{}, ErrUnsupported
	}

	coreRel, err := c.resolveTargetCore(ctx)
	if err != nil {
		return StagedCore{}, err
	}

	arch, expectedSum, err := c.resolveCoreArch(coreRel.SHA256)
	if err != nil {
		return StagedCore{}, err
	}

	stageDir, err := ValidateStagingDir(filepath.Join(c.tempRoot(), coreStageSubdir))
	if err != nil {
		return StagedCore{}, err
	}

	var backupBytes int64
	if info, statErr := os.Stat(c.singboxBinaryPath()); statErr == nil && info.Mode().IsRegular() {
		backupBytes = info.Size()
	}

	targetDir := filepath.Dir(c.singboxBinaryPath())
	if err := CheckPreflight(c.opts.Space, stageDir, targetDir, 0, backupBytes); err != nil {
		return StagedCore{}, err
	}

	client, closeBatch, err := c.openInstallClient(ctx)
	if err != nil {
		return StagedCore{}, wrapTransferError(err)
	}
	defer func() {
		if closeBatch != nil {
			_ = closeBatch()
		}
	}()

	baseURL := strings.TrimRight(c.opts.CoreReleaseBaseURL, "/")
	if baseURL == "" {
		baseURL = defaultCoreReleaseBaseURL
	}
	pkgName := fmt.Sprintf("sing-box-extended_%s_openwrt_%s.apk", coreRel.Latest, arch)
	pkgURL := fmt.Sprintf("%s/v%s/%s", baseURL, coreRel.Latest, pkgName)

	if err := os.RemoveAll(stageDir); err != nil {
		return StagedCore{}, fmt.Errorf("reset core staging directory: %w", err)
	}

	_, gotSum, candidatePath, err := c.downloadVerifiedPackage(ctx, client, pkgURL, streamSpec{
		probe:          c.opts.Space,
		stageDir:       stageDir,
		dstName:        "candidate.apk",
		targetDir:      targetDir,
		extraTmpBytes:  backupBytes,
		maxBytes:       MaxCoreAPKBytes,
		expectedSHA256: expectedSum,
	})
	if err != nil {
		_ = os.RemoveAll(stageDir)

		return StagedCore{}, wrapTransferError(err)
	}

	return StagedCore{
		Version:       coreRel.Latest,
		Arch:          arch,
		SHA256:        gotSum,
		StageDir:      stageDir,
		CandidatePath: candidatePath,
	}, nil
}

func (c *Checker) resolveTargetCore(ctx context.Context) (*CoreRelease, error) {
	c.mu.Lock()
	cached := cloneCore(c.state.Core)
	c.mu.Unlock()

	if cached == nil {
		snap, err := c.Check(ctx)
		if err != nil {
			return nil, wrapTransferError(err)
		}
		if snap.Core != nil {
			cached = cloneCore(snap.Core)
		}
	}

	if cached != nil && len(cached.SHA256) == 0 && c.embeddedPin != nil && cached.Latest == c.embeddedPin.Version {
		cached = c.embeddedCoreRelease()
	}
	if cached == nil {
		cached = c.embeddedCoreRelease()
	}
	if cached == nil || cached.Latest == "" || len(cached.SHA256) == 0 {
		return nil, fmt.Errorf("%w: no pinned core checksum manifest available", ErrSourceUnavailable)
	}

	return cached, nil
}

func wrapTransferError(err error) error {
	if err == nil {
		return nil
	}
	if errors.Is(err, context.Canceled) || errors.Is(err, context.DeadlineExceeded) {
		return err
	}
	if _, ok := errors.AsType[*InsufficientSpaceError](err); ok {
		return err
	}
	if IsTooLarge(err) || errors.Is(err, ErrVerificationFailed) || errors.Is(err, ErrUnsupported) ||
		errors.Is(err, ErrOverlayStagingForbidden) || errors.Is(err, ErrRollbackUnavailable) {
		return err
	}
	if _, ok := errors.AsType[*CoreDependencyError](err); ok {
		return err
	}
	if routeErr, ok := errors.AsType[*egress.RouteError](err); ok {
		return routeErr
	}

	return fmt.Errorf("%w: %w", ErrSourceUnavailable, err)
}
