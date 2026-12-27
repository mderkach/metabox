package ruleset

import (
	"context"
	"crypto/sha256"
	"errors"
	"os"
	"path/filepath"
	"testing"
	"time"

	"metabox/internal/cachefile"
	"metabox/internal/contract"
)

type cachedConfig []byte

func (c *cachedConfig) Read(context.Context) ([]byte, error) { return *c, nil }

func TestCachedRuleSetsStates(t *testing.T) {
	path := filepath.Join(t.TempDir(), "cache.db")
	config := cachedConfig(`{"route":{"rule_set":[{"type":"remote","tag":"one","url":"https://example.test/{tag}"}]}}`)
	reader := NewCachedReader(&config, func(context.Context, string) string { return path })

	assertState := func(want contract.CachedRuleSetState) contract.CachedRuleSet {
		t.Helper()
		got, err := reader.Read(t.Context())
		if err != nil || len(got) != 1 || got[0].State != want {
			t.Fatalf("cached sets = %+v, %v; want %q", got, err, want)
		}
		return got[0]
	}
	assertState(contract.CachedRuleSetStateMemoryOnly)
	config = cachedConfig(`{"experimental":{"cache_file":{"enabled":true}},"route":{"rule_set":[{"type":"remote","tag":"one","url":"https://example.test/{tag}"}]}}`)
	assertState(contract.CachedRuleSetStateNotDownloaded)
	if err := os.WriteFile(path, []byte("cache"), 0o600); err != nil {
		t.Fatal(err)
	}
	reader.readRecords = func(context.Context, string, string, []string) (map[string]cachefile.RuleSetRecord, error) {
		return nil, errors.New("unavailable")
	}
	assertState(contract.CachedRuleSetStateCacheUnavailable)
	reader.readRecords = func(context.Context, string, string, []string) (map[string]cachefile.RuleSetRecord, error) {
		return map[string]cachefile.RuleSetRecord{"one": {Unreadable: true}}, nil
	}
	assertState(contract.CachedRuleSetStateUnreadable)
}

func TestCachedRuleSetsReusesStableSnapshotAndChecksAddress(t *testing.T) {
	path := filepath.Join(t.TempDir(), "cache.db")
	if err := os.WriteFile(path, []byte("cache"), 0o600); err != nil {
		t.Fatal(err)
	}
	config := cachedConfig(`{"experimental":{"cache_file":{"enabled":true}},"route":{"rule_set":[{"type":"remote","tag":"one","url":"https://example.test/{tag}"}]}}`)
	reader := NewCachedReader(&config, func(context.Context, string) string { return path })
	hash := sha256.Sum256([]byte("https://example.test/one"))
	var calls int
	reader.readRecords = func(context.Context, string, string, []string) (map[string]cachefile.RuleSetRecord, error) {
		calls++
		return map[string]cachefile.RuleSetRecord{"one": {
			CheckedAt: time.Unix(100, 0), Size: 32, URLHash: hash[:],
		}}, nil
	}
	for range 2 {
		got, err := reader.Read(t.Context())
		if err != nil || len(got) != 1 || got[0].OtherAddress || got[0].Size == nil || *got[0].Size != 32 ||
			got[0].CheckedAt == nil || *got[0].CheckedAt != 100 {
			t.Fatalf("cached sets = %+v, %v; want original metadata", got, err)
		}
	}
	if calls != 1 {
		t.Errorf("copied %d times; want one copy for two reads", calls)
	}
	config = cachedConfig(`{"experimental":{"cache_file":{"enabled":true}},"route":{"rule_set":[{"type":"remote","tag":"one","url":"https://mirror.test/one"}]}}`)
	got, err := reader.Read(t.Context())
	if err != nil || len(got) != 1 || !got[0].OtherAddress || calls != 2 {
		t.Fatalf("cached sets = %+v, %v, calls = %d; want fresh read and address mismatch", got, err, calls)
	}
}

func TestCachedRuleSetsDegradesOnLowHeadroomAndRecoversWhenMemoryFrees(t *testing.T) {
	fixture, err := os.ReadFile("../cachefile/testdata/cache.db")
	if err != nil {
		t.Fatal(err)
	}
	path := filepath.Join(t.TempDir(), "cache.db")
	if err := os.WriteFile(path, fixture, 0o600); err != nil {
		t.Fatal(err)
	}

	availRAM := int64(8 << 20)
	snapshots := cachefile.NewSnapshotterWithOptions(cachefile.SnapshotterOptions{
		MaxBytes:       cachefile.DefaultMaxSnapshotSize,
		TmpHeadroom:    cachefile.DefaultTmpHeadroom,
		MemoryHeadroom: cachefile.DefaultMemoryHeadroom,
		TempDir:        t.TempDir(),
		MemAvailable:   func() (int64, bool, error) { return availRAM, true, nil },
		TmpAvailable:   func(string) (int64, error) { return 64 << 20, nil },
	})

	config := cachedConfig(`{"experimental":{"cache_file":{"enabled":true,"cache_id":"router"}},"route":{"rule_set":[{"type":"remote","tag":"geo-binary","url":"https://example.test/remote.srs"}]}}`)
	reader := NewCachedReader(&config, func(context.Context, string) string { return path }).WithSnapshotter(snapshots)

	degraded, err := reader.Read(t.Context())
	if err != nil || len(degraded) != 1 || degraded[0].State != contract.CachedRuleSetStateCacheUnavailable {
		t.Fatalf("under low RAM got (%+v, %v), want cache_unavailable without handler error", degraded, err)
	}

	availRAM = 128 << 20
	recovered, err := reader.Read(t.Context())
	if err != nil || len(recovered) != 1 || recovered[0].State != contract.CachedRuleSetStateCached || recovered[0].CheckedAt == nil {
		t.Fatalf("after RAM recovery got (%+v, %v), want cached metadata", recovered, err)
	}
}
