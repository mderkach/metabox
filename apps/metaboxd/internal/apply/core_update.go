package apply

import (
	"bytes"
	"context"
	"crypto/rand"
	"crypto/sha256"
	"encoding/hex"
	"encoding/json"
	"errors"
	"fmt"
	"io"
	"io/fs"
	"log/slog"
	"os"
	"os/exec"
	"path/filepath"
	"strings"
	"time"

	"metabox/internal/clashapi"
	"metabox/internal/config"
	"metabox/internal/locale"
)

const (
	defaultSingboxBinary  = "/usr/bin/sing-box"
	defaultForkInitScript = "/etc/init.d/sing-box"
	coreCmdWaitDelay      = 5 * time.Second
	coreCmdOutputLimit    = 64 << 10
)

var coreLog = windowLog{
	opened:             "core package installed, confirmation window open",
	notSaved:           "core confirmation window state not saved",
	interrupted:        "core confirmation window interrupted by daemon shutdown",
	restoredStopped:    "restored core window interrupted by daemon shutdown",
	expired:            "no confirmation, restoring the previous core binary",
	confirmed:          "core package update confirmed",
	confirmedKept:      "state of the confirmed core update not removed, the terminal phase is written",
	unwritten:          "core update interrupted before package install, no rollback needed",
	interruptedApply:   "core update interrupted, restoring the previous core binary",
	windowExpired:      "core confirmation window expired, restoring the previous core binary",
	rollbackUnfinished: "core rollback interrupted in the confirmation window, finishing it",
	windowRestored:     "core confirmation window restored",
	clearUnwritten:     "clear interrupted core state",
	clearFinished:      "clear finished core state",
}

// CoreCandidate describes a downloaded, SHA-256-verified sing-box-extended .apk staged in /tmp.
type CoreCandidate struct {
	Version       string
	SHA256        string
	StageDir      string
	CandidatePath string
	BackupAPKPath string
}

// CoreStore owns the applied config read during healthcheck and <state-dir>/core-apply.json.
type CoreStore interface {
	Read(ctx context.Context) ([]byte, error)
	ReadCoreState(ctx context.Context) ([]byte, error)
	WriteCoreState(ctx context.Context, data []byte) error
	ClearCoreState(ctx context.Context) error
}

// CoreService controls the managed metabox-singbox service during a core package transaction.
type CoreService interface {
	Restart(ctx context.Context) error
	PID(ctx context.Context) (int, error)
	CrashMark(ctx context.Context) string
	Crash(ctx context.Context, mark string) (string, error)
}

// CoreRunner executes an external command with an explicit argument list.
type CoreRunner func(ctx context.Context, name string, args ...string) (stdout, stderr string, exitCode int, err error)

// CoreOptions configures Core.
type CoreOptions struct {
	Window         time.Duration
	CycleTimeout   time.Duration
	DNS            DNSProber
	Lang           locale.Lang
	APK            string
	SingboxBinary  string
	ForkInitScript string
	OnInstalled    func(ctx context.Context)
	Command        CoreRunner
}

type coreRecord struct {
	Transaction
	TargetVersion     string `json:"target_version,omitempty"`
	PreviousBinarySum string `json:"previous_binary_sha256,omitempty"`
	TargetBinarySum   string `json:"target_binary_sha256,omitempty"`
	StageDir          string `json:"stage_dir,omitempty"`
	BackupBinaryPath  string `json:"backup_binary_path,omitempty"`
	BackupAPKPath     string `json:"backup_apk_path,omitempty"`
}

// Core runs a core package upgrade under Manager's exclusive Apply lock: /tmp rollback
// staging, apk add --allow-untrusted, disabling /etc/init.d/sing-box, restarting
// metabox-singbox, healthcheck, confirmation window, rollback with health verification,
// and start replay.
type Core struct {
	window

	store   CoreStore
	service CoreService
	health  Health
	run     CoreRunner
	opts    CoreOptions

	record coreRecord
	token  uint64
}

