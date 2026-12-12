package diag

import (
	"bufio"
	"bytes"
	"context"
	"encoding/json"
	"errors"
	"fmt"
	"io"
	"log/slog"
	"net"
	"net/http"
	"strings"
	"sync"
	"sync/atomic"
	"time"
	"unicode/utf8"

	"metabox/internal/clashapi"
	"metabox/internal/locale"
	"metabox/internal/redaction"
)

const (
	// TraceMinDurationSeconds is the shortest allowed reproduction trace window.
	TraceMinDurationSeconds = 15
	// TraceMaxDurationSeconds is the longest allowed reproduction trace window.
	TraceMaxDurationSeconds = 300
	// TraceDefaultDurationSeconds is used when a start request omits duration_seconds.
	TraceDefaultDurationSeconds = 60

	// TraceLineLimit bounds one captured trace message in UTF-8 bytes.
	TraceLineLimit = 4 * 1024
	// TraceMaxEntries bounds the number of entries retained in the trace ring buffer.
	TraceMaxEntries = 2000
	// TraceMaxBytes bounds total retained UTF-8 message bytes in the trace ring buffer.
	TraceMaxBytes = 512 * 1024
	// TraceIdleTTL releases a completed trace buffer automatically if not cleared earlier.
	TraceIdleTTL = 15 * time.Minute

	traceConnectTimeout = 5 * time.Second
)

var (
	// ErrTraceInProgress is returned when a trace start is requested while one is already recording.
	ErrTraceInProgress = locale.New("reproduction trace is already recording")
	// ErrTraceDurationInvalid is returned when duration_seconds is outside 15..300.
	ErrTraceDurationInvalid = locale.New("trace duration must be between 15 and 300 seconds")
)

// TraceState describes the lifecycle of the bounded reproduction trace buffer.
type TraceState string

// Reproduction trace lifecycle states.
const (
	TraceStateIdle      TraceState = "idle"
	TraceStateRecording TraceState = "recording"
	TraceStateCaptured  TraceState = "captured"
)

// CoreStreamStatus reports whether verbose core logs were streamed during the trace.
type CoreStreamStatus string

// Core log stream availability states during a reproduction trace.
const (
	CoreStreamActive      CoreStreamStatus = "active"
	CoreStreamStopped     CoreStreamStatus = "stopped"
	CoreStreamDisabled    CoreStreamStatus = "core_log_disabled"
	CoreStreamUnavailable CoreStreamStatus = "runtime_unavailable"
)

// TraceEntry is one verbose core or daemon log line retained in the bounded trace buffer.
type TraceEntry struct {
	Time    string `json:"time"`
	Source  string `json:"source"`
	Level   string `json:"level"`
	Message string `json:"message"`
}

// TraceStatus summarizes the current reproduction trace state and ring-buffer usage.
type TraceStatus struct {
	State            TraceState       `json:"state"`
	DurationSeconds  int              `json:"duration_seconds,omitempty"`
	ElapsedSeconds   int              `json:"elapsed_seconds,omitempty"`
	RemainingSeconds int              `json:"remaining_seconds,omitempty"`
	StartedAt        string           `json:"started_at,omitempty"`
	StoppedAt        string           `json:"stopped_at,omitempty"`
	EntryCount       int              `json:"entry_count"`
	ByteSize         int              `json:"byte_size"`
	MaxEntries       int              `json:"max_entries"`
	MaxBytes         int              `json:"max_bytes"`
	Truncated        bool             `json:"truncated"`
	DroppedEntries   int              `json:"dropped_entries"`
	CoreStream       CoreStreamStatus `json:"core_stream,omitempty"`
	CoreStreamDetail string           `json:"core_stream_detail,omitempty"`
}

// TraceSnapshot is a point-in-time copy of the trace status and retained entries.
type TraceSnapshot struct {
	TraceStatus
	Entries []TraceEntry
}

// TracerOptions overrides defaults for testing; zero values use production limits.
type TracerOptions struct {
	Client     *http.Client
	Now        func() time.Time
	IdleTTL    time.Duration
	MaxEntries int
	MaxBytes   int
	LineLimit  int
}

