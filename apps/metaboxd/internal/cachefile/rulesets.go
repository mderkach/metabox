package cachefile

import (
	"bytes"
	"context"
	"crypto/sha256"
	"encoding/binary"
	"errors"
	"fmt"
	"io"
	"io/fs"
	"math"
	"os"
	"path/filepath"
	"runtime"
	"runtime/debug"
	"time"

	bolt "go.etcd.io/bbolt"

	"metabox/internal/device"
)

const (
	// DefaultMaxSnapshotSize bounds the committed cache database bytes copied to /tmp by default.
	DefaultMaxSnapshotSize int64 = 32 << 20
	// DefaultTmpHeadroom is the minimum free /tmp space kept above a temporary cache snapshot.
	DefaultTmpHeadroom int64 = 16 << 20
	// DefaultMemoryHeadroom is the minimum MemAvailable kept above a temporary cache snapshot.
	DefaultMemoryHeadroom int64 = 32 << 20

	maxSnapshotSize = DefaultMaxSnapshotSize
	maxMetaPageSize = 16 << 20
	snapshotRetries = 3
)

var (
	// ErrSnapshotDisabled means cache snapshots were turned off with a non-positive byte limit.
	ErrSnapshotDisabled = errors.New("cache snapshots are disabled")
	// ErrInsufficientHeadroom means available RAM or temporary filesystem capacity is below the snapshot size plus safety margin.
	ErrInsufficientHeadroom = errors.New("insufficient memory or temporary storage headroom for cache snapshot")

	errSnapshotChanged = errors.New("cache changed during snapshot")
)

// RuleSetRecord contains only the metadata retained after the snapshot is closed.
type RuleSetRecord struct {
	CheckedAt  time.Time
	Size       int64
	URLHash    []byte
	Unreadable bool
}

// SnapshotterOptions configures cache snapshot limits and capacity probes.
type SnapshotterOptions struct {
	// MaxBytes is the maximum committed database size copied to temporary storage.
	// A zero or negative value disables cache copying.
	MaxBytes int64
	// TmpHeadroom is the minimum free temporary-storage headroom kept above the snapshot.
	TmpHeadroom int64
	// MemoryHeadroom is the minimum available-RAM headroom kept above the snapshot.
	MemoryHeadroom int64
	// TempDir overrides the parent directory for temporary rule-set metadata snapshots.
	TempDir string
	// ProcDir overrides /proc when reading MemAvailable in tests.
	ProcDir string
	// MemAvailable overrides the system MemAvailable probe in tests.
	MemAvailable func() (bytes int64, supported bool, err error)
	// TmpAvailable overrides the filesystem free-space probe in tests.
	TmpAvailable func(path string) (int64, error)
}

// Snapshotter bounds concurrent lock-free cache copies to one at a time and enforces size and headroom limits.
type Snapshotter struct {
	slot chan struct{}
	opts SnapshotterOptions
}

// NewSnapshotter creates a single-slot cache snapshotter with default limits.
func NewSnapshotter() *Snapshotter {
	return NewSnapshotterWithOptions(SnapshotterOptions{
		MaxBytes:       DefaultMaxSnapshotSize,
		TmpHeadroom:    DefaultTmpHeadroom,
		MemoryHeadroom: DefaultMemoryHeadroom,
	})
}

// NewSnapshotterWithOptions creates a single-slot cache snapshotter with explicit limits.
func NewSnapshotterWithOptions(opts SnapshotterOptions) *Snapshotter {
	return &Snapshotter{
		slot: make(chan struct{}, 1),
		opts: opts,
	}
}

// Copy writes a meta-page-verified snapshot of src to dst without taking the bbolt lock on src.
func (s *Snapshotter) Copy(ctx context.Context, src, dst string) error {
	if err := ctx.Err(); err != nil {
		return err
	}
	if s.opts.MaxBytes <= 0 {
		return ErrSnapshotDisabled
	}

	select {
	case s.slot <- struct{}{}:
		defer func() { <-s.slot }()
	case <-ctx.Done():
		return ctx.Err()
	}

	return s.copyLocked(ctx, src, dst)
}