// NewCore assembles the core package transaction sharing gate with config and dataplane Apply.
func NewCore(
	gate *Manager,
	store CoreStore,
	service CoreService,
	health Health,
	clock Clock,
	log *slog.Logger,
	opts CoreOptions,
) *Core {
	if clock == nil {
		clock = SystemClock{}
	}
	runner := opts.Command
	if runner == nil {
		runner = defaultCoreRunner
	}

	c := &Core{
		window:  window{gate: gate, clock: clock, log: log, lang: opts.Lang, span: opts.Window, text: coreLog},
		store:   store,
		service: service,
		health:  health,
		run:     runner,
		opts:    opts,
	}
	c.subject = c

	return c
}

// Confirm closes the core confirmation window, removes /tmp/metabox-core-update and
// releases the shared Apply lock.
func (c *Core) Confirm(ctx context.Context, id string) (Transaction, error) {
	c.mu.Lock()
	stageDir := c.record.StageDir
	c.mu.Unlock()

	tx, err := c.window.Confirm(ctx, id)
	if err == nil {
		c.cleanupStageDir(stageDir)
		c.notifyInstalled(ctx)
		c.gate.afterConfirm()
	}

	return tx, err
}

// Start reserves the exclusive Apply lock, runs stage synchronously (preflight, download
// to /tmp, SHA-256 verification), and launches the asynchronous backup, apk install,
// restart, healthcheck and confirmation window cycle.
func (c *Core) Start(ctx context.Context, stage func(context.Context) (CoreCandidate, error)) (Transaction, error) {
	token, err := c.gate.reserveExclusive()
	if err != nil {
		return Transaction{}, err
	}

	cand, err := stage(ctx)
	if err != nil {
		c.gate.unreserve(token)

		return Transaction{}, err
	}

	tx := Transaction{
		ID:     rand.Text(),
		Phase:  PhaseApplying,
		Window: c.opts.Window,
		Sum:    cand.SHA256,
	}

	runCtx, cancel := context.WithCancel(context.Background())

	c.mu.Lock()
	c.current = tx
	c.record = coreRecord{
		Transaction:   tx,
		TargetVersion: cand.Version,
		StageDir:      cand.StageDir,
	}
	c.token = token
	c.confirmed = make(chan struct{})
	confirmed := c.confirmed
	c.cancel = cancel
	c.mu.Unlock()

	c.wg.Add(1)

	go func() {
		defer c.wg.Done()
		defer cancel()
		defer c.gate.unreserve(token)

		c.cycle(runCtx, c.log.With("transaction_id", tx.ID), tx, cand, confirmed)
	}()

	return tx, nil
}

func (c *Core) cycle(
	ctx context.Context,
	log *slog.Logger,
	tx Transaction,
	cand CoreCandidate,
	confirmed <-chan struct{},
) {
	log.Info("core package update started", "target_version", cand.Version, "sha256", short(cand.SHA256))

	stepCtx, cancel := context.WithTimeout(ctx, c.cycleTimeout())
	defer cancel()

	if err := c.prepare(stepCtx, tx, cand); err != nil {
		if ctx.Err() != nil {
			log.Warn("core update interrupted by daemon shutdown, the transaction is replayed at the next start")

			return
		}

		log.Error("core update preparation did not go through", "err", err)
		c.release(PhaseFailed, err)
		c.closeUnwritten(context.WithoutCancel(ctx), log, cand.StageDir)

		return
	}

	if err := c.apply(stepCtx, log, cand); err != nil {
		if ctx.Err() != nil {
			log.Warn("core update interrupted by daemon shutdown, the transaction is replayed at the next start")

			return
		}

		log.Error("core update did not go through", "err", err)
		c.beginRollback(err)
		c.rollback(context.WithoutCancel(ctx), log)

		return
	}

	c.await(ctx, log, confirmed)
}