// Tracer owns at most one in-memory bounded reproduction trace across core and daemon logs.
type Tracer struct {
	readConfig func(context.Context) ([]byte, error)
	client     *http.Client
	now        func() time.Time
	idleTTL    time.Duration
	maxEntries int
	maxBytes   int
	lineLimit  int

	active atomic.Bool

	mu               sync.Mutex
	runID            uint64
	state            TraceState
	duration         time.Duration
	startedAt        time.Time
	stoppedAt        time.Time
	coreStream       CoreStreamStatus
	coreStreamDetail string

	ring      []TraceEntry
	head      int
	count     int
	byteSize  int
	truncated bool
	dropped   int

	cancel      context.CancelFunc
	done        chan struct{}
	expiryTimer *time.Timer
	idleTimer   *time.Timer
}

// NewTracer creates a bounded reproduction tracer reading controller settings from readConfig.
func NewTracer(readConfig func(context.Context) ([]byte, error), opts TracerOptions) *Tracer {
	client := opts.Client
	if client == nil {
		client = &http.Client{
			Transport: &http.Transport{
				DialContext: (&net.Dialer{
					Timeout: traceConnectTimeout,
				}).DialContext,
				ResponseHeaderTimeout: traceConnectTimeout,
			},
		}
	}

	now := opts.Now
	if now == nil {
		now = time.Now
	}

	idleTTL := opts.IdleTTL
	if idleTTL <= 0 {
		idleTTL = TraceIdleTTL
	}

	maxEntries := opts.MaxEntries
	if maxEntries <= 0 {
		maxEntries = TraceMaxEntries
	}

	maxBytes := opts.MaxBytes
	if maxBytes <= 0 {
		maxBytes = TraceMaxBytes
	}

	lineLimit := opts.LineLimit
	if lineLimit <= 0 {
		lineLimit = TraceLineLimit
	}

	return &Tracer{
		readConfig: readConfig,
		client:     client,
		now:        now,
		idleTTL:    idleTTL,
		maxEntries: maxEntries,
		maxBytes:   maxBytes,
		lineLimit:  lineLimit,
		state:      TraceStateIdle,
	}
}

// Start begins a bounded reproduction trace without modifying saved configuration or restarting services.
func (t *Tracer) Start(ctx context.Context, durationSeconds int) (TraceStatus, error) {
	if durationSeconds == 0 {
		durationSeconds = TraceDefaultDurationSeconds
	}
	if durationSeconds < TraceMinDurationSeconds || durationSeconds > TraceMaxDurationSeconds {
		return TraceStatus{}, ErrTraceDurationInvalid
	}

	baseURL, secret, streamStatus, streamDetail := t.resolveCoreStream(ctx)

	t.mu.Lock()
	if t.state == TraceStateRecording {
		t.mu.Unlock()
		return TraceStatus{}, ErrTraceInProgress
	}

	if t.idleTimer != nil {
		t.idleTimer.Stop()
		t.idleTimer = nil
	}
	if t.expiryTimer != nil {
		t.expiryTimer.Stop()
		t.expiryTimer = nil
	}

	t.runID++
	runID := t.runID
	t.state = TraceStateRecording
	t.duration = time.Duration(durationSeconds) * time.Second
	t.startedAt = t.now().UTC()
	t.stoppedAt = time.Time{}
	t.coreStream = streamStatus
	t.coreStreamDetail = streamDetail
	t.resetBufferLocked()

	t.active.Store(true)

	if streamStatus == CoreStreamActive {
		streamCtx, cancel := context.WithCancel(context.Background())
		done := make(chan struct{})
		t.cancel = cancel
		t.done = done

		go t.streamCore(streamCtx, runID, baseURL, secret, done)
	} else {
		t.cancel = nil
		t.done = nil
	}

	t.expiryTimer = time.AfterFunc(t.duration, func() {
		t.finishRun(runID)
	})

	status := t.statusLocked()
	t.mu.Unlock()

	return status, nil
}

// Stop ends an active reproduction trace immediately and restores normal verbosity.
func (t *Tracer) Stop() TraceStatus {
	t.mu.Lock()
	var done chan struct{}
	if t.state == TraceStateRecording {
		done = t.stopToCapturedLocked()
	}
	status := t.statusLocked()
	t.mu.Unlock()

	if done != nil {
		<-done
	}

	return status
}

// Clear stops any active trace, zeroes and releases the ring buffer, and returns to idle.
func (t *Tracer) Clear() {
	t.mu.Lock()
	done := t.clearLocked()
	t.mu.Unlock()

	if done != nil {
		<-done
	}
}

// Close cancels any active trace stream, stops timers, and waits for background goroutines.
func (t *Tracer) Close() {
	t.Clear()
}

// Status returns the current trace metadata without copying buffered log entries.
func (t *Tracer) Status() TraceStatus {
	t.mu.Lock()
	defer t.mu.Unlock()

	return t.statusLocked()
}

