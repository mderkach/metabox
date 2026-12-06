package dataplane_test

import (
	"context"
	"errors"
	"os"
	"os/exec"
	"testing"

	"metabox/internal/dataplane"
)

func TestUCIReadAvailability(t *testing.T) {
	for _, tt := range []struct {
		name        string
		path        string
		reply       reply
		unavailable bool
		wantError   bool
	}{
		{"missing executable", testUCI, reply{err: &os.PathError{Op: "fork/exec", Path: testUCI, Err: os.ErrNotExist}}, true, true},
		{"executable not in path", "uci", reply{err: &exec.Error{Name: "uci", Err: exec.ErrNotFound}}, true, true},
		{"empty executable path", "", reply{}, true, true},
		{"permission denied is retryable", testUCI, reply{err: os.ErrPermission}, false, true},
		{"command failure is retryable", testUCI, reply{err: errors.New("temporary read failure")}, false, true},
		{"unexpected exit is retryable", testUCI, reply{code: 2}, false, true},
		{"missing config retains defaults", testUCI, reply{code: 1}, false, false},
		{"missing section retains defaults", testUCI, reply{stdout: "metabox.main=metabox\n"}, false, false},
	} {
		t.Run(tt.name, func(t *testing.T) {
			runner := &fakeRunner{replies: map[string]reply{tt.path: tt.reply}}
			reader := dataplane.New(runner.run, dataplane.Options{UCI: tt.path})
			_, modelErr := reader.Model(t.Context())
			_, snapshotErr := reader.Snapshot(t.Context())
			for name, err := range map[string]error{"model": modelErr, "snapshot": snapshotErr} {
				if (err != nil) != tt.wantError || errors.Is(err, dataplane.ErrUnavailable) != tt.unavailable {
					t.Errorf("%s error %v, want error %v, unavailable %v", name, err, tt.wantError, tt.unavailable)
				}
			}
			if tt.path == "" && len(runner.calls) != 0 {
				t.Errorf("empty path invoked command: %v", runner.calls)
			}
		})
	}
}

func TestUCIReadCancellation(t *testing.T) {
	for _, read := range []string{"model", "snapshot"} {
		for _, before := range []bool{true, false} {
			ctx, cancel := context.WithCancel(t.Context())
			t.Cleanup(cancel)
			if before {
				cancel()
			}
			reader := dataplane.New(func(context.Context, string, ...string) (string, int, error) {
				if before {
					t.Error("command started for cancelled context")
				}
				cancel()
				return "", 1, os.ErrNotExist
			}, dataplane.Options{UCI: testUCI})
			var err error
			if read == "model" {
				_, err = reader.Model(ctx)
			} else {
				_, err = reader.Snapshot(ctx)
			}
			if !errors.Is(err, context.Canceled) || errors.Is(err, dataplane.ErrUnavailable) {
				t.Errorf("%s before=%v error %v, want cancellation, not unavailable", read, before, err)
			}
		}
	}
}
