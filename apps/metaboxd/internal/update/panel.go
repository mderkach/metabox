package update

import (
	"context"
	"crypto/rand"
	"encoding/json"
	"errors"
	"fmt"
	"io"
	"io/fs"
	"net/http"
	"os"
	"path/filepath"
	"strconv"
	"strings"

	"metabox/internal/locale"
)

const (
	defaultSelfUpdateScript = "/lib/metabox/self-update"
	defaultDaemonInitScript = "/etc/init.d/metaboxd"
	defaultHealthURL        = "http://127.0.0.1:8080/healthz"
	defaultHelperTimeoutSec = 30
	defaultPanelPkgEstimate = 6 << 20
	procdUpdateServiceName  = "metabox-update"
)

// ErrPanelUpdateBusy means a metaboxd self-update is already being staged or executed.
var ErrPanelUpdateBusy = locale.New("panel update already in progress")

// PanelUpdatePhase is the lifecycle state of a metaboxd self-update stored in update.json.
type PanelUpdatePhase string

const (
	// PanelApplying means the detached procd helper was launched and is running.
	PanelApplying PanelUpdatePhase = "applying"
	// PanelConfirmed means the new metaboxd answered /healthz with the target version.
	PanelConfirmed PanelUpdatePhase = "confirmed"
	// PanelRolledBack means the target package failed and previous.apk was restored.
	PanelRolledBack PanelUpdatePhase = "rolled_back"
	// PanelRollbackFailed means both the target package and restoring previous.apk failed.
	PanelRollbackFailed PanelUpdatePhase = "rollback_failed"
)

// PanelUpdate records the active or last metaboxd self-update outcome in <state-dir>/update.json.
type PanelUpdate struct {
	Phase           PanelUpdatePhase `json:"phase"`
	TargetVersion   string           `json:"target_version"`
	PreviousVersion string           `json:"previous_version,omitempty"`
	StartedAt       int64            `json:"started_at"`
	FinishedAt      *int64           `json:"finished_at,omitempty"`
	Reason          string           `json:"reason,omitempty"`
}

// PanelInstallRequest describes a panel self-update request from feed/GitHub or browser upload.
type PanelInstallRequest struct {
	TargetVersion        string
	Upload               io.Reader
	UploadSize           int64
	StagedUploadPath     string
	PreviousUpload       io.Reader
	PreviousUploadSize   int64
	StagedPreviousPath   string
	AllowWithoutRollback bool
}

// PanelUpload stages multipart upload parts directly into /tmp/metabox-self-update
// under a shared preflight budget so InstallPanel adopts them via os.Rename without copying.
type PanelUpload struct {
	probe       SpaceProbe
	baseline    spaceBaseline
	stageDir    string
	targetDir   string
	stagedPaths []string
	stagedBytes int64
}

// StagePart streams one multipart file part into /tmp/metabox-self-update with incremental
// preflight checks against the shared upload budget.
func (u *PanelUpload) StagePart(r io.Reader, prefix string) (string, int64, error) {
	dstName := prefix + "-" + rand.Text() + ".apk"
	written, _, dstPath, err := streamVerifiedPackageWithBaseline(r, streamSpec{
		probe:                 u.probe,
		stageDir:              u.stageDir,
		dstName:               dstName,
		targetDir:             u.targetDir,
		alreadyStagedSiblings: u.stagedBytes,
		maxBytes:              MaxPanelAPKBytes,
	}, &u.baseline)
	if err != nil {
		return "", 0, wrapTransferError(err)
	}

	u.stagedPaths = append(u.stagedPaths, dstPath)
	u.stagedBytes = saturatingAdd(u.stagedBytes, written)

	return dstPath, written, nil
}

// Cleanup removes any staged multipart part that was not promoted to candidate.apk or previous.apk.
func (u *PanelUpload) Cleanup() {
	if u == nil {
		return
	}
	for _, p := range u.stagedPaths {
		_ = os.Remove(p)
	}
}

type procdServiceSet struct {
	Name      string                      `json:"name"`
	Instances map[string]procdInstanceSet `json:"instances"`
}

type procdInstanceSet struct {
	Command []string `json:"command"`
	Stdout  bool     `json:"stdout"`
	Stderr  bool     `json:"stderr"`
}

func (c *Checker) selfUpdateScriptPath() string {
	if strings.TrimSpace(c.opts.SelfUpdateScript) != "" {
		return c.opts.SelfUpdateScript
	}

	return defaultSelfUpdateScript
}

