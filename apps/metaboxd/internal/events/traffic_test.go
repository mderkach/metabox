package events_test

import (
	"context"
	"errors"
	"io"
	"log/slog"
	"net/http"
	"net/http/httptest"
	"os"
	"path/filepath"
	"slices"
	"strings"
	"testing"
	"time"

	"metabox/internal/clashapi"
	"metabox/internal/config"
	"metabox/internal/events"
	"metabox/internal/singbox"
)

type observedTrafficRun struct {
	revision singbox.RevisionIdentity
	socket   string
}

func trafficStream(t *testing.T, frames string, observe func() observedTrafficRun, save func(context.Context, string) error) events.TrafficStream {
	t.Helper()

	server := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		if r.URL.Path != "/traffic" {
			http.NotFound(w, r)
			return
		}
		_, _ = io.WriteString(w, frames)
	}))
	t.Cleanup(server.Close)
	settings := clashapi.Settings{Address: server.Listener.Addr().String()}
	resolve := func(context.Context) (clashapi.Settings, error) { return settings, nil }
	source := events.NewClashSource(events.ClashSettings(resolve), nil, nil, time.Second)
	var run observedTrafficRun

	return events.NewTrafficStream(source, resolve, func(context.Context) (singbox.RevisionIdentity, error) {
		run = observe()
		return run.revision, nil
	}, func(_ context.Context, pid, port int) string {
		if pid != run.revision.PID || port != settings.LocalPort() {
			t.Fatalf("listener probe for pid %d, port %d", pid, port)
		}
		return run.socket
	}, save, slog.New(slog.NewTextHandler(io.Discard, nil)))
}

func trafficStore(t *testing.T) *config.Store {
	t.Helper()

	store, err := config.NewStore(t.TempDir(), "config.json", t.TempDir())
	if err != nil {
		t.Fatal(err)
	}
	return store
}

func TestTrafficConfirmsFirstValidSamplePerRun(t *testing.T) {
	store := trafficStore(t)
	run := observedTrafficRun{singbox.RevisionIdentity{PID: 100, Start: 1, SHA256: config.Sum([]byte("A"))}, "socket-a"}
	var saved []string
	stream := trafficStream(t, "{}\n{\"up\":0,\"down\":0}\n{\"up\":2,\"down\":3}\n",
		func() observedTrafficRun { return run },
		func(ctx context.Context, sum string) error {
			saved = append(saved, sum)
			return store.RecordLastRunningSum(ctx, sum)
		})

	connect := func() {
		t.Helper()
		var rates [][2]int64
		confirmations := len(saved)
		err := stream(t.Context(), func(up, down int64) {
			if len(rates) == 1 && len(saved) != confirmations+1 {
				t.Fatal("first valid sample did not confirm the run")
			}
			rates = append(rates, [2]int64{up, down})
		})
		if !errors.Is(err, io.EOF) || !slices.Equal(rates, [][2]int64{{0, 0}, {2, 3}}) {
			t.Fatalf("traffic samples %v, disconnect %v", rates, err)
		}
		if got, err := store.LastRunningSum(t.Context()); err != nil || got != run.revision.SHA256 {
			t.Fatalf("persisted sum %q, %v, want %q", got, err, run.revision.SHA256)
		}
	}

	connect()
	path := filepath.Join(filepath.Dir(store.StatePath()), "last-running.json")
	first, err := os.Stat(path)
	if err != nil {
		t.Fatal(err)
	}
	run.revision.Start++
	connect()
	repeated, err := os.Stat(path)
	if err != nil || !os.SameFile(first, repeated) {
		t.Fatalf("another run with the same sum replaced its state: %v", err)
	}
	sumA := run.revision.SHA256
	run.revision.Start++
	run.revision.SHA256 = config.Sum([]byte("B"))
	connect()
	if want := []string{sumA, sumA, run.revision.SHA256}; !slices.Equal(saved, want) {
		t.Errorf("confirmations %v, want %v", saved, want)
	}
}

