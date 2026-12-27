package update

import (
	"errors"
	"fmt"
	"io/fs"
	"math"
	"os"
	"path/filepath"
	"runtime"
	"strings"

	"metabox/internal/device"
)

const (
	// TmpSafetyMargin is the minimum tmpfs headroom kept free above staged package files.
	TmpSafetyMargin int64 = 32 << 20
	// MemorySafetyMargin is the minimum MemAvailable headroom kept free above tmpfs staging.
	MemorySafetyMargin int64 = 64 << 20
	// StorageSafetyMargin is the minimum root-filesystem headroom kept free above unpacked files.
	StorageSafetyMargin int64 = 16 << 20

	defaultTempRoot = "/tmp"
	overlayRoot     = "/overlay"
)

// SpaceResource identifies which router capacity check failed during preflight.
type SpaceResource string

const (
	// ResourceMemory is available system RAM (MemAvailable in /proc/meminfo).
	ResourceMemory SpaceResource = "memory"
	// ResourceTmp is free capacity on the temporary filesystem (/tmp).
	ResourceTmp SpaceResource = "tmp"
	// ResourceStorage is free capacity on the target binary filesystem (/usr/bin).
	ResourceStorage SpaceResource = "storage"
)

// InsufficientSpaceError reports a preflight refusal before transferring or writing a package.
type InsufficientSpaceError struct {
	Resource       SpaceResource
	NeededBytes    int64
	AvailableBytes int64
}

func (e *InsufficientSpaceError) Error() string {
	return fmt.Sprintf("insufficient %s: need %d bytes, %d bytes available", e.Resource, e.NeededBytes, e.AvailableBytes)
}

// ErrOverlayStagingForbidden means the configured staging path points onto /overlay flash.
var ErrOverlayStagingForbidden = errors.New("package staging on /overlay is forbidden")

// SpaceProbe reads available RAM and filesystem space. Fields may be replaced in tests.
type SpaceProbe struct {
	ProcDir         string
	MemAvailable    func() (bytes int64, supported bool, err error)
	StatfsAvailable func(path string) (int64, error)
}

func (p SpaceProbe) memAvailable() (int64, bool, error) {
	if p.MemAvailable != nil {
		return p.MemAvailable()
	}

	proc := p.ProcDir
	avail, err := device.MemAvailable(proc)
	if err == nil {
		return avail, true, nil
	}
	if runtime.GOOS != "linux" && (proc == "" || proc == "/proc") && errors.Is(err, fs.ErrNotExist) {
		return 0, false, nil
	}

	return 0, true, err
}

func (p SpaceProbe) statfsAvailable(path string) (int64, error) {
	target, err := existingAncestor(path)
	if err != nil {
		return 0, err
	}
	if p.StatfsAvailable != nil {
		return p.StatfsAvailable(target)
	}

	return device.FilesystemAvailable(target)
}

// ValidateStagingDir ensures package downloads and backups stay in temporary storage
// and never land on /overlay.
func ValidateStagingDir(dir string) (string, error) {
	if strings.TrimSpace(dir) == "" {
		dir = defaultTempRoot
	}
	clean := filepath.Clean(dir)
	if !filepath.IsAbs(clean) {
		return "", fmt.Errorf("staging directory %q is not absolute", dir)
	}
	if clean == overlayRoot || strings.HasPrefix(clean, overlayRoot+string(filepath.Separator)) {
		return "", fmt.Errorf("%w: %s", ErrOverlayStagingForbidden, clean)
	}

	if resolved, err := resolveExistingSymlink(clean); err == nil {
		if resolved == overlayRoot || strings.HasPrefix(resolved, overlayRoot+string(filepath.Separator)) {
			return "", fmt.Errorf("%w: %s resolves to %s", ErrOverlayStagingForbidden, clean, resolved)
		}
	}

	return clean, nil
}

func resolveExistingSymlink(path string) (string, error) {
	anc, err := existingAncestor(path)
	if err != nil {
		return "", err
	}
	resolvedAnc, err := filepath.EvalSymlinks(anc)
	if err != nil {
		return "", err
	}
	rel, err := filepath.Rel(anc, path)
	if err != nil {
		return resolvedAnc, nil
	}
	if rel == "." {
		return filepath.Clean(resolvedAnc), nil
	}

	return filepath.Clean(filepath.Join(resolvedAnc, rel)), nil
}

func existingAncestor(path string) (string, error) {
	if strings.TrimSpace(path) == "" {
		return "", errors.New("empty filesystem path")
	}
	cur := filepath.Clean(path)
	for {
		if _, err := os.Stat(cur); err == nil {
			return cur, nil
		} else if !errors.Is(err, fs.ErrNotExist) {
			return "", err
		}
		parent := filepath.Dir(cur)
		if parent == cur {
			return "", fmt.Errorf("no existing directory for %s", path)
		}
		cur = parent
	}
}

func saturatingAdd(a, b int64) int64 {
	if a <= 0 {
		return max(0, b)
	}
	if b <= 0 {
		return a
	}
	if a > math.MaxInt64-b {
		return math.MaxInt64
	}

	return a + b
}