func (c *Checker) daemonInitScriptPath() string {
	if strings.TrimSpace(c.opts.DaemonInitScript) != "" {
		return c.opts.DaemonInitScript
	}

	return defaultDaemonInitScript
}

func (c *Checker) healthURL() string {
	if strings.TrimSpace(c.opts.HealthURL) != "" {
		return c.opts.HealthURL
	}

	return defaultHealthURL
}

func (c *Checker) helperTimeoutSeconds() int {
	if c.opts.HelperTimeoutSec > 0 {
		return c.opts.HelperTimeoutSec
	}

	return defaultHelperTimeoutSec
}

func (c *Checker) readSelfUpdate(ctx context.Context) *PanelUpdate {
	if c.panelStore == nil {
		return nil
	}

	raw, err := c.panelStore.ReadPanelUpdate(ctx)
	if err != nil {
		if !errors.Is(err, fs.ErrNotExist) {
			c.log.Warn("panel self-update outcome not read", "err", err)
		}

		return nil
	}

	var out PanelUpdate
	if err := json.Unmarshal(raw, &out); err != nil {
		c.log.Warn("panel self-update outcome corrupt", "err", err)

		return nil
	}
	if out.Phase == "" {
		return nil
	}

	return &out
}

// BeginPanelUpload checks initial RAM, /tmp and target storage headroom and prepares
// a single-copy /tmp staging session for multipart browser uploads.
func (c *Checker) BeginPanelUpload(totalBytes int64) (*PanelUpload, error) {
	stageDir, err := ValidateStagingDir(filepath.Join(c.tempRoot(), panelStageSubdir))
	if err != nil {
		return nil, err
	}
	targetDir := filepath.Dir(c.metaboxBinaryPath())
	baseline, err := captureSpaceBaseline(c.opts.Space, stageDir, targetDir)
	if err != nil {
		return nil, err
	}
	// When Content-Length is known, check the combined /tmp and RAM budget upfront while
	// sizing target storage against a single unpacked package ceiling.
	knownTmp := max(0, totalBytes)
	knownPkg := min(knownTmp, MaxPanelAPKBytes)
	extraTmp := max(0, knownTmp-knownPkg)
	if err := baseline.check(knownPkg, extraTmp, 0, 0, false); err != nil {
		return nil, err
	}
	if err := os.MkdirAll(stageDir, 0o700); err != nil {
		return nil, fmt.Errorf("create staging directory: %w", err)
	}

	return &PanelUpload{
		probe:     c.opts.Space,
		baseline:  baseline,
		stageDir:  stageDir,
		targetDir: targetDir,
	}, nil
}

// DismissSelfUpdate clears a finished self-update outcome from <state-dir>/update.json.
func (c *Checker) DismissSelfUpdate(ctx context.Context) error {
	if c.panelStore == nil {
		return nil
	}

	if current := c.readSelfUpdate(ctx); current != nil && current.Phase == PanelApplying {
		if c.procdUpdateRunning(ctx) {
			return ErrPanelUpdateBusy
		}
	}

	return c.panelStore.ClearPanelUpdate(ctx)
}

func (c *Checker) procdUpdateRunning(ctx context.Context) bool {
	if !fileExecutable(c.opts.UBus) {
		return false
	}

	stdout, _, code, err := c.run(ctx, c.opts.UBus, "call", "service", "list", `{"name":"`+procdUpdateServiceName+`"}`)
	if err != nil || code != 0 || strings.TrimSpace(stdout) == "" {
		return false
	}

	var services map[string]struct {
		Instances map[string]struct {
			Running bool `json:"running"`
		} `json:"instances"`
	}
	if err := json.Unmarshal([]byte(stdout), &services); err != nil {
		return false
	}

	svc, ok := services[procdUpdateServiceName]
	if !ok {
		return false
	}
	for _, inst := range svc.Instances {
		if inst.Running {
			return true
		}
	}

	return false
}

