package config_test

import (
	"os"
	"path/filepath"
	"strings"
	"testing"

	"metabox/internal/config"
)

func TestLastRunningSumSurvivesRestartAndWritesOnlyChanges(t *testing.T) {
	store, cfgDir := newStore(t)
	stateDir := filepath.Dir(store.StatePath())
	file := filepath.Join(stateDir, "last-running.json")
	ctx := t.Context()
	first := config.Sum([]byte("first"))
	second := config.Sum([]byte("second"))

	if got, err := store.LastRunningSum(ctx); err != nil || got != "" {
		t.Fatalf("missing state: got %q, %v", got, err)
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
