package diag

import (
	"bytes"
	"context"
	"errors"
	"fmt"
	"log/slog"
	"net/http"
	"net/http/httptest"
	"strings"
	"sync/atomic"
	"testing"
	"time"
)

func TestTracerValidationAndConflict(t *testing.T) {
	tracer := NewTracer(nil, TracerOptions{})
	defer tracer.Close()

	if _, err := tracer.Start(context.Background(), 10); !errors.Is(err, ErrTraceDurationInvalid) {
		t.Fatalf("Start(10) err = %v, want ErrTraceDurationInvalid", err)
	}
	if _, err := tracer.Start(context.Background(), 301); !errors.Is(err, ErrTraceDurationInvalid) {
		t.Fatalf("Start(301) err = %v, want ErrTraceDurationInvalid", err)
	}

	status, err := tracer.Start(context.Background(), 0)
	if err != nil {
		t.Fatalf("Start(0) err = %v", err)
	}
	if status.State != TraceStateRecording || status.DurationSeconds != TraceDefaultDurationSeconds {
		t.Fatalf("Start(0) status = %+v", status)
	}

	if _, err := tracer.Start(context.Background(), 30); !errors.Is(err, ErrTraceInProgress) {
		t.Fatalf("second Start err = %v, want ErrTraceInProgress", err)
	}

	stopped := tracer.Stop()
	if stopped.State != TraceStateCaptured {
		t.Fatalf("Stop() state = %s, want captured", stopped.State)
	}
}

func TestTracerStreamsCoreAndDaemonWithoutChangingStdoutLevel(t *testing.T) {
	var streamClosed atomic.Bool
	srv := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		if r.URL.Path != "/logs" || r.URL.Query().Get("level") != "debug" {
			http.NotFound(w, r)
			return
		}
		if r.Header.Get("Authorization") != "Bearer s3cr3t" {
			http.Error(w, "unauthorized", http.StatusUnauthorized)
			return
		}

		w.Header().Set("Content-Type", "application/json")
		flusher, _ := w.(http.Flusher)
		_, _ = fmt.Fprintln(w, `{"type":"debug","payload":"fetch https://sub.example/path?token=abc"}`)
		if flusher != nil {
			flusher.Flush()
		}

		<-r.Context().Done()
		streamClosed.Store(true)
	}))
	defer srv.Close()

	addr := strings.TrimPrefix(srv.URL, "http://")
	cfg := fmt.Sprintf(`{"experimental":{"clash_api":{"external_controller":%q,"secret":"s3cr3t"}}}`, addr)

	tracer := NewTracer(func(context.Context) ([]byte, error) {
		return []byte(cfg), nil
	}, TracerOptions{})
	defer tracer.Close()

	var stdout bytes.Buffer
	stdoutHandler := slog.NewTextHandler(&stdout, &slog.HandlerOptions{Level: slog.LevelInfo})
	logger := slog.New(slog.NewMultiHandler(stdoutHandler, tracer.LogHandler()))

	// Debug log while idle must not be captured or printed to stdout.
	logger.Debug("idle debug message")
	if stdout.Len() != 0 {
		t.Fatalf("idle debug leaked to stdout: %q", stdout.String())
	}

	status, err := tracer.Start(context.Background(), 30)
	if err != nil {
		t.Fatalf("Start err = %v", err)
	}
	if status.CoreStream != CoreStreamActive {
		t.Fatalf("CoreStream = %s, want active", status.CoreStream)
	}

	logger.Debug("daemon debug", "url", "https://api.example/secret?k=1")
	if strings.Contains(stdout.String(), "daemon debug") {
		t.Fatalf("trace debug leaked to stdout at info level: %q", stdout.String())
	}

	// Wait briefly for the streamed core line to arrive.
	deadline := time.Now().Add(2 * time.Second)
	for time.Now().Before(deadline) {
		snap, ok := tracer.Snapshot()
		if ok && snap.EntryCount >= 2 {
			break
		}
		time.Sleep(10 * time.Millisecond)
	}

	stopped := tracer.Stop()
	if stopped.State != TraceStateCaptured || stopped.CoreStream != CoreStreamStopped {
		t.Fatalf("stopped status = %+v", stopped)
	}

	// Wait for the server handler to observe cancellation.
	deadline = time.Now().Add(2 * time.Second)
	for time.Now().Before(deadline) && !streamClosed.Load() {
		time.Sleep(10 * time.Millisecond)
	}
	if !streamClosed.Load() {
		t.Fatal("core log stream was not closed on Stop")
	}

	// Debug logs after Stop must not be captured.
	logger.Debug("post stop debug")

	snap, ok := tracer.Snapshot()
	if !ok {
		t.Fatal("Snapshot() ok = false, want true")
	}

	var sawCore, sawDaemon bool
	for _, e := range snap.Entries {
		if strings.Contains(e.Message, "token=abc") || strings.Contains(e.Message, "k=1") {
			t.Fatalf("URL secret leaked in trace entry: %+v", e)
		}
		if e.Source == "core" && strings.Contains(e.Message, "https://sub.example/••••••") {
			sawCore = true
		}
		if e.Source == "daemon" && strings.Contains(e.Message, "daemon debug") && strings.Contains(e.Message, "https://api.example/••••••") {
			sawDaemon = true
		}
		if strings.Contains(e.Message, "post stop debug") || strings.Contains(e.Message, "idle debug message") {
			t.Fatalf("unexpected non-recording debug entry captured: %+v", e)
		}
	}
	if !sawCore || !sawDaemon {
		t.Fatalf("expected both core and daemon trace entries, got: %+v", snap.Entries)
	}
}