// InstallPanel verifies preflight budgets, package signatures, core dependency ordering,
// and rollback staging in /tmp before registering the detached one-shot procd service
// metabox-update running /lib/metabox/self-update.
func (c *Checker) InstallPanel(ctx context.Context, req PanelInstallRequest) (PanelUpdate, error) {
	cleanupStagedInputs := func() {
		if req.StagedUploadPath != "" {
			_ = os.Remove(req.StagedUploadPath)
		}
		if req.StagedPreviousPath != "" {
			_ = os.Remove(req.StagedPreviousPath)
		}
	}

	select {
	case c.panelSlot <- struct{}{}:
		defer func() { <-c.panelSlot }()
	default:
		cleanupStagedInputs()

		return PanelUpdate{}, ErrPanelUpdateBusy
	}

	defer cleanupStagedInputs()

	if !fileExecutable(c.opts.APK) || !fileExecutable(c.opts.UBus) || !fileExecutable(c.selfUpdateScriptPath()) || c.panelStore == nil {
		return PanelUpdate{}, ErrUnsupported
	}
	if strings.TrimSpace(c.opts.APKKeysDir) == "" {
		return PanelUpdate{}, fmt.Errorf("%w: apk keys directory is unset", ErrVerificationFailed)
	}
	if c.procdUpdateRunning(ctx) {
		return PanelUpdate{}, ErrPanelUpdateBusy
	}

	wantVersion, err := c.resolveTargetPanelVersion(req)
	if err != nil {
		return PanelUpdate{}, err
	}

	stageDir, err := ValidateStagingDir(filepath.Join(c.tempRoot(), panelStageSubdir))
	if err != nil {
		return PanelUpdate{}, err
	}
	targetDir := filepath.Dir(c.metaboxBinaryPath())

	hasExplicitPrev := req.PreviousUpload != nil || req.StagedPreviousPath != ""
	prevPath := filepath.Join(stageDir, "previous.apk")
	hasCachedPrev := !hasExplicitPrev && c.verifyMatchingMetaboxAPK(ctx, prevPath, c.opts.Version) == nil
	if !hasCachedPrev && !hasExplicitPrev {
		_ = os.Remove(prevPath)
	}

	extraTmpBytes := c.estimatePreviousTmpBytes(req, hasCachedPrev)

	var batchClient *http.Client
	var closeBatch func() error
	ensureClient := func() (*http.Client, error) {
		if batchClient != nil {
			return batchClient, nil
		}
		cl, clClose, openErr := c.openInstallClient(ctx)
		if openErr != nil {
			return nil, wrapTransferError(openErr)
		}
		batchClient = cl
		closeBatch = clClose

		return batchClient, nil
	}
	defer func() {
		if closeBatch != nil {
			_ = closeBatch()
		}
	}()

	candidatePath := filepath.Join(stageDir, "candidate.apk")
	_ = os.Remove(candidatePath)

	sub, feedFileErr := discoverFeed(c.opts.FeedFile, c.opts.Version)
	if feedFileErr != nil {
		c.log.Warn("apk feed list not read during panel install, using GitHub Releases", "err", feedFileErr)
	}

	var cachedFeedPkgs []adbMetaboxPackage

	switch {
	case req.StagedUploadPath != "":
		if err := adoptStagedPanelFile(req.StagedUploadPath, stageDir, candidatePath); err != nil {
			return PanelUpdate{}, err
		}
		req.StagedUploadPath = ""
	case req.Upload != nil:
		_, _, candidatePath, err = streamVerifiedPackage(req.Upload, streamSpec{
			probe:         c.opts.Space,
			stageDir:      stageDir,
			dstName:       "candidate.apk",
			targetDir:     targetDir,
			knownSize:     req.UploadSize,
			extraTmpBytes: extraTmpBytes,
			maxBytes:      MaxPanelAPKBytes,
		})
		if err != nil {
			return PanelUpdate{}, wrapTransferError(err)
		}
	default:
		if err := CheckPreflight(c.opts.Space, stageDir, targetDir, 0, extraTmpBytes); err != nil {
			return PanelUpdate{}, err
		}
		client, clientErr := ensureClient()
		if clientErr != nil {
			return PanelUpdate{}, clientErr
		}
		candidatePath, cachedFeedPkgs, err = c.downloadPanelAPK(ctx, client, sub, wantVersion, stageDir, targetDir, extraTmpBytes)
		if err != nil {
			return PanelUpdate{}, wrapTransferError(err)
		}
	}

	keepCandidate := false
	defer func() {
		if !keepCandidate {
			_ = os.Remove(candidatePath)
		}
	}()

	candInfo, err := c.verifyAndInspectMetaboxAPK(ctx, candidatePath)
	if err != nil {
		return PanelUpdate{}, err
	}
	if wantVersion != "" && candInfo.SemVer != wantVersion {
		return PanelUpdate{}, fmt.Errorf("%w: package version %s does not match target %s", ErrVerificationFailed, candInfo.SemVer, wantVersion)
	}

	if candInfo.RequiredCore != "" {
		installedCore := c.installedCoreVersion()
		if installedCore == "" {
			return PanelUpdate{}, &CoreDependencyError{
				Required:  candInfo.RequiredCore,
				Installed: "",
			}
		}
		cmpRes, cmpErr := CompareCoreVersion(installedCore, candInfo.RequiredCore)
		if cmpErr != nil || cmpRes < 0 {
			return PanelUpdate{}, &CoreDependencyError{
				Required:  candInfo.RequiredCore,
				Installed: installedCore,
			}
		}
	}

	stagedPrevPath, err := c.ensurePreviousPanelAPK(ctx, req, hasCachedPrev, prevPath, stageDir, targetDir, sub, cachedFeedPkgs, ensureClient)
	if err != nil {
		return PanelUpdate{}, err
	}

	startedAt := c.now().Unix()
	outcome := PanelUpdate{
		Phase:           PanelApplying,
		TargetVersion:   candInfo.SemVer,
		PreviousVersion: c.opts.Version,
		StartedAt:       startedAt,
	}
	outcomeJSON, err := json.Marshal(outcome)
	if err != nil {
		return PanelUpdate{}, fmt.Errorf("encode panel update state: %w", err)
	}
	if err := c.panelStore.WritePanelUpdate(ctx, outcomeJSON); err != nil {
		return PanelUpdate{}, fmt.Errorf("write panel update state: %w", err)
	}

	cmdArgs := []string{
		c.selfUpdateScriptPath(),
		"--state-file", c.panelStore.PanelUpdatePath(),
		"--candidate", candidatePath,
		"--previous", stagedPrevPath,
		"--target-version", candInfo.SemVer,
		"--previous-version", c.opts.Version,
		"--health-url", c.healthURL(),
		"--apk", c.opts.APK,
		"--init-script", c.daemonInitScriptPath(),
		"--ubus", c.opts.UBus,
		"--started-at", strconv.FormatInt(startedAt, 10),
		"--timeout", strconv.Itoa(c.helperTimeoutSeconds()),
	}

	payloadBytes, err := json.Marshal(procdServiceSet{
		Name: procdUpdateServiceName,
		Instances: map[string]procdInstanceSet{
			"update": {
				Command: cmdArgs,
				Stdout:  true,
				Stderr:  true,
			},
		},
	})
	if err != nil {
		_ = c.panelStore.ClearPanelUpdate(context.WithoutCancel(ctx))

		return PanelUpdate{}, fmt.Errorf("encode procd service payload: %w", err)
	}

	_, stderr, code, runErr := c.run(ctx, c.opts.UBus, "call", "service", "set", string(payloadBytes))
	if runErr != nil || code != 0 {
		_ = c.panelStore.ClearPanelUpdate(context.WithoutCancel(ctx))
		if runErr != nil {
			return PanelUpdate{}, fmt.Errorf("register %s in procd: %w", procdUpdateServiceName, runErr)
		}

		return PanelUpdate{}, fmt.Errorf("register %s in procd exited with %d: %s", procdUpdateServiceName, code, firstLine(stderr))
	}

	keepCandidate = true
	c.mu.Lock()
	c.pinnedPanelTarget = ""
	c.mu.Unlock()
	c.log.Info("panel self-update launched under procd",
		"service", procdUpdateServiceName,
		"target_version", candInfo.SemVer,
		"previous_version", c.opts.Version,
		"rollback_staged", stagedPrevPath != "")

	return outcome, nil
}