func (c *Core) prepare(ctx context.Context, tx Transaction, cand CoreCandidate) error {
	if err := ctx.Err(); err != nil {
		return err
	}

	backupDir := filepath.Join(cand.StageDir, "backup")
	if err := os.MkdirAll(backupDir, 0o700); err != nil {
		return stepFailed(ReasonBackupFailed, locale.Errorf("save a copy of the routing core binary: %w", err))
	}

	var prevSum, backupBinPath, backupAPKPath string
	binPath := c.singboxBinary()

	if info, err := os.Stat(binPath); err == nil && info.Mode().IsRegular() {
		dst := filepath.Join(backupDir, "sing-box")
		digest, copyErr := copyBinaryFile(binPath, dst, info.Mode().Perm())
		if copyErr != nil {
			return stepFailed(ReasonBackupFailed, locale.Errorf("save a copy of the routing core binary: %w", copyErr))
		}
		prevSum = digest
		backupBinPath = dst
	} else if err != nil && !errors.Is(err, fs.ErrNotExist) {
		return stepFailed(ReasonBackupFailed, locale.Errorf("save a copy of the routing core binary: %w", err))
	}

	candidatePrevAPK := strings.TrimSpace(cand.BackupAPKPath)
	if candidatePrevAPK == "" {
		candidatePrevAPK = filepath.Join(backupDir, "previous.apk")
	}
	if info, err := os.Stat(candidatePrevAPK); err == nil && info.Mode().IsRegular() && info.Size() > 0 {
		backupAPKPath = candidatePrevAPK
	}

	rec := coreRecord{
		Transaction:       tx,
		TargetVersion:     cand.Version,
		PreviousBinarySum: prevSum,
		StageDir:          cand.StageDir,
		BackupBinaryPath:  backupBinPath,
		BackupAPKPath:     backupAPKPath,
	}

	c.mu.Lock()
	c.record = rec
	c.mu.Unlock()

	if err := c.persistRecord(ctx, rec); err != nil {
		return stepFailed(ReasonWriteFailed, locale.Errorf("save transaction state: %w", err))
	}

	return nil
}

func (c *Core) apply(ctx context.Context, log *slog.Logger, cand CoreCandidate) error {
	if c.opts.APK == "" {
		return stepFailed(ReasonWriteFailed, locale.New("package installation is unavailable on this platform"))
	}

	stderr, code, err := c.apkAddUntrusted(ctx, cand.CandidatePath)
	if err != nil {
		return stepFailed(ReasonWriteFailed, locale.Errorf("install the routing core package: %w", err))
	}
	if code != 0 {
		return stepFailed(ReasonWriteFailed, locale.Errorf("install the routing core package: %w",
			fmt.Errorf("apk exited with %d: %s", code, trimFirstLine(stderr))))
	}

	if err := c.disableForkService(ctx); err != nil {
		return stepFailed(ReasonRestartFailed, err)
	}

	if targetSum, sumErr := fileSHA256(c.singboxBinary()); sumErr == nil {
		c.mu.Lock()
		c.record.TargetBinarySum = targetSum
		c.mu.Unlock()
	}

	cfg, cfgErr := c.store.Read(ctx)
	if errors.Is(cfgErr, config.ErrNoConfig) {
		log.Info("no config on disk, skipping routing service restart after core package install")
		c.notifyInstalled(ctx)

		return nil
	}
	if cfgErr != nil {
		return stepFailed(ReasonHealthcheckFailed, locale.Errorf("read the configuration to check the routing core: %w", cfgErr))
	}

	settings, settingsErr := clashapi.Read(cfg)
	if settingsErr == nil && settings.Address == "" {
		settingsErr = errNoController
	}

	from := snapshot(ctx, c.service)
	plane, planeRead := c.gate.planeBefore(ctx)

	var dnsBefore error
	if planeRead && c.opts.DNS != nil {
		if inbound, ok, err := clashapi.ReadDNSInbound(cfg, plane.model.DNSPort); err == nil && ok {
			dnsBefore = c.opts.DNS.Probe(ctx, inbound)
		}
	}

	if err := c.service.Restart(ctx); err != nil {
		return stepFailed(ReasonRestartFailed, err)
	}

	upErr := watch(ctx, c.service, c.gate.opts.ProcessInterval, from.mark, false, func(ctx context.Context) error {
		if from.pidErr == nil {
			if err := awaitProcess(ctx, c.service, c.gate.opts.ProcessInterval, from.pid); err != nil {
				return err
			}
		}
		if settingsErr != nil {
			return nil
		}

		return c.health.Wait(ctx, settings)
	})
	if upErr != nil {
		return stepFailed(ReasonHealthcheckFailed, notUp(ctx, c.service, from.mark, upErr))
	}

	if planeRead {
		if err := c.gate.checkInterception(ctx, plane); err != nil {
			return stepFailed(ReasonInterceptionMissing, err)
		}
		if dnsBefore != nil {
			log.Warn("DNS probe did not go through before the core update either; DNS check skipped", "err", dnsBefore)
		} else if err := c.gate.probeDNS(ctx, cfg, plane.model.DNSPort); err != nil {
			return stepFailed(ReasonDNSProbeFailed, err)
		}
	}

	c.notifyInstalled(ctx)

	return nil
}

