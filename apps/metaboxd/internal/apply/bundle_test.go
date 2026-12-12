package apply_test

import (
	"context"
	"errors"
	"io"
	"log/slog"
	"testing"

	"metabox/internal/apply"
)

func TestStartRejectsDiagnosticBundleBeforeCheckOrWrite(t *testing.T) {
	rec := &recorder{}
	store := &fakeStore{rec: rec}
	svc := &fakeService{rec: rec}
	health := &fakeHealth{rec: rec}

	mgr := apply.New(store, svc, health, nil, slog.New(slog.NewTextHandler(io.Discard, nil)), apply.Options{
		Window:       window,
		ClashPort:    clashPort,
		CycleTimeout: cycleTimeout,
		ConfigDir:    configDir,
		ConfigName:   configName,
	})
	defer mgr.Close()

	bundle := []byte(`{"kind":"metabox.diagnostic-bundle","bundle_version":1,"restorable":false}`)

	_, err := mgr.Start(context.Background(), bundle, apply.Lists{}, "", "")
	if !errors.Is(err, apply.ErrDiagnosticBundle) {
		t.Fatalf("Start(bundle) error = %v, want %v", err, apply.ErrDiagnosticBundle)
	}

	if calls := rec.snapshot(); len(calls) != 0 {
		t.Fatalf("Start(bundle) invoked side effects before rejection: %v", calls)
	}
}