// ReadRuleSets reads metadata for the requested tags without locking the live cache,
// holding the single snapshot slot until the temporary file is removed.
func (s *Snapshotter) ReadRuleSets(ctx context.Context, path, cacheID string, tags []string) (_ map[string]RuleSetRecord, err error) {
	if err := ctx.Err(); err != nil {
		return nil, err
	}
	if s.opts.MaxBytes <= 0 {
		return nil, ErrSnapshotDisabled
	}

	select {
	case s.slot <- struct{}{}:
		defer func() { <-s.slot }()
	case <-ctx.Done():
		return nil, ctx.Err()
	}

	dir, err := os.MkdirTemp(s.opts.TempDir, "metabox-cache-*")
	if err != nil {
		return nil, fmt.Errorf("make cache snapshot directory: %w", err)
	}
	defer func() { err = errors.Join(err, os.RemoveAll(dir)) }()

	snapshot := filepath.Join(dir, "cache.db")
	if err := s.copyLocked(ctx, path, snapshot); err != nil {
		return nil, err
	}

	return readRuleSetSnapshot(ctx, snapshot, cacheID, tags)
}

// ReadRuleSets reads metadata for the requested tags using default snapshot limits.
// Missing records are omitted. An unrecognized record is returned as unreadable.
func ReadRuleSets(ctx context.Context, path, cacheID string, tags []string) (map[string]RuleSetRecord, error) {
	return NewSnapshotter().ReadRuleSets(ctx, path, cacheID, tags)
}

func (s *Snapshotter) copyLocked(ctx context.Context, src, dst string) error {
	if err := ctx.Err(); err != nil {
		return err
	}

	var err error
	for range snapshotRetries {
		err = s.writeCacheSnapshot(ctx, src, dst)
		if !errors.Is(err, errSnapshotChanged) {
			break
		}
	}
	if err != nil {
		_ = os.Remove(dst)

		return err
	}

	if err := checkLength(dst); err != nil {
		_ = os.Remove(dst)

		return err
	}

	return nil
}

func (s *Snapshotter) writeCacheSnapshot(ctx context.Context, path, snapshot string) error {
	out, err := os.OpenFile(snapshot, os.O_WRONLY|os.O_CREATE|os.O_TRUNC, 0o600) //nolint:gosec // G304: private snapshot directory
	if err != nil {
		return fmt.Errorf("open cache snapshot: %w", err)
	}

	copyErr := copyCurrentCacheWithLimit(ctx, path, out, s.opts.MaxBytes, func(need int64) error {
		return s.checkHeadroom(filepath.Dir(snapshot), need)
	})
	closeErr := out.Close()
	if copyErr != nil {
		return copyErr
	}

	return closeErr
}

func (s *Snapshotter) checkHeadroom(dir string, copyBytes int64) error {
	if s.opts.TmpHeadroom > 0 {
		availTmp, err := s.tmpAvailable(dir)
		if err != nil {
			return fmt.Errorf("check temporary storage headroom: %w", err)
		}
		neededTmp := addCap(copyBytes, s.opts.TmpHeadroom)
		if availTmp < neededTmp {
			return fmt.Errorf("%w: temporary storage needs %d bytes, %d available", ErrInsufficientHeadroom, neededTmp, max(0, availTmp))
		}
	}

	if s.opts.MemoryHeadroom > 0 {
		availMem, supported, err := s.memAvailable()
		if err != nil {
			return fmt.Errorf("check available memory headroom: %w", err)
		}
		neededMem := addCap(copyBytes, s.opts.MemoryHeadroom)
		if supported && availMem < neededMem {
			return fmt.Errorf("%w: memory needs %d bytes, %d available", ErrInsufficientHeadroom, neededMem, max(0, availMem))
		}
	}

	return nil
}