func (c *Core) disableForkService(ctx context.Context) error {
	script := c.forkInitScript()
	info, err := os.Stat(script)
	if err != nil || !info.Mode().IsRegular() || info.Mode()&0o111 == 0 {
		return nil
	}

	_, _, enabledCode, enabledErr := c.run(ctx, script, "enabled")
	_, _, runningCode, runningErr := c.run(ctx, script, "running")
	isActive := (enabledErr == nil && enabledCode == 0) || (runningErr == nil && runningCode == 0)
	if !isActive {
		return nil
	}

	_, _, _, _ = c.run(ctx, script, "stop")

	_, stderr, disableCode, disableErr := c.run(ctx, script, "disable")
	if disableErr != nil {
		return locale.Errorf("disable the routing core package service: %w", disableErr)
	}
	if disableCode != 0 {
		return locale.Errorf("disable the routing core package service: %w",
			fmt.Errorf("exit code %d: %s", disableCode, trimFirstLine(stderr)))
	}

	return nil
}

func (c *Core) rollback(ctx context.Context, log *slog.Logger) {
	ctx, cancel := context.WithTimeout(ctx, c.cycleTimeout())
	defer cancel()

	c.gate.dropPending()

	c.mu.Lock()
	rec := c.record
	token := c.token
	c.mu.Unlock()

	hasAPKBackup := rec.BackupAPKPath != "" && regularFileExists(rec.BackupAPKPath)
	hasBinBackup := rec.BackupBinaryPath != "" && regularFileExists(rec.BackupBinaryPath)

	if !hasAPKBackup && !hasBinBackup {
		c.handleMissingRollbackBackup(ctx, log, rec, token)

		return
	}

	var restoreErr error
	if hasAPKBackup && c.opts.APK != "" {
		stderr, code, err := c.apkAddUntrusted(ctx, rec.BackupAPKPath)
		if err != nil {
			restoreErr = err
		} else if code != 0 {
			restoreErr = fmt.Errorf("apk exited with %d: %s", code, trimFirstLine(stderr))
		}
		if restoreErr != nil && hasBinBackup {
			log.Warn("apk rollback of core package did not succeed, restoring backed-up binary", "err", restoreErr)
			restoreErr = restoreBinaryAtomic(rec.BackupBinaryPath, c.singboxBinary())
		}
	} else {
		restoreErr = restoreBinaryAtomic(rec.BackupBinaryPath, c.singboxBinary())
	}

	var disableErr, restartErr, upErr error
	var repaired repair

	if restoreErr == nil {
		disableErr = c.disableForkService(ctx)
	}

	if restoreErr == nil && disableErr == nil {
		_, cfgErr := c.store.Read(ctx)
		if !errors.Is(cfgErr, config.ErrNoConfig) {
			from := snapshot(ctx, c.service)
			restartErr = c.service.Restart(ctx)
			if restartErr == nil {
				upErr = coreUp(ctx, log, c.service, c.health, c.store, c.gate.opts.ProcessInterval, from, false)
			}
			if poisoned, ok := errors.AsType[*poisonedError](upErr); ok {
				repaired, upErr = c.gate.repairCache(context.WithoutCancel(ctx), log, poisoned)
			}
		}
	}

	c.notifyInstalled(ctx)

	if err := errors.Join(restoreErr, disableErr, restartErr, upErr); err != nil {
		log.Error("core package rollback did not go through", "err", err)
		c.release(PhaseFailed, stepFailed(ReasonRollbackFailed, err))
		c.mu.Lock()
		c.current.Reason = recovered(c.lang, c.current.Reason, repaired)
		c.current.Window = 0
		c.windowEndsAt = time.Time{}
		c.mu.Unlock()
		c.gate.unreserve(token)

		return
	}

	c.mu.Lock()
	c.current.Phase = PhaseRolledBack
	c.current.Reason = recovered(c.lang, c.current.Reason, repaired)
	c.current.Window = 0
	c.windowEndsAt = time.Time{}
	c.rollingBack = false
	c.mu.Unlock()

	if err := c.store.ClearCoreState(ctx); err != nil {
		log.Error("state of the rolled back core update not removed", "err", err)
	}
	c.cleanupStageDir(rec.StageDir)
	c.gate.unreserve(token)

	log.Info("previous routing core binary restored")
}