func (c *Checker) resolveTargetPanelVersion(req PanelInstallRequest) (string, error) {
	isUpload := req.Upload != nil || strings.TrimSpace(req.StagedUploadPath) != ""
	rawTarget := strings.TrimSpace(req.TargetVersion)
	var explicitTarget string
	if rawTarget != "" {
		sem, err := normalizeSemver(rawTarget)
		if err != nil {
			return "", fmt.Errorf("%w: invalid target version %q", ErrSettingsInvalid, req.TargetVersion)
		}
		explicitTarget = sem
	}

	if isUpload {
		return explicitTarget, nil
	}

	c.mu.Lock()
	pinned := c.pinnedPanelTarget
	var cached string
	if c.state.Metabox != nil {
		cached = c.state.Metabox.Latest
	}
	c.mu.Unlock()

	expected := pinned
	if expected == "" {
		expected = cached
	}

	if explicitTarget != "" {
		if expected != "" && explicitTarget != expected {
			return "", fmt.Errorf("%w: target version %s does not match expected %s", ErrVerificationFailed, explicitTarget, expected)
		}

		return explicitTarget, nil
	}

	if pinned != "" && cached != "" && cached != pinned {
		return "", fmt.Errorf("%w: cached panel release changed from %s to %s after core update", ErrVerificationFailed, pinned, cached)
	}

	return expected, nil
}