// Snapshot returns the current trace metadata and a chronological copy of retained entries.
// ok is false when the tracer is idle and holds no active or captured trace.
func (t *Tracer) Snapshot() (TraceSnapshot, bool) {
	t.mu.Lock()
	defer t.mu.Unlock()

	if t.state == TraceStateIdle {
		return TraceSnapshot{}, false
	}

	entries := make([]TraceEntry, 0, t.count)
	if len(t.ring) > 0 {
		for i := range t.count {
			idx := (t.head + i) % len(t.ring)
			entries = append(entries, t.ring[idx])
		}
	}

	return TraceSnapshot{
		TraceStatus: t.statusLocked(),
		Entries:     entries,
	}, true
}

// LogHandler returns a lightweight slog.Handler that forwards daemon debug records into the
// trace buffer only while a trace is recording.
func (t *Tracer) LogHandler() slog.Handler {
	return &traceLogHandler{tracer: t}
}

func (t *Tracer) resolveCoreStream(ctx context.Context) (baseURL, secret string, status CoreStreamStatus, detail string) {
	if t.readConfig == nil {
		return "", "", CoreStreamUnavailable, "configuration reader is unavailable"
	}

	data, err := t.readConfig(ctx)
	if err != nil {
		return "", "", CoreStreamUnavailable, "applied configuration is unavailable"
	}

	if blocked, err := clashapi.ReadBlockedLog(data); err == nil && blocked.Disabled {
		return "", "", CoreStreamDisabled, "core logging is disabled in configuration"
	}

	settings, err := clashapi.Read(data)
	if err != nil || settings.Address == "" {
		return "", "", CoreStreamUnavailable, "Clash API controller is not configured"
	}

	baseURL, err = settings.BaseURL()
	if err != nil {
		return "", "", CoreStreamUnavailable, "Clash API controller address is invalid"
	}

	return baseURL, settings.Secret, CoreStreamActive, ""
}

func (t *Tracer) streamCore(ctx context.Context, runID uint64, baseURL, secret string, done chan struct{}) {
	defer close(done)

	req, err := http.NewRequestWithContext(ctx, http.MethodGet, baseURL+"/logs?level=debug", nil)
	if err != nil {
		t.markCoreUnavailable(runID, "core log stream request failed")
		return
	}
	if secret != "" {
		req.Header.Set("Authorization", "Bearer "+secret)
	}

	resp, err := t.client.Do(req)
	if err != nil {
		if ctx.Err() == nil {
			t.markCoreUnavailable(runID, "core runtime controller did not answer")
		}
		return
	}
	defer func() { _ = resp.Body.Close() }()

	if resp.StatusCode == http.StatusNoContent {
		t.markCoreDisabled(runID, "core logging is disabled")
		return
	}
	if resp.StatusCode != http.StatusOK {
		t.markCoreUnavailable(runID, fmt.Sprintf("core log stream returned HTTP %d", resp.StatusCode))
		return
	}

	reader := bufio.NewReader(resp.Body)
	for {
		line, err := reader.ReadBytes('\n')
		if len(line) > 0 {
			if entry, ok := t.parseCoreLogLine(line); ok {
				t.appendEntry(runID, entry)
			}
		}
		if err != nil {
			if ctx.Err() == nil && !errors.Is(err, io.EOF) {
				t.markCoreUnavailable(runID, "core log stream closed unexpectedly")
			}
			return
		}
	}
}

func (t *Tracer) parseCoreLogLine(line []byte) (TraceEntry, bool) {
	trimmed := bytes.TrimSpace(line)
	if len(trimmed) == 0 {
		return TraceEntry{}, false
	}

	var payload struct {
		Type    string `json:"type"`
		Payload string `json:"payload"`
	}
	if err := json.Unmarshal(trimmed, &payload); err != nil {
		return TraceEntry{}, false
	}
	if payload.Payload == "" {
		return TraceEntry{}, false
	}

	level := strings.ToLower(strings.TrimSpace(payload.Type))
	if level == "" {
		level = "info"
	}

	return TraceEntry{
		Time:    t.now().UTC().Format(time.RFC3339Nano),
		Source:  "core",
		Level:   level,
		Message: redaction.URLs(stripANSI(payload.Payload)),
	}, true
}

func (t *Tracer) markCoreUnavailable(runID uint64, detail string) {
	t.mu.Lock()
	defer t.mu.Unlock()

	if t.runID == runID && t.state == TraceStateRecording && t.coreStream == CoreStreamActive {
		t.coreStream = CoreStreamUnavailable
		t.coreStreamDetail = detail
	}
}