func (c *Core) handleMissingRollbackBackup(ctx context.Context, log *slog.Logger, rec coreRecord, token uint64) {
	var upErr error
	_, cfgErr := c.store.Read(ctx)
	if !errors.Is(cfgErr, config.ErrNoConfig) {
		from := snapshot(ctx, c.service)
		from.pid = 0
		upErr = coreUp(ctx, log, c.service, c.health, c.store, c.gate.opts.ProcessInterval, from, false)
	}

	noBackupMsg := locale.New("no previous routing core backup in temporary storage")

	c.mu.Lock()
	c.current.Phase = PhaseFailed
	c.current.Window = 0
	c.windowEndsAt = time.Time{}
	c.rollingBack = false
	if upErr != nil {
		c.current.ReasonCode = ReasonRollbackFailed
		c.current.Reason = locale.Message(c.lang, errors.Join(noBackupMsg, upErr))
	} else {
		c.current.ReasonCode = ReasonNoBackup
		if c.current.Reason == "" {
			c.current.Reason = locale.Message(c.lang, noBackupMsg)
		}
	}
	c.mu.Unlock()

	log.Warn("core rollback backup missing from temporary storage", "core_up_err", upErr)

	if err := c.store.ClearCoreState(ctx); err != nil {
		log.Error("state of the core update without backup not removed", "err", err)
	}
	c.cleanupStageDir(rec.StageDir)
	c.notifyInstalled(ctx)
	c.gate.unreserve(token)
}

func (c *Core) closeUnwritten(ctx context.Context, log *slog.Logger, stageDir string) {
	ctx, cancel := context.WithTimeout(ctx, c.cycleTimeout())
	defer cancel()

	c.mu.Lock()
	c.current.Window = 0
	c.windowEndsAt = time.Time{}
	token := c.token
	c.mu.Unlock()

	if err := c.store.ClearCoreState(ctx); err != nil {
		log.Error("state of the core update without a write not removed", "err", err)
	}
	c.cleanupStageDir(stageDir)
	c.gate.unreserve(token)
}

func (c *Core) readState(ctx context.Context) (Transaction, error) {
	data, err := c.store.ReadCoreState(ctx)
	if err != nil {
		return Transaction{}, fmt.Errorf("read core state: %w", err)
	}

	var rec coreRecord
	if err := json.Unmarshal(data, &rec); err != nil {
		return Transaction{}, fmt.Errorf("parse core state: %w", err)
	}

	c.mu.Lock()
	c.record = rec
	c.mu.Unlock()

	return rec.Transaction, nil
}

