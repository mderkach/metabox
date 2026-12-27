package cachefile

import (
	"bytes"
	"crypto/sha256"
	"encoding/binary"
	"errors"
	"io"
	"os"
	"path/filepath"
	"testing"
	"time"

	bolt "go.etcd.io/bbolt"
)

func TestReadRuleSetsWhileLiveCacheIsLocked(t *testing.T) {
	data, err := os.ReadFile("testdata/cache.db")
	if err != nil {
		t.Fatal(err)
	}
	path := filepath.Join(t.TempDir(), "cache.db")
	if err := os.WriteFile(path, data, 0o600); err != nil {
		t.Fatal(err)
	}
	holder, err := bolt.Open(path, 0o600, nil)
	if err != nil {
		t.Fatal(err)
	}
	defer func() { _ = holder.Close() }()
	tmp := t.TempDir()
	t.Setenv("TMPDIR", tmp)

	tags := []string{"geo-binary", "geo-source", "sub", "missing"}
	got, err := ReadRuleSets(t.Context(), path, "router", tags)
	if err != nil {
		t.Fatal(err)
	}
	hash := sha256.Sum256([]byte("https://example.test/remote.srs"))
	for _, tag := range tags[:2] {
		record := got[tag]
		if record.Unreadable || record.Size == 0 || record.CheckedAt.Unix() != 100 || !bytes.Equal(record.URLHash, hash[:]) {
			t.Errorf("record %q: %+v", tag, record)
		}
	}
	if _, found := got["missing"]; found {
		t.Error("missing tag has a record")
	}
	after, err := os.ReadFile(path)
	if err != nil || !bytes.Equal(data, after) {
		t.Fatalf("live cache changed: %v", err)
	}
	left, err := os.ReadDir(tmp)
	if err != nil || len(left) != 0 {
		t.Fatalf("snapshot files left: %v, error %v", left, err)
	}
}

type commitOnWrite struct {
	writer io.Writer
	commit func() error
}

func (w *commitOnWrite) Write(p []byte) (int, error) {
	n, err := w.writer.Write(p)
	if err != nil || w.commit == nil {
		return n, err
	}
	err = w.commit()
	w.commit = nil
	return n, err
}

func TestCacheCopyRejectsCommitBetweenMetaReads(t *testing.T) {
	path := filepath.Join(t.TempDir(), "cache.db")
	db, err := bolt.Open(path, 0o600, nil)
	if err != nil {
		t.Fatal(err)
	}
	defer func() { _ = db.Close() }()
	out := &commitOnWrite{
		writer: io.Discard,
		commit: func() error {
			return db.Update(func(tx *bolt.Tx) error {
				_, err := tx.CreateBucket([]byte("commit"))
				return err
			})
		},
	}
	if err := copyCurrentCache(t.Context(), path, out); !errors.Is(err, errSnapshotChanged) {
		t.Fatalf("copy result = %v; want metadata change", err)
	}
	if err := copyCurrentCache(t.Context(), path, io.Discard); err != nil {
		t.Fatalf("copy after commit: %v", err)
	}
}

func TestReadRuleSetMetadataRejectsShareLink(t *testing.T) {
	for _, tc := range []struct {
		name       string
		content    string
		unreadable bool
	}{
		{"source with BOM", "\xef\xbb\xbf  {\"version\":3}", false},
		{"subscription", "vless://server", true},
	} {
		t.Run(tc.name, func(t *testing.T) {
			value := binary.AppendUvarint([]byte{1}, uint64(len(tc.content)))
			value = append(value, tc.content...)
			value = binary.BigEndian.AppendUint64(value, 100)
			value = append(value, 0)
			got := decodeRuleSetRecord(value)
			if got.Unreadable != tc.unreadable {
				t.Errorf("unreadable = %v, want %v", got.Unreadable, tc.unreadable)
			}
			if !tc.unreadable && (got.Size != int64(len(tc.content)) || !got.CheckedAt.Equal(time.Unix(100, 0)) || len(got.URLHash) != 0) {
				t.Errorf("version 1 record = %+v", got)
			}
		})
	}
}

func TestRuleSetSnapshotLimitsCacheSize(t *testing.T) {
	path := filepath.Join(t.TempDir(), "cache.db")
	if err := os.WriteFile(path, nil, 0o600); err != nil {
		t.Fatal(err)
	}
	if err := os.Truncate(path, maxSnapshotSize+1); err != nil {
		t.Fatal(err)
	}
	_, err := ReadRuleSets(t.Context(), path, "", []string{"geo"})
	if !errors.Is(err, ErrUnreadable) {
		t.Errorf("oversize cache: %v, want unreadable", err)
	}
}

func TestSnapshotterCopyOpensReadWriteWhileLiveCacheIsLocked(t *testing.T) {
	data, err := os.ReadFile("testdata/cache.db")
	if err != nil {
		t.Fatal(err)
	}

	livePath := filepath.Join(t.TempDir(), "cache.db")
	if err := os.WriteFile(livePath, data, 0o600); err != nil {
		t.Fatal(err)
	}

	holder, err := bolt.Open(livePath, 0o600, nil)
	if err != nil {
		t.Fatal(err)
	}
	defer func() { _ = holder.Close() }()

	stagedPath := filepath.Join(t.TempDir(), "staged-cache.db")
	if err := NewSnapshotter().Copy(t.Context(), livePath, stagedPath); err != nil {
		t.Fatalf("Snapshotter.Copy: %v", err)
	}

	// `sing-box tools connect` opens experimental.cache_file in read-write mode during PreStart.
	rw, err := bolt.Open(stagedPath, 0o600, &bolt.Options{Timeout: 500 * time.Millisecond})
	if err != nil {
		t.Fatalf("open staged cache read-write while live cache is locked: %v", err)
	}
	_ = rw.Close()
}