func adoptStagedPanelFile(stagedPath, stageDir, dstPath string) error {
	cleanSrc := filepath.Clean(stagedPath)
	cleanDir := filepath.Clean(stageDir)
	if filepath.Dir(cleanSrc) != cleanDir {
		return fmt.Errorf("%w: staged upload lies outside staging directory", ErrVerificationFailed)
	}
	info, err := os.Stat(cleanSrc)
	if err != nil {
		return fmt.Errorf("stat staged upload: %w", err)
	}
	if !info.Mode().IsRegular() || info.Size() == 0 {
		return fmt.Errorf("%w: package is empty", ErrVerificationFailed)
	}
	if info.Size() > MaxPanelAPKBytes {
		return &payloadTooLargeError{limit: MaxPanelAPKBytes}
	}
	if err := os.Chmod(cleanSrc, 0o600); err != nil {
		return fmt.Errorf("chmod staged upload: %w", err)
	}
	if err := os.Rename(cleanSrc, dstPath); err != nil {
		return fmt.Errorf("promote staged upload: %w", err)
	}

	return nil
}

func (c *Checker) estimatePreviousTmpBytes(req PanelInstallRequest, hasCachedPrev bool) int64 {
	if hasCachedPrev || req.StagedPreviousPath != "" {
		return 0
	}
	if req.PreviousUpload != nil {
		if req.PreviousUploadSize > 0 {
			return req.PreviousUploadSize
		}

		return defaultPanelPkgEstimate
	}
	if req.AllowWithoutRollback {
		return 0
	}
	if _, err := normalizeSemver(c.opts.Version); err != nil {
		return 0
	}
	if req.Upload != nil && req.UploadSize > 0 {
		return req.UploadSize
	}

	return 0
}

func (c *Checker) verifyAndInspectMetaboxAPK(ctx context.Context, pkgPath string) (APKPackageInfo, error) {
	if err := VerifyAPKSignature(ctx, c.run, c.opts.APK, c.opts.APKKeysDir, pkgPath); err != nil {
		return APKPackageInfo{}, err
	}

	return InspectAPKPackage(ctx, c.run, c.opts.APK, pkgPath)
}

func (c *Checker) verifyMatchingMetaboxAPK(ctx context.Context, pkgPath, wantVersion string) error {
	wantSem, err := normalizeSemver(wantVersion)
	if err != nil {
		return err
	}
	info, err := os.Stat(pkgPath)
	if err != nil || !info.Mode().IsRegular() || info.Size() == 0 {
		return errors.New("package file absent")
	}
	pkgInfo, err := c.verifyAndInspectMetaboxAPK(ctx, pkgPath)
	if err != nil {
		return err
	}
	if pkgInfo.SemVer != wantSem {
		return fmt.Errorf("%w: rollback package version %s does not match running %s", ErrVerificationFailed, pkgInfo.SemVer, wantSem)
	}

	return nil
}