func (c *Core) writeState(ctx context.Context, tx Transaction) error {
	c.mu.Lock()
	rec := c.record
	rec.Transaction = tx
	c.record = rec
	c.mu.Unlock()

	return c.persistRecord(ctx, rec)
}

func (c *Core) clearState(ctx context.Context) error { return c.store.ClearCoreState(ctx) }

func (c *Core) written(_ context.Context, _ Transaction) bool {
	c.mu.Lock()
	prevSum := c.record.PreviousBinarySum
	c.mu.Unlock()

	curSum, err := fileSHA256(c.singboxBinary())
	if prevSum == "" {
		return err == nil
	}
	if err != nil {
		return true
	}

	return curSum != prevSum
}

func (c *Core) reverted(_ context.Context, _ Transaction) bool {
	c.mu.Lock()
	prevSum := c.record.PreviousBinarySum
	targetSum := c.record.TargetBinarySum
	c.mu.Unlock()

	if prevSum == "" || (targetSum != "" && targetSum == prevSum) {
		return false
	}

	curSum, err := fileSHA256(c.singboxBinary())
	if err != nil {
		return false
	}

	return curSum == prevSum
}

func (c *Core) restored(_ Transaction, token uint64) { c.token = token }

func (c *Core) free() { c.gate.unreserve(c.token) }

func (c *Core) persistRecord(ctx context.Context, rec coreRecord) error {
	data, err := json.Marshal(rec)
	if err != nil {
		return fmt.Errorf("encode core state: %w", err)
	}

	return c.store.WriteCoreState(ctx, data)
}

func (c *Core) singboxBinary() string {
	if strings.TrimSpace(c.opts.SingboxBinary) != "" {
		return c.opts.SingboxBinary
	}

	return defaultSingboxBinary
}

func (c *Core) forkInitScript() string {
	if strings.TrimSpace(c.opts.ForkInitScript) != "" {
		return c.opts.ForkInitScript
	}

	return defaultForkInitScript
}

func (c *Core) cycleTimeout() time.Duration {
	if c.opts.CycleTimeout > 0 {
		return c.opts.CycleTimeout
	}

	return 2 * time.Minute
}

func (c *Core) notifyInstalled(ctx context.Context) {
	if c.opts.OnInstalled != nil {
		c.opts.OnInstalled(ctx)
	}
}

func (c *Core) beginRollback(err error) {
	c.mu.Lock()
	defer c.mu.Unlock()

	c.current.Phase = PhaseApplying
	c.current.ReasonCode = reasonOf(err)
	c.current.Reason = locale.Message(c.lang, err)
	c.rollingBack = true
}

func (c *Core) apkAddUntrusted(ctx context.Context, pkgPath string) (string, int, error) {
	stdout, stderr, code, err := c.run(ctx, c.opts.APK, "add", "--allow-untrusted", "--no-network", pkgPath)
	if err == nil && code != 0 && isUnknownAPKFlag(stdout+"\n"+stderr) {
		stdout, stderr, code, err = c.run(ctx, c.opts.APK, "add", "--allow-untrusted", pkgPath)
	}

	return formatAPKOutput(stdout, stderr), code, err
}

func formatAPKOutput(stdout, stderr string) string {
	var parts []string
	for _, s := range []string{stderr, stdout} {
		for line := range strings.SplitSeq(s, "\n") {
			if trimmed := strings.TrimSpace(line); trimmed != "" {
				parts = append(parts, trimmed)
			}
		}
	}

	return strings.Join(parts, " | ")
}

func isUnknownAPKFlag(output string) bool {
	lower := strings.ToLower(output)

	return strings.Contains(lower, "unrecognized") ||
		strings.Contains(lower, "unknown option") ||
		strings.Contains(lower, "illegal option") ||
		strings.Contains(lower, "invalid option")
}