func (s *Snapshotter) tmpAvailable(dir string) (int64, error) {
	if s.opts.TmpAvailable != nil {
		return s.opts.TmpAvailable(dir)
	}

	return device.FilesystemAvailable(dir)
}

func (s *Snapshotter) memAvailable() (int64, bool, error) {
	if s.opts.MemAvailable != nil {
		return s.opts.MemAvailable()
	}

	avail, err := device.MemAvailable(s.opts.ProcDir)
	if err == nil {
		return avail, true, nil
	}
	if runtime.GOOS != "linux" && (s.opts.ProcDir == "" || s.opts.ProcDir == "/proc") && errors.Is(err, fs.ErrNotExist) {
		return 0, false, nil
	}

	return 0, true, err
}

func addCap(a, b int64) int64 {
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

func copyCurrentCache(ctx context.Context, path string, out io.Writer) error {
	return copyCurrentCacheWithLimit(ctx, path, out, DefaultMaxSnapshotSize, nil)
}

func copyCurrentCacheWithLimit(
	ctx context.Context,
	path string,
	out io.Writer,
	maxBytes int64,
	beforeWrite func(copyBytes int64) error,
) error {
	if maxBytes <= 0 {
		return ErrSnapshotDisabled
	}

	f, err := os.Open(path) //nolint:gosec // G304: the applied config supplies the cache path
	if err != nil {
		return fmt.Errorf("open live cache: %w", err)
	}
	defer func() { _ = f.Close() }()

	info, err := f.Stat()
	if err != nil {
		return err
	}
	if !info.Mode().IsRegular() {
		return fmt.Errorf("%w: cache must be a regular file", ErrUnreadable)
	}

	before, copyLen, err := snapshotMeta(f, info.Size(), maxBytes)
	if err != nil {
		return err
	}
	if beforeWrite != nil {
		if err := beforeWrite(copyLen); err != nil {
			return err
		}
	}

	var offset int64
	var buf [64 << 10]byte
	for offset < copyLen {
		if err := ctx.Err(); err != nil {
			return err
		}
		chunk := buf[:min(int64(len(buf)), copyLen-offset)]
		if _, err := f.ReadAt(chunk, offset); err != nil {
			if errors.Is(err, io.EOF) {
				return errSnapshotChanged
			}
			return err
		}
		n, err := out.Write(chunk)
		if err != nil {
			return err
		}
		if n != len(chunk) {
			return io.ErrShortWrite
		}
		offset += int64(n)
	}

	current, err := os.Stat(path)
	if err != nil || !os.SameFile(info, current) || info.Size() != current.Size() {
		return errSnapshotChanged
	}
	after, afterLen, err := snapshotMeta(f, current.Size(), maxBytes)
	if err != nil || before != after || copyLen != afterLen {
		return errSnapshotChanged
	}

	return ctx.Err()
}

func snapshotMeta(f *os.File, fileSize, maxBytes int64) ([2][pageHeader + metaSize]byte, int64, error) {
	var pages [2][pageHeader + metaSize]byte
	first, firstOK := readMeta(f, 0)
	pageSize := int64(os.Getpagesize())
	if firstOK {
		pageSize = int64(first.pageSize)
	}
	if pageSize < pageHeader+metaSize || pageSize > maxMetaPageSize {
		return pages, 0, ErrUnreadable
	}
	for i := range pages {
		if _, err := f.ReadAt(pages[i][:], int64(i)*pageSize); err != nil {
			return pages, 0, fmt.Errorf("%w: read cache meta: %w", ErrUnreadable, err)
		}
	}

	second, secondOK := readMeta(f, pageSize)
	var newest meta
	switch {
	case firstOK && secondOK && second.txid > first.txid:
		newest = second
	case !firstOK && secondOK:
		if int64(second.pageSize) != pageSize {
			return pages, 0, ErrUnreadable
		}
		newest = second
	case firstOK:
		newest = first
	default:
		return pages, 0, ErrUnreadable
	}

	if newest.pgid < 2 || int64(newest.pageSize) < pageHeader+metaSize || int64(newest.pageSize) > maxMetaPageSize {
		return pages, 0, ErrUnreadable
	}
	if newest.pgid > uint64(math.MaxInt64)/uint64(newest.pageSize) {
		return pages, 0, ErrUnreadable
	}
	need := int64(newest.pgid) * int64(newest.pageSize) //nolint:gosec // G115: overflow checked above
	if fileSize < need {
		return pages, 0, fmt.Errorf("%w: cache has %d bytes, meta needs %d", ErrUnreadable, fileSize, need)
	}
	if need > maxBytes {
		return pages, 0, fmt.Errorf("%w: committed cache size %d exceeds %d bytes", ErrUnreadable, need, maxBytes)
	}

	return pages, need, nil
}

func readRuleSetSnapshot(ctx context.Context, path, cacheID string, tags []string) (_ map[string]RuleSetRecord, err error) {
	defer debug.SetPanicOnFault(debug.SetPanicOnFault(true))
	defer func() {
		if fault := recover(); fault != nil {
			err = fmt.Errorf("%w: invalid snapshot pages: %v", ErrUnreadable, fault)
		}
	}()

	db, err := bolt.Open(path, 0o600, &bolt.Options{ReadOnly: true})
	if err != nil {
		return nil, fmt.Errorf("open cache snapshot: %w", err)
	}
	defer func() { err = errors.Join(err, db.Close()) }()

	records := make(map[string]RuleSetRecord, len(tags))
	err = db.View(func(tx *bolt.Tx) error {
		b := subscriptions(tx, cacheID)
		if b == nil {
			return nil
		}
		for _, tag := range tags {
			if err := ctx.Err(); err != nil {
				return err
			}
			if value := b.Get([]byte(tag)); value != nil {
				records[tag] = decodeRuleSetRecord(value)
			}
		}
		return nil
	})
	return records, err
}

func decodeRuleSetRecord(value []byte) RuleSetRecord {
	unreadable := RuleSetRecord{Unreadable: true}
	if len(value) == 0 || (value[0] != 1 && value[0] != 2) {
		return unreadable
	}
	version := value[0]
	value = value[1:]
	content, rest, ok := savedBinaryField(value)
	if !ok || len(rest) < 8 {
		return unreadable
	}
	prefix := bytes.TrimLeft(bytes.TrimPrefix(content, []byte{0xef, 0xbb, 0xbf}), " \t\r\n")
	if !bytes.HasPrefix(prefix, []byte("SRS")) && !bytes.HasPrefix(prefix, []byte("{")) {
		return unreadable
	}
	result := RuleSetRecord{
		Size:      int64(len(content)),
		CheckedAt: time.Unix(int64(binary.BigEndian.Uint64(rest[:8])), 0), //nolint:gosec // G115: the stored timestamp is signed
	}
	_, rest, ok = savedBinaryField(rest[8:])
	if !ok {
		return unreadable
	}
	if version == 2 {
		var hash []byte
		hash, rest, ok = savedBinaryField(rest)
		if !ok || (len(hash) != 0 && len(hash) != sha256.Size) {
			return unreadable
		}
		result.URLHash = bytes.Clone(hash)
	}
	if len(rest) != 0 {
		return unreadable
	}
	return result
}

func savedBinaryField(data []byte) (field, rest []byte, ok bool) {
	length, width := binary.Uvarint(data)
	if width <= 0 {
		return nil, nil, false
	}
	if length > uint64(len(data)-width) { //nolint:gosec // G115: Uvarint consumes at most len(data) bytes
		return nil, nil, false
	}
	end := width + int(length) //nolint:gosec // G115: the checked length fits in the remaining slice
	return data[width:end], data[end:], true
}
