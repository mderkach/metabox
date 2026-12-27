package cachefile

import (
	"bytes"
	"crypto/sha256"
	"encoding/binary"
	"fmt"
	"os"
	"path/filepath"
	"runtime"
	"testing"

	bolt "go.etcd.io/bbolt"
)

func buildLargeBenchCache(tb testing.TB, totalRuleSetBytes int) (string, []string) {
	tb.Helper()

	path := filepath.Join(tb.TempDir(), "cache.db")
	db, err := bolt.Open(path, 0o600, nil)
	if err != nil {
		tb.Fatal(err)
	}

	const ruleSetCount = 12
	tags := make([]string, ruleSetCount)
	perSet := max(1024, totalRuleSetBytes/ruleSetCount)
	payload := append([]byte("SRS"), bytes.Repeat([]byte{0x5a}, perSet-3)...)
	hash := sha256.Sum256([]byte("https://example.test/remote.srs"))

	frame := binary.AppendUvarint([]byte{2}, uint64(len(payload)))
	frame = append(frame, payload...)
	frame = binary.BigEndian.AppendUint64(frame, 1_700_000_000)
	frame = binary.AppendUvarint(frame, uint64(len(`"etag"`)))
	frame = append(frame, `"etag"`...)
	frame = binary.AppendUvarint(frame, uint64(len(hash)))
	frame = append(frame, hash[:]...)

	if err := db.Update(func(tx *bolt.Tx) error {
		b, err := tx.CreateBucketIfNotExists(bucket)
		if err != nil {
			return err
		}
		for i := range ruleSetCount {
			tag := fmt.Sprintf("geosite-%02d", i)
			tags[i] = tag
			if err := b.Put([]byte(tag), frame); err != nil {
				return err
			}
		}
		return nil
	}); err != nil {
		_ = db.Close()
		tb.Fatal(err)
	}
	if err := db.Close(); err != nil {
		tb.Fatal(err)
	}

	return path, tags
}

// BenchmarkReadRuleSets16MiB measures the temporary copy and bbolt read of a 16 MiB cache file.
func BenchmarkReadRuleSets16MiB(b *testing.B) {
	path, tags := buildLargeBenchCache(b, 16<<20)
	info, err := os.Stat(path)
	if err != nil {
		b.Fatal(err)
	}

	var snapshotBytes int64
	snapDir := b.TempDir()
	snapshotPath := filepath.Join(snapDir, "cache.db")
	if err := NewSnapshotter().Copy(b.Context(), path, snapshotPath); err != nil {
		b.Fatal(err)
	}
	if snapInfo, err := os.Stat(snapshotPath); err != nil {
		b.Fatal(err)
	} else {
		snapshotBytes = snapInfo.Size()
	}
	_ = os.Remove(snapshotPath)

	runtime.GC()
	var before runtime.MemStats
	runtime.ReadMemStats(&before)

	b.ReportAllocs()
	b.SetBytes(snapshotBytes)

	for b.Loop() {
		got, err := ReadRuleSets(b.Context(), path, "", tags)
		if err != nil || len(got) != len(tags) {
			b.Fatalf("ReadRuleSets = %d, %v", len(got), err)
		}
	}

	runtime.GC()
	var after runtime.MemStats
	runtime.ReadMemStats(&after)
	b.ReportMetric(float64(info.Size())/(1<<20), "live-file-MiB")
	b.ReportMetric(float64(snapshotBytes)/(1<<20), "tmpfs-MiB/op")
	b.ReportMetric(float64(after.HeapAlloc)/(1<<10), "live-heap-KiB")
}