func TestTracerCoreLogDisabled(t *testing.T) {
	cfg := `{"log":{"disabled":true},"experimental":{"clash_api":{"external_controller":"127.0.0.1:9090"}}}`
	tracer := NewTracer(func(context.Context) ([]byte, error) {
		return []byte(cfg), nil
	}, TracerOptions{})
	defer tracer.Close()

	status, err := tracer.Start(context.Background(), 15)
	if err != nil {
		t.Fatalf("Start err = %v", err)
	}
	if status.CoreStream != CoreStreamDisabled {
		t.Fatalf("CoreStream = %s, want %s", status.CoreStream, CoreStreamDisabled)
	}
}

func TestTracerRingBufferCeilingsAndIdleRelease(t *testing.T) {
	tracer := NewTracer(nil, TracerOptions{
		MaxEntries: 3,
		MaxBytes:   40,
		LineLimit:  16,
		IdleTTL:    40 * time.Millisecond,
	})
	defer tracer.Close()

	logger := slog.New(tracer.LogHandler())
	if _, err := tracer.Start(context.Background(), 30); err != nil {
		t.Fatalf("Start err = %v", err)
	}

	for i := range 6 {
		logger.Debug(fmt.Sprintf("entry-%d-with-extra-padding-to-exceed-line-limit", i))
	}

	snap, ok := tracer.Snapshot()
	if !ok {
		t.Fatal("Snapshot() ok = false")
	}
	if !snap.Truncated || snap.DroppedEntries == 0 {
		t.Fatalf("expected truncation and dropped entries, got %+v", snap.TraceStatus)
	}
	if snap.EntryCount > 3 || snap.ByteSize > 40 {
		t.Fatalf("ring buffer exceeded ceilings: count=%d bytes=%d", snap.EntryCount, snap.ByteSize)
	}
	for _, e := range snap.Entries {
		if len(e.Message) > 16 {
			t.Fatalf("entry exceeded line limit 16: %d (%q)", len(e.Message), e.Message)
		}
	}

	tracer.Stop()

	deadline := time.Now().Add(time.Second)
	for time.Now().Before(deadline) {
		if tracer.Status().State == TraceStateIdle {
			return
		}
		time.Sleep(10 * time.Millisecond)
	}

	t.Fatalf("idle buffer was not released after TTL, state = %s", tracer.Status().State)
}