func (c *Core) cleanupStageDir(dir string) {
	clean := filepath.Clean(strings.TrimSpace(dir))
	if clean == "" || clean == "." || clean == string(filepath.Separator) {
		return
	}
	_ = os.RemoveAll(clean)
}

func copyBinaryFile(src, dst string, perm os.FileMode) (string, error) {
	in, err := os.Open(src) //nolint:gosec // G304: daemon-configured binary path
	if err != nil {
		return "", err
	}
	defer func() { _ = in.Close() }()

	if perm == 0 {
		perm = 0o755
	}

	dir := filepath.Dir(dst)
	tmp, err := os.CreateTemp(dir, ".core-bak-*")
	if err != nil {
		return "", err
	}
	tmpName := tmp.Name()
	keep := false
	defer func() {
		if !keep {
			_ = os.Remove(tmpName)
		}
	}()

	h := sha256.New()
	if _, err := io.Copy(io.MultiWriter(tmp, h), in); err != nil {
		_ = tmp.Close()

		return "", err
	}
	if err := tmp.Sync(); err != nil {
		_ = tmp.Close()

		return "", err
	}
	if err := tmp.Close(); err != nil {
		return "", err
	}
	if err := os.Chmod(tmpName, perm); err != nil {
		return "", err
	}
	if err := os.Rename(tmpName, dst); err != nil {
		return "", err
	}
	keep = true

	return hex.EncodeToString(h.Sum(nil)), nil
}

func restoreBinaryAtomic(src, dst string) error {
	perm := os.FileMode(0o755)
	if info, err := os.Stat(dst); err == nil && info.Mode().IsRegular() {
		perm = info.Mode().Perm()
	} else if info, err := os.Stat(src); err == nil && info.Mode().IsRegular() {
		perm = info.Mode().Perm()
	}

	if _, err := copyBinaryFile(src, dst, perm); err != nil {
		return err
	}

	dirFile, err := os.Open(filepath.Dir(dst)) //nolint:gosec // G304: daemon-configured target binary directory
	if err == nil {
		_ = dirFile.Sync()
		_ = dirFile.Close()
	}

	return nil
}

func fileSHA256(path string) (string, error) {
	f, err := os.Open(path) //nolint:gosec // G304: daemon-configured binary path
	if err != nil {
		return "", err
	}
	defer func() { _ = f.Close() }()

	h := sha256.New()
	if _, err := io.Copy(h, f); err != nil {
		return "", err
	}

	return hex.EncodeToString(h.Sum(nil)), nil
}

func regularFileExists(path string) bool {
	info, err := os.Stat(path)

	return err == nil && info.Mode().IsRegular()
}

func trimFirstLine(s string) string {
	s = strings.TrimSpace(s)
	if idx := strings.IndexByte(s, '\n'); idx >= 0 {
		return s[:idx]
	}

	return s
}

func defaultCoreRunner(ctx context.Context, name string, args ...string) (string, string, int, error) {
	cmd := exec.CommandContext(ctx, name, args...) //nolint:gosec // G204: explicit argv without shell interpolation
	cmd.WaitDelay = coreCmdWaitDelay

	var stdout, stderr limitedBuf
	stdout.limit = coreCmdOutputLimit
	stderr.limit = coreCmdOutputLimit
	cmd.Stdout = &stdout
	cmd.Stderr = &stderr

	err := cmd.Run()
	if err == nil {
		return stdout.buf.String(), stderr.buf.String(), 0, nil
	}
	if exitErr, ok := errors.AsType[*exec.ExitError](err); ok {
		return stdout.buf.String(), stderr.buf.String(), exitErr.ExitCode(), nil
	}

	return stdout.buf.String(), stderr.buf.String(), 0, err
}

type limitedBuf struct {
	buf   bytes.Buffer
	limit int
}

func (b *limitedBuf) Write(p []byte) (int, error) {
	room := b.limit - b.buf.Len()
	if room > 0 {
		if len(p) > room {
			b.buf.Write(p[:room])
		} else {
			b.buf.Write(p)
		}
	}

	return len(p), nil
}