func (c *Checker) ensurePreviousPanelAPK(
	ctx context.Context,
	req PanelInstallRequest,
	hasCachedPrev bool,
	prevPath, stageDir, targetDir string,
	sub feedSubscription,
	cachedFeedPkgs []adbMetaboxPackage,
	ensureClient func() (*http.Client, error),
) (string, error) {
	if req.StagedPreviousPath != "" {
		if err := c.verifyMatchingMetaboxAPK(ctx, req.StagedPreviousPath, c.opts.Version); err != nil {
			_ = os.Remove(req.StagedPreviousPath)

			return "", err
		}
		if err := adoptStagedPanelFile(req.StagedPreviousPath, stageDir, prevPath); err != nil {
			_ = os.Remove(req.StagedPreviousPath)

			return "", err
		}

		return prevPath, nil
	}

	if req.PreviousUpload != nil {
		_, _, uploadedPath, err := streamVerifiedPackage(req.PreviousUpload, streamSpec{
			probe:     c.opts.Space,
			stageDir:  stageDir,
			dstName:   "previous.upload.apk",
			targetDir: targetDir,
			knownSize: req.PreviousUploadSize,
			maxBytes:  MaxPanelAPKBytes,
		})
		if err != nil {
			return "", wrapTransferError(err)
		}
		if err := c.verifyMatchingMetaboxAPK(ctx, uploadedPath, c.opts.Version); err != nil {
			_ = os.Remove(uploadedPath)

			return "", err
		}
		if err := os.Rename(uploadedPath, prevPath); err != nil {
			_ = os.Remove(uploadedPath)

			return "", fmt.Errorf("stage uploaded rollback package: %w", err)
		}

		return prevPath, nil
	}

	if hasCachedPrev {
		return prevPath, nil
	}

	runningSem, semErr := normalizeSemver(c.opts.Version)
	if semErr == nil {
		client, err := ensureClient()
		switch {
		case err != nil && isFatalPreflightError(err):
			return "", err
		case err == nil:
			staged, dlErr := c.downloadSpecificPanelAPK(ctx, client, sub, cachedFeedPkgs, runningSem, stageDir, targetDir)
			switch {
			case dlErr == nil:
				return staged, nil
			case isFatalPreflightError(dlErr):
				return "", dlErr
			default:
				c.log.Warn("online staging of previous.apk did not succeed", "version", runningSem, "err", dlErr)
			}
		}
	}

	if req.AllowWithoutRollback {
		c.log.Warn("proceeding with panel self-update without staged rollback package", "running_version", c.opts.Version)

		return "", nil
	}

	return "", ErrRollbackUnavailable
}

func isFatalPreflightError(err error) bool {
	if errors.Is(err, context.Canceled) || errors.Is(err, context.DeadlineExceeded) {
		return true
	}
	_, shortage := errors.AsType[*InsufficientSpaceError](err)

	return shortage || errors.Is(err, ErrOverlayStagingForbidden)
}

func (c *Checker) loadFeedMetaboxIndex(ctx context.Context, client *http.Client, sub feedSubscription) ([]adbMetaboxPackage, error) {
	if !sub.configured {
		return nil, errors.New("feed is not configured")
	}

	dir, err := os.MkdirTemp(c.tempRoot(), "metabox-feed-idx-*")
	if err != nil {
		return nil, fmt.Errorf("create feed index directory: %w", err)
	}
	defer func() { _ = os.RemoveAll(dir) }()

	indexPath := filepath.Join(dir, "packages.adb")
	if err := c.downloadToFile(ctx, client, sub.indexURL, indexPath, maxIndexBytes); err != nil {
		return nil, fmt.Errorf("fetch packages.adb: %w", err)
	}

	if err := VerifyAPKSignature(ctx, c.run, c.opts.APK, c.opts.APKKeysDir, indexPath); err != nil {
		return nil, fmt.Errorf("verify packages.adb: %w", err)
	}

	dumpOut, dumpStderr, dumpCode, err := c.run(ctx, c.opts.APK, "adbdump", "--format", "json", indexPath)
	if err != nil {
		return nil, fmt.Errorf("adbdump packages.adb: %w", err)
	}
	if dumpCode != 0 {
		return nil, fmt.Errorf("adbdump packages.adb exited with %d: %s", dumpCode, firstLine(dumpStderr))
	}

	pkgs, err := parseADBIndexMetaboxPackages(dumpOut)
	if err != nil {
		return nil, err
	}
	if len(pkgs) == 0 {
		return nil, errNoChannelRelease
	}

	return pkgs, nil
}