type spaceBaseline struct {
	probe        SpaceProbe
	cleanTmp     string
	cleanTarget  string
	memAvail     int64
	memSupported bool
	tmpAvail     int64
	storageAvail int64
}

func captureSpaceBaseline(probe SpaceProbe, tmpDir, targetDir string) (spaceBaseline, error) {
	cleanTmp, err := ValidateStagingDir(tmpDir)
	if err != nil {
		return spaceBaseline{}, err
	}
	if strings.TrimSpace(targetDir) == "" {
		targetDir = "/usr/bin"
	}
	cleanTarget := filepath.Clean(targetDir)

	availMem, memSupported, err := probe.memAvailable()
	if err != nil {
		return spaceBaseline{}, fmt.Errorf("check available memory: %w", err)
	}
	availTmp, err := probe.statfsAvailable(cleanTmp)
	if err != nil {
		return spaceBaseline{}, fmt.Errorf("check temporary storage: %w", err)
	}
	availStorage, err := probe.statfsAvailable(cleanTarget)
	if err != nil {
		return spaceBaseline{}, fmt.Errorf("check target storage: %w", err)
	}

	return spaceBaseline{
		probe:        probe,
		cleanTmp:     cleanTmp,
		cleanTarget:  cleanTarget,
		memAvail:     availMem,
		memSupported: memSupported,
		tmpAvail:     availTmp,
		storageAvail: availStorage,
	}, nil
}

func (b spaceBaseline) check(packageBytes, extraTmpBytes, alreadyStagedSiblings, writtenCurrent int64, reprobe bool) error {
	pkg := max(0, packageBytes)
	extra := max(0, extraTmpBytes)
	siblings := max(0, alreadyStagedSiblings)
	written := max(0, writtenCurrent)

	totalTmpFootprint := saturatingAdd(saturatingAdd(pkg, extra), siblings)
	neededMem := saturatingAdd(totalTmpFootprint, MemorySafetyMargin)
	neededTmp := saturatingAdd(totalTmpFootprint, TmpSafetyMargin)
	neededStorage := saturatingAdd(saturatingAdd(pkg, pkg), StorageSafetyMargin)

	if b.memSupported && b.memAvail < neededMem {
		return &InsufficientSpaceError{
			Resource:       ResourceMemory,
			NeededBytes:    neededMem,
			AvailableBytes: max(0, b.memAvail),
		}
	}
	if b.tmpAvail < neededTmp {
		return &InsufficientSpaceError{
			Resource:       ResourceTmp,
			NeededBytes:    neededTmp,
			AvailableBytes: max(0, b.tmpAvail),
		}
	}
	if b.storageAvail < neededStorage {
		return &InsufficientSpaceError{
			Resource:       ResourceStorage,
			NeededBytes:    neededStorage,
			AvailableBytes: max(0, b.storageAvail),
		}
	}

	if !reprobe {
		return nil
	}

	alreadyOnDisk := saturatingAdd(siblings, written)
	unwrittenTmp := saturatingAdd(max(0, pkg-written), extra)

	curMem, curMemSupported, err := b.probe.memAvailable()
	if err != nil {
		return fmt.Errorf("check available memory: %w", err)
	}
	if curMemSupported && curMem < saturatingAdd(unwrittenTmp, MemorySafetyMargin) {
		return &InsufficientSpaceError{
			Resource:       ResourceMemory,
			NeededBytes:    neededMem,
			AvailableBytes: saturatingAdd(max(0, curMem), alreadyOnDisk),
		}
	}

	curTmp, err := b.probe.statfsAvailable(b.cleanTmp)
	if err != nil {
		return fmt.Errorf("check temporary storage: %w", err)
	}
	if curTmp < saturatingAdd(unwrittenTmp, TmpSafetyMargin) {
		return &InsufficientSpaceError{
			Resource:       ResourceTmp,
			NeededBytes:    neededTmp,
			AvailableBytes: saturatingAdd(max(0, curTmp), alreadyOnDisk),
		}
	}

	curStorage, err := b.probe.statfsAvailable(b.cleanTarget)
	if err != nil {
		return fmt.Errorf("check target storage: %w", err)
	}
	if curStorage < neededStorage {
		return &InsufficientSpaceError{
			Resource:       ResourceStorage,
			NeededBytes:    neededStorage,
			AvailableBytes: max(0, curStorage),
		}
	}

	return nil
}

// CheckPreflight verifies MemAvailable, /tmp free space, and target storage headroom
// before transferring or writing a package of packageBytes alongside extraTmpBytes of
// rollback staging in /tmp.
func CheckPreflight(probe SpaceProbe, tmpDir, targetDir string, packageBytes, extraTmpBytes int64) error {
	baseline, err := captureSpaceBaseline(probe, tmpDir, targetDir)
	if err != nil {
		return err
	}

	return baseline.check(packageBytes, extraTmpBytes, 0, 0, false)
}