func (t *Tracer) markCoreDisabled(runID uint64, detail string) {
	t.mu.Lock()
	defer t.mu.Unlock()

	if t.runID == runID && t.state == TraceStateRecording && t.coreStream == CoreStreamActive {
		t.coreStream = CoreStreamDisabled
		t.coreStreamDetail = detail
	}
}

func (t *Tracer) finishRun(runID uint64) {
	t.mu.Lock()
	if t.runID != runID || t.state != TraceStateRecording {
		t.mu.Unlock()
		return
	}
	done := t.stopToCapturedLocked()
	t.mu.Unlock()

	if done != nil {
		<-done
	}
}

func (t *Tracer) releaseIdle(runID uint64) {
	t.mu.Lock()
	defer t.mu.Unlock()

	if t.runID != runID || t.state != TraceStateCaptured {
		return
	}

	t.clearLocked()
}

func (t *Tracer) stopToCapturedLocked() chan struct{} {
	t.active.Store(false)
	t.state = TraceStateCaptured
	t.stoppedAt = t.now().UTC()
	if t.coreStream == CoreStreamActive {
		t.coreStream = CoreStreamStopped
	}
	if t.expiryTimer != nil {
		t.expiryTimer.Stop()
		t.expiryTimer = nil
	}
	if t.cancel != nil {
		t.cancel()
		t.cancel = nil
	}
	done := t.done
	t.done = nil

	runID := t.runID
	if t.idleTimer != nil {
		t.idleTimer.Stop()
	}
	t.idleTimer = time.AfterFunc(t.idleTTL, func() {
		t.releaseIdle(runID)
	})

	return done
}

func (t *Tracer) clearLocked() chan struct{} {
	t.active.Store(false)
	t.state = TraceStateIdle
	t.duration = 0
	t.startedAt = time.Time{}
	t.stoppedAt = time.Time{}
	t.coreStream = ""
	t.coreStreamDetail = ""
	t.resetBufferLocked()

	if t.expiryTimer != nil {
		t.expiryTimer.Stop()
		t.expiryTimer = nil
	}
	if t.idleTimer != nil {
		t.idleTimer.Stop()
		t.idleTimer = nil
	}
	if t.cancel != nil {
		t.cancel()
		t.cancel = nil
	}
	done := t.done
	t.done = nil

	return done
}

func (t *Tracer) resetBufferLocked() {
	clear(t.ring)
	t.ring = nil
	t.head = 0
	t.count = 0
	t.byteSize = 0
	t.truncated = false
	t.dropped = 0
}

func (t *Tracer) appendEntry(runID uint64, entry TraceEntry) {
	entry.Message = clampUTF8(entry.Message, t.lineLimit)
	msgBytes := len(entry.Message)

	t.mu.Lock()
	defer t.mu.Unlock()

	if t.state != TraceStateRecording {
		return
	}
	if runID != 0 && t.runID != runID {
		return
	}

	if msgBytes > t.maxBytes {
		entry.Message = clampUTF8(entry.Message, t.maxBytes)
		msgBytes = len(entry.Message)
	}

	if t.ring == nil {
		t.ring = make([]TraceEntry, t.maxEntries)
	}

	for t.count > 0 && (t.count >= t.maxEntries || t.byteSize+msgBytes > t.maxBytes) {
		evicted := t.ring[t.head]
		t.ring[t.head] = TraceEntry{}
		t.byteSize -= len(evicted.Message)
		t.head = (t.head + 1) % len(t.ring)
		t.count--
		t.truncated = true
		t.dropped++
	}

	tail := (t.head + t.count) % len(t.ring)
	t.ring[tail] = entry
	t.count++
	t.byteSize += msgBytes
}