func (c *Checker) downloadPanelAPK(
	ctx context.Context,
	client *http.Client,
	sub feedSubscription,
	wantSemVer, stageDir, targetDir string,
	extraTmpBytes int64,
) (string, []adbMetaboxPackage, error) {
	var feedErr error
	var feedPkgs []adbMetaboxPackage
	var feedHadOtherRelease bool

	if sub.configured {
		pkgs, idxErr := c.loadFeedMetaboxIndex(ctx, client, sub)
		if idxErr == nil {
			feedPkgs = pkgs
			chosen, ok := pickFeedMetaboxPackage(pkgs, wantSemVer)
			if ok {
				pkgURL := sub.baseURL + "/metaboxd-" + chosen.APKVersion + ".apk"
				prevNeed := extraTmpBytes
				if prevNeed == 0 && chosen.Size > 0 {
					if _, err := normalizeSemver(c.opts.Version); err == nil {
						if _, statErr := os.Stat(filepath.Join(stageDir, "previous.apk")); statErr != nil {
							prevNeed = chosen.Size
						}
					}
				}
				_, _, path, dlErr := c.downloadVerifiedPackage(ctx, client, pkgURL, streamSpec{
					probe:         c.opts.Space,
					stageDir:      stageDir,
					dstName:       "candidate.apk",
					targetDir:     targetDir,
					knownSize:     chosen.Size,
					extraTmpBytes: prevNeed,
					maxBytes:      MaxPanelAPKBytes,
				})
				if dlErr == nil {
					return path, feedPkgs, nil
				}
				if isFatalPreflightError(dlErr) || IsTooLarge(dlErr) {
					return "", nil, dlErr
				}
				feedErr = dlErr
			} else {
				feedHadOtherRelease = len(pkgs) > 0 && wantSemVer != ""
				feedErr = fmt.Errorf("%w: target panel version %s is not in subscribed feed", ErrVerificationFailed, wantSemVer)
			}
		} else {
			if ctx.Err() != nil {
				return "", nil, ctx.Err()
			}
			feedErr = idxErr
		}

		c.log.Warn("apk feed package download did not succeed, falling back to GitHub Releases",
			"channel", sub.channel, "err", feedErr)
	}

	asset, _, ghErr := c.findGitHubPanelAsset(ctx, client, sub.channel, wantSemVer)
	if ghErr != nil {
		if wantSemVer != "" && (errors.Is(ghErr, errNoChannelRelease) || feedHadOtherRelease) {
			return "", nil, fmt.Errorf("%w: target panel version %s is unavailable in release sources", ErrVerificationFailed, wantSemVer)
		}
		if feedErr != nil {
			return "", nil, errors.Join(feedErr, ghErr)
		}

		return "", nil, ghErr
	}

	prevNeed := extraTmpBytes
	if prevNeed == 0 && asset.Size > 0 {
		if _, err := normalizeSemver(c.opts.Version); err == nil {
			if _, statErr := os.Stat(filepath.Join(stageDir, "previous.apk")); statErr != nil {
				prevNeed = asset.Size
			}
		}
	}

	_, _, path, err := c.downloadVerifiedPackage(ctx, client, asset.BrowserDownloadURL, streamSpec{
		probe:         c.opts.Space,
		stageDir:      stageDir,
		dstName:       "candidate.apk",
		targetDir:     targetDir,
		knownSize:     asset.Size,
		extraTmpBytes: prevNeed,
		maxBytes:      MaxPanelAPKBytes,
	})
	if err != nil {
		return "", nil, err
	}

	return path, feedPkgs, nil
}

func pickFeedMetaboxPackage(pkgs []adbMetaboxPackage, wantSemVer string) (adbMetaboxPackage, bool) {
	if len(pkgs) == 0 {
		return adbMetaboxPackage{}, false
	}
	if wantSemVer != "" {
		for _, p := range pkgs {
			if p.SemVer == wantSemVer {
				return p, true
			}
		}

		return adbMetaboxPackage{}, false
	}

	best := pkgs[0]
	for _, p := range pkgs[1:] {
		if CompareSemver(p.SemVer, best.SemVer) > 0 {
			best = p
		}
	}

	return best, true
}