func TestTrafficDisconnectBeforeSampleKeepsLastRunningSum(t *testing.T) {
	store := trafficStore(t)
	previous := config.Sum([]byte("previous"))
	if err := store.RecordLastRunningSum(t.Context(), previous); err != nil {
		t.Fatal(err)
	}
	run := observedTrafficRun{singbox.RevisionIdentity{PID: 100, Start: 2, SHA256: config.Sum([]byte("current"))}, "socket-b"}
	for _, frames := range []string{"", "bad\n{}\n{\"down\":0}\n{\"up\":null,\"down\":0}\n{\"up\":0,\"down\":-1}\n"} {
		stream := trafficStream(t, frames, func() observedTrafficRun { return run }, store.RecordLastRunningSum)
		if err := stream(t.Context(), func(int64, int64) { t.Fatal("invalid sample counted") }); !errors.Is(err, io.EOF) {
			t.Fatalf("disconnect: %v", err)
		}
		if got, err := store.LastRunningSum(t.Context()); err != nil || got != previous {
			t.Fatalf("disconnect before a sample: got %q, %v, want %q", got, err, previous)
		}
	}
}

func TestTrafficRejectsStaleRunAcrossApply(t *testing.T) {
	a := observedTrafficRun{singbox.RevisionIdentity{PID: 100, Start: 1, SHA256: config.Sum([]byte("A"))}, "socket-a"}
	b := observedTrafficRun{singbox.RevisionIdentity{PID: 100, Start: 2, SHA256: config.Sum([]byte("B"))}, "socket-b"}

	for _, tt := range []struct {
		name   string
		during observedTrafficRun
		want   string
	}{
		{"old core survives file replacement", a, a.revision.SHA256},
		{"process replaced with reused pid", b, ""},
		{"listener replaced on same process", observedTrafficRun{a.revision, b.socket}, ""},
		{"controller ownership unknown", observedTrafficRun{a.revision, ""}, ""},
	} {
		t.Run(tt.name, func(t *testing.T) {
			store := trafficStore(t)
			if err := store.Write(t.Context(), []byte("A")); err != nil {
				t.Fatal(err)
			}
			current := tt.during
			observations := 0
			stream := trafficStream(t, "{\"up\":0,\"down\":0}\n", func() observedTrafficRun {
				observations++
				if observations == 1 {
					if err := store.Write(t.Context(), []byte("B")); err != nil {
						t.Fatal(err)
					}
					return a
				}
				return current
			}, store.RecordLastRunningSum)
			accept := func(int64, int64) {}
			_ = stream(t.Context(), accept)
			if observations != 2 {
				t.Fatalf("expected observations around the first sample, got %d", observations)
			}
			if got, err := store.LastRunningSum(t.Context()); err != nil || got != tt.want {
				t.Fatalf("late frame for A with file B: confirmed %q, %v, want %q", got, err, tt.want)
			}
			current = b
			if err := stream(t.Context(), accept); !errors.Is(err, io.EOF) {
				t.Fatalf("reconnect: %v", err)
			}
			if got, err := store.LastRunningSum(t.Context()); err != nil || got != b.revision.SHA256 {
				t.Fatalf("fresh connection on B: confirmed %q, %v, want %q", got, err, b.revision.SHA256)
			}
		})
	}
}

func TestTrafficKeepsCountingAfterStateWriteFailure(t *testing.T) {
	const frames = 20
	run := observedTrafficRun{singbox.RevisionIdentity{PID: 100, Start: 1, SHA256: config.Sum([]byte("A"))}, "socket-a"}
	writes := 0
	stream := trafficStream(t, strings.Repeat("{\"up\":1,\"down\":2}\n", frames),
		func() observedTrafficRun { return run },
		func(context.Context, string) error {
			writes++
			return errors.New("state unavailable")
		})
	var bytes int64
	err := stream(t.Context(), func(up, down int64) { bytes += up + down })
	if !errors.Is(err, io.EOF) || bytes != 3*frames || writes != 1 {
		t.Fatalf("state unavailable: counted %d bytes in %d frames, attempted %d writes, %v", bytes, frames, writes, err)
	}
}