func (t *Tracer) statusLocked() TraceStatus {
	status := TraceStatus{
		State:            t.state,
		EntryCount:       t.count,
		ByteSize:         t.byteSize,
		MaxEntries:       t.maxEntries,
		MaxBytes:         t.maxBytes,
		Truncated:        t.truncated,
		DroppedEntries:   t.dropped,
		CoreStream:       t.coreStream,
		CoreStreamDetail: t.coreStreamDetail,
	}

	if t.state == TraceStateIdle {
		return status
	}

	durSec := int(t.duration / time.Second)
	status.DurationSeconds = durSec
	status.StartedAt = t.startedAt.Format(time.RFC3339)

	switch t.state {
	case TraceStateIdle:
		return status
	case TraceStateRecording:
		elapsed := max(int(t.now().UTC().Sub(t.startedAt)/time.Second), 0)
		if elapsed > durSec {
			elapsed = durSec
		}
		status.ElapsedSeconds = elapsed
		status.RemainingSeconds = max(durSec-elapsed, 0)
	case TraceStateCaptured:
		elapsed := max(int(t.stoppedAt.Sub(t.startedAt)/time.Second), 0)
		if elapsed > durSec {
			elapsed = durSec
		}
		status.ElapsedSeconds = elapsed
		status.RemainingSeconds = 0
		status.StoppedAt = t.stoppedAt.Format(time.RFC3339)
	}

	return status
}

type traceLogHandler struct {
	tracer *Tracer
	attrs  []slog.Attr
	groups []string
}

func (h *traceLogHandler) Enabled(_ context.Context, level slog.Level) bool {
	return h.tracer.active.Load() && level >= slog.LevelDebug
}

func (h *traceLogHandler) Handle(_ context.Context, rec slog.Record) error {
	if !h.tracer.active.Load() {
		return nil
	}

	var buf bytes.Buffer
	buf.WriteString(rec.Message)

	prefix := ""
	if len(h.groups) > 0 {
		prefix = strings.Join(h.groups, ".") + "."
	}

	for _, a := range h.attrs {
		appendSlogAttr(&buf, prefix, a)
	}
	rec.Attrs(func(a slog.Attr) bool {
		appendSlogAttr(&buf, prefix, a)
		return true
	})

	ts := rec.Time
	if ts.IsZero() {
		ts = h.tracer.now()
	}

	h.tracer.appendEntry(0, TraceEntry{
		Time:    ts.UTC().Format(time.RFC3339Nano),
		Source:  "daemon",
		Level:   slogLevelName(rec.Level),
		Message: redaction.URLs(buf.String()),
	})

	return nil
}

func (h *traceLogHandler) WithAttrs(attrs []slog.Attr) slog.Handler {
	next := make([]slog.Attr, 0, len(h.attrs)+len(attrs))
	next = append(next, h.attrs...)
	next = append(next, attrs...)

	return &traceLogHandler{
		tracer: h.tracer,
		attrs:  next,
		groups: h.groups,
	}
}

func (h *traceLogHandler) WithGroup(name string) slog.Handler {
	if name == "" {
		return h
	}

	next := make([]string, 0, len(h.groups)+1)
	next = append(next, h.groups...)
	next = append(next, name)

	return &traceLogHandler{
		tracer: h.tracer,
		attrs:  h.attrs,
		groups: next,
	}
}

func appendSlogAttr(buf *bytes.Buffer, prefix string, attr slog.Attr) {
	attr.Value = attr.Value.Resolve()
	if attr.Equal(slog.Attr{}) {
		return
	}
	if attr.Value.Kind() == slog.KindGroup {
		groupPrefix := prefix
		if attr.Key != "" {
			groupPrefix += attr.Key + "."
		}
		for _, sub := range attr.Value.Group() {
			appendSlogAttr(buf, groupPrefix, sub)
		}
		return
	}

	buf.WriteByte(' ')
	buf.WriteString(prefix)
	buf.WriteString(attr.Key)
	buf.WriteByte('=')
	buf.WriteString(attr.Value.String())
}

func slogLevelName(level slog.Level) string {
	switch {
	case level < slog.LevelInfo:
		return "debug"
	case level < slog.LevelWarn:
		return "info"
	case level < slog.LevelError:
		return "warn"
	default:
		return "error"
	}
}

func clampUTF8(s string, limit int) string {
	if limit <= 0 || len(s) <= limit {
		return s
	}

	const ellipsis = "…"
	if limit <= len(ellipsis) {
		return s[:limit]
	}

	cut := limit - len(ellipsis)
	for cut > 0 && !utf8.RuneStart(s[cut]) {
		cut--
	}

	return s[:cut] + ellipsis
}

func stripANSI(s string) string {
	if !strings.ContainsRune(s, '\x1b') {
		return s
	}

	var out strings.Builder
	out.Grow(len(s))

	for i := 0; i < len(s); i++ {
		if s[i] == '\x1b' && i+1 < len(s) && s[i+1] == '[' {
			i += 2
			for i < len(s) && (s[i] < 0x40 || s[i] > 0x7e) {
				i++
			}
			continue
		}
		out.WriteByte(s[i])
	}

	return out.String()
}