func (c *Checker) downloadSpecificPanelAPK(
	ctx context.Context,
	client *http.Client,
	sub feedSubscription,
	cachedFeedPkgs []adbMetaboxPackage,
	wantSemVer, stageDir, targetDir string,
) (string, error) {
	prevPath := filepath.Join(stageDir, "previous.apk")

	if sub.configured {
		pkgs := cachedFeedPkgs
		if len(pkgs) == 0 {
			loaded, err := c.loadFeedMetaboxIndex(ctx, client, sub)
			if err == nil {
				pkgs = loaded
			}
		}
		var apkVer string
		var knownSize int64
		for _, p := range pkgs {
			if p.SemVer == wantSemVer {
				apkVer = p.APKVersion
				knownSize = p.Size

				break
			}
		}
		if apkVer == "" {
			if derived, err := SemverToAPKVersion(wantSemVer); err == nil {
				apkVer = derived
			}
		}
		if apkVer != "" {
			pkgURL := sub.baseURL + "/metaboxd-" + apkVer + ".apk"
			_, _, tmpPrev, dlErr := c.downloadVerifiedPackage(ctx, client, pkgURL, streamSpec{
				probe:     c.opts.Space,
				stageDir:  stageDir,
				dstName:   "previous.download.apk",
				targetDir: targetDir,
				knownSize: knownSize,
				maxBytes:  MaxPanelAPKBytes,
			})
			if dlErr == nil {
				if vErr := c.verifyMatchingMetaboxAPK(ctx, tmpPrev, wantSemVer); vErr == nil {
					if rErr := os.Rename(tmpPrev, prevPath); rErr == nil {
						return prevPath, nil
					}
				}
				_ = os.Remove(tmpPrev)
			} else if isFatalPreflightError(dlErr) {
				return "", dlErr
			}
		}
	}

	asset, _, err := c.findGitHubPanelAsset(ctx, client, ChannelTesting, wantSemVer)
	if err != nil {
		return "", err
	}

	_, _, tmpPrev, err := c.downloadVerifiedPackage(ctx, client, asset.BrowserDownloadURL, streamSpec{
		probe:     c.opts.Space,
		stageDir:  stageDir,
		dstName:   "previous.download.apk",
		targetDir: targetDir,
		knownSize: asset.Size,
		maxBytes:  MaxPanelAPKBytes,
	})
	if err != nil {
		return "", err
	}
	if err := c.verifyMatchingMetaboxAPK(ctx, tmpPrev, wantSemVer); err != nil {
		_ = os.Remove(tmpPrev)

		return "", err
	}
	if err := os.Rename(tmpPrev, prevPath); err != nil {
		_ = os.Remove(tmpPrev)

		return "", err
	}

	return prevPath, nil
}

func (c *Checker) findGitHubPanelAsset(
	ctx context.Context,
	client *http.Client,
	channel Channel,
	exactSemVer string,
) (githubAsset, string, error) {
	apiBase := strings.TrimRight(c.opts.GitHubAPI, "/")
	if apiBase == "" {
		apiBase = defaultGitHubAPI
	}
	repo := c.opts.GitHubRepo
	if repo == "" {
		repo = defaultGitHubRepo
	}

	perPage := 30
	if exactSemVer != "" {
		perPage = 100
	}
	endpoint := fmt.Sprintf("%s/repos/%s/releases?per_page=%d", apiBase, repo, perPage)
	req, err := c.newRequest(ctx, endpoint, "application/vnd.github+json")
	if err != nil {
		return githubAsset{}, "", err
	}

	resp, err := client.Do(req)
	if err != nil {
		return githubAsset{}, "", fmt.Errorf("fetch GitHub releases: %w", err)
	}
	defer func() { _ = resp.Body.Close() }()

	if resp.StatusCode != http.StatusOK {
		return githubAsset{}, "", fmt.Errorf("fetch GitHub releases: HTTP %d", resp.StatusCode)
	}

	raw, err := readBounded(resp.Body, maxReleasesBytes)
	if err != nil {
		return githubAsset{}, "", fmt.Errorf("read GitHub releases: %w", err)
	}

	var releases []githubRelease
	if err := json.Unmarshal(raw, &releases); err != nil {
		return githubAsset{}, "", fmt.Errorf("parse GitHub releases: %w", err)
	}

	var bestAsset githubAsset
	var bestVersion string
	var found bool

	for _, rel := range releases {
		if rel.Draft {
			continue
		}
		if channel == ChannelStable && rel.Prerelease {
			continue
		}

		sem, asset, ok := releaseMetaboxAsset(rel)
		if !ok {
			continue
		}
		if channel == ChannelStable && hasPrerelease(sem) {
			continue
		}
		if exactSemVer != "" {
			if sem == exactSemVer {
				return asset, sem, nil
			}

			continue
		}

		if !found || CompareSemver(sem, bestVersion) > 0 {
			bestAsset = asset
			bestVersion = sem
			found = true
		}
	}

	if !found {
		return githubAsset{}, "", errNoChannelRelease
	}

	return bestAsset, bestVersion, nil
}
