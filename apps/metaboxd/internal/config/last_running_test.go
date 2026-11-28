package config_test

import (
	"os"
	"path/filepath"
	"strings"
	"testing"
	"time"

	"metabox/internal/config"
)

func TestLastRunningSumSurvivesRestartAndWritesOnlyChanges(t *testing.T) {
	store, cfgDir := newStore(t)
	stateDir := filepath.Dir(store.StatePath())
	file := filepath.Join(stateDir, "last-running.json")
	ctx := t.Context()
	first := config.Sum([]byte("first"))
	second := config.Sum([]byte("second"))
	notice := config.Recovery{Tag: "home", Reason: "cannot restore saved node", At: time.Unix(123, 0).UTC()}

	if got, err := store.LastRunningSum(ctx); err != nil || got != "" {
		t.Fatalf("missing state: got %q, %v", got, err)
	}
	if err := store.RecordRecovery(ctx, notice); err != nil {
		t.Fatal(err)
	}
	requireRecovery(t, store, notice)

	if got, err := store.LastRunningSum(ctx); err != nil || got != "" {
		t.Fatalf("before the first confirmation: got %q, %v", got, err)
	}
	if err := store.RecordLastRunningSum(ctx, first); err != nil {
		t.Fatal(err)
	}
	initial, err := os.Stat(file)
	if err != nil {
		t.Fatal(err)
	}
	if mode := initial.Mode().Perm(); mode != 0o600 {
		t.Errorf("state mode: %o, want 600", mode)
	}

	restarted, err := config.NewStore(cfgDir, configName, stateDir)
	if err != nil {
		t.Fatal(err)
	}
	if got, err := restarted.LastRunningSum(ctx); err != nil || got != first {
		t.Fatalf("after restart: got %q, %v, want %q", got, err, first)
	}
	requireRecovery(t, restarted, notice)
	if err := restarted.RecordLastRunningSum(ctx, first); err != nil {
		t.Fatal(err)
	}
	repeated, err := os.Stat(file)
	if err != nil {
		t.Fatal(err)
	}
	if !os.SameFile(initial, repeated) {
		t.Fatal("confirming the same sum replaced the state file")
	}
	if err := restarted.RecordLastRunningSum(ctx, second); err != nil {
		t.Fatal(err)
	}
	if got, err := restarted.LastRunningSum(ctx); err != nil || got != second {
		t.Errorf("changed sum: got %q, %v, want %q", got, err, second)
	}
	requireRecovery(t, restarted, notice)
}

func TestLastRunningSumReplacesBrokenState(t *testing.T) {
	sum := config.Sum([]byte("running"))
	for _, invalid := range []string{`{"sum":`, `{"sum":"truncated"}`, `{"sum":"` + strings.ToUpper(sum) + `"}`} {
		store, _ := newStore(t)
		writeConfig(t, filepath.Dir(store.StatePath()), "last-running.json", []byte(invalid), 0o600)
		ctx := t.Context()

		if got, err := store.LastRunningSum(ctx); err != nil || got != "" {
			t.Fatalf("broken state %s: got %q, %v", invalid, got, err)
		}
		if err := store.RecordLastRunningSum(ctx, sum); err != nil {
			t.Fatal(err)
		}
		if got, err := store.LastRunningSum(ctx); err != nil || got != sum {
			t.Errorf("replaced state: got %q, %v, want %q", got, err, sum)
		}
	}
}