func TestSnapshotterCopiesOnlyCommittedPagesAndEnforcesLimitsAndHeadroom(t *testing.T) {
	data, err := os.ReadFile("testdata/cache.db")
	if err != nil {
		t.Fatal(err)
	}

	dir := t.TempDir()
	livePath := filepath.Join(dir, "cache.db")
	if err := os.WriteFile(livePath, data, 0o600); err != nil {
		t.Fatal(err)
	}
	// Simulate bbolt's preallocated trailing file slack beyond newest.pgid * pageSize.
	const bloatedSize = 4 << 20
	if err := os.Truncate(livePath, bloatedSize); err != nil {
		t.Fatal(err)
	}

	tmpDir := t.TempDir()
	snap := NewSnapshotterWithOptions(SnapshotterOptions{
		MaxBytes:       1 << 20,
		TmpHeadroom:    DefaultTmpHeadroom,
		MemoryHeadroom: DefaultMemoryHeadroom,
		TempDir:        tmpDir,
		MemAvailable:   func() (int64, bool, error) { return 128 << 20, true, nil },
		TmpAvailable:   func(string) (int64, error) { return 64 << 20, nil },
	})

	staged := filepath.Join(t.TempDir(), "trimmed.db")
	if err := snap.Copy(t.Context(), livePath, staged); err != nil {
		t.Fatalf("Copy with bloated preallocated tail: %v", err)
	}
	stagedInfo, err := os.Stat(staged)
	if err != nil {
		t.Fatal(err)
	}
	if stagedInfo.Size() <= 0 || stagedInfo.Size() >= 1<<20 {
		t.Fatalf("staged size = %d, want committed extent below 1 MiB (live file was %d)", stagedInfo.Size(), bloatedSize)
	}

	records, err := snap.ReadRuleSets(t.Context(), livePath, "router", []string{"geo-binary", "geo-source"})
	if err != nil || len(records) != 2 {
		t.Fatalf("ReadRuleSets on trimmed snapshot = %+v, %v", records, err)
	}

	t.Run("committed pages above MaxBytes refused", func(t *testing.T) {
		tinyLimit := NewSnapshotterWithOptions(SnapshotterOptions{
			MaxBytes: stagedInfo.Size() - 1,
			TempDir:  tmpDir,
		})
		if _, err := tinyLimit.ReadRuleSets(t.Context(), livePath, "router", []string{"geo-binary"}); !errors.Is(err, ErrUnreadable) {
			t.Errorf("oversize committed cache = %v, want ErrUnreadable", err)
		}
	})

	t.Run("zero limit disables snapshots", func(t *testing.T) {
		disabled := NewSnapshotterWithOptions(SnapshotterOptions{MaxBytes: 0, TempDir: tmpDir})
		if _, err := disabled.ReadRuleSets(t.Context(), livePath, "router", []string{"geo-binary"}); !errors.Is(err, ErrSnapshotDisabled) {
			t.Errorf("disabled ReadRuleSets = %v, want ErrSnapshotDisabled", err)
		}
		if err := disabled.Copy(t.Context(), livePath, filepath.Join(t.TempDir(), "none.db")); !errors.Is(err, ErrSnapshotDisabled) {
			t.Errorf("disabled Copy = %v, want ErrSnapshotDisabled", err)
		}
	})

	t.Run("low MemAvailable refuses before copying", func(t *testing.T) {
		lowRAM := NewSnapshotterWithOptions(SnapshotterOptions{
			MaxBytes:       DefaultMaxSnapshotSize,
			MemoryHeadroom: 32 << 20,
			TempDir:        tmpDir,
			MemAvailable:   func() (int64, bool, error) { return 16 << 20, true, nil },
			TmpAvailable:   func(string) (int64, error) { return 64 << 20, nil },
		})
		if _, err := lowRAM.ReadRuleSets(t.Context(), livePath, "router", []string{"geo-binary"}); !errors.Is(err, ErrInsufficientHeadroom) {
			t.Errorf("low MemAvailable = %v, want ErrInsufficientHeadroom", err)
		}
	})

	t.Run("low /tmp space refuses before copying", func(t *testing.T) {
		lowTmp := NewSnapshotterWithOptions(SnapshotterOptions{
			MaxBytes:       DefaultMaxSnapshotSize,
			TmpHeadroom:    16 << 20,
			MemoryHeadroom: 32 << 20,
			TempDir:        tmpDir,
			MemAvailable:   func() (int64, bool, error) { return 128 << 20, true, nil },
			TmpAvailable:   func(string) (int64, error) { return 8 << 20, nil },
		})
		if _, err := lowTmp.ReadRuleSets(t.Context(), livePath, "router", []string{"geo-binary"}); !errors.Is(err, ErrInsufficientHeadroom) {
			t.Errorf("low /tmp space = %v, want ErrInsufficientHeadroom", err)
		}
	})

	left, err := os.ReadDir(tmpDir)
	if err != nil || len(left) != 0 {
		t.Fatalf("leftover files in tmpDir: %v, err=%v", left, err)
	}
}