func TestRecoveryUpdatesAndDismissalKeepLegacySum(t *testing.T) {
	store, cfgDir := newStore(t)
	stateDir := filepath.Dir(store.StatePath())
	sum := config.Sum([]byte("running"))
	writeConfig(t, stateDir, "last-running.json", []byte(`{"sum":"`+sum+`"}`), 0o600)
	ctx := t.Context()

	if notice, err := store.Recovery(ctx); err != nil || notice != nil {
		t.Fatalf("legacy notice: got %+v, %v", notice, err)
	}
	for _, notice := range []config.Recovery{
		{Tag: "first", Reason: "invalid node", At: time.Unix(100, 0).UTC()},
		{Tag: "second", Reason: "invalid transport", At: time.Unix(200, 0).UTC()},
	} {
		if err := store.RecordRecovery(ctx, notice); err != nil {
			t.Fatal(err)
		}
		requireRecovery(t, store, notice)
		if got, err := store.LastRunningSum(ctx); err != nil || got != sum {
			t.Fatalf("after recovery of %q: got sum %q, %v, want %q", notice.Tag, got, err, sum)
		}
	}
	if err := store.DismissRecovery(ctx); err != nil {
		t.Fatal(err)
	}

	restarted, err := config.NewStore(cfgDir, configName, stateDir)
	if err != nil {
		t.Fatal(err)
	}
	if got, err := restarted.Recovery(ctx); err != nil || got != nil {
		t.Errorf("dismissed notice after restart: got %+v, %v", got, err)
	}
	if got, err := restarted.LastRunningSum(ctx); err != nil || got != sum {
		t.Errorf("after dismissal and restart: got sum %q, %v, want %q", got, err, sum)
	}
}

func TestLastRunningFieldsSurviveCorruptionIndependently(t *testing.T) {
	sum := config.Sum([]byte("confirmed"))
	notice := config.Recovery{Tag: "sub", Reason: "invalid node", At: time.Unix(0, 0).UTC()}

	t.Run("invalid recovery keeps the confirmed sum", func(t *testing.T) {
		store, _ := newStore(t)
		ctx := t.Context()
		dir := filepath.Dir(store.StatePath())
		path := filepath.Join(dir, "last-running.json")

		for _, broken := range []string{
			`{"tag":"sub","reason":"invalid node","at":"not a timestamp"}`,
			`{"tag":"sub","reason":"invalid node","at":42}`,
			`{}`,
		} {
			writeConfig(t, dir, "last-running.json", []byte(`{"sum":"`+sum+`","recovery":`+broken+`}`), 0o600)
			if got, err := store.Recovery(ctx); err != nil || got != nil {
				t.Fatalf("invalid recovery %s: got %+v, %v", broken, got, err)
			}
			initial, err := os.Stat(path)
			if err != nil {
				t.Fatal(err)
			}
			if err := store.RecordLastRunningSum(ctx, sum); err != nil {
				t.Fatal(err)
			}
			after, err := os.Stat(path)
			if err != nil {
				t.Fatal(err)
			}
			if !os.SameFile(initial, after) {
				t.Fatal("confirming the same sum with a broken notice replaced the file")
			}
			if err := store.RecordRecovery(ctx, notice); err != nil {
				t.Fatal(err)
			}
			requireRecovery(t, store, notice)
			if got, err := store.LastRunningSum(ctx); err != nil || got != sum {
				t.Fatalf("replacing broken notice: got sum %q, %v, want %q", got, err, sum)
			}
		}
	})

	t.Run("invalid sum keeps the recovery", func(t *testing.T) {
		store, _ := newStore(t)
		ctx := t.Context()
		data := []byte(`{"sum":42,"recovery":{"tag":"sub","reason":"invalid node","at":"1970-01-01T00:00:00Z"}}`)
		writeConfig(t, filepath.Dir(store.StatePath()), "last-running.json", data, 0o600)
		if got, err := store.LastRunningSum(ctx); err != nil || got != "" {
			t.Fatalf("invalid sum: got %q, %v", got, err)
		}
		requireRecovery(t, store, notice)
		if err := store.RecordLastRunningSum(ctx, sum); err != nil {
			t.Fatal(err)
		}
		requireRecovery(t, store, notice)
	})
}

func requireRecovery(t *testing.T, store *config.Store, want config.Recovery) {
	t.Helper()
	if got, err := store.Recovery(t.Context()); err != nil || got == nil || *got != want {
		t.Fatalf("recovery: got %+v, %v, want %+v", got, err, want)
	}
}
