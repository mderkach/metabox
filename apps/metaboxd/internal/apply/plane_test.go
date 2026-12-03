package apply_test

import (
	"bytes"
	"context"
	"encoding/json"
	"errors"
	"log/slog"
	"net/netip"
	"strconv"
	"strings"
	"sync"
	"testing"
	"time"

	"metabox/internal/apply"
	"metabox/internal/clashapi"
	"metabox/internal/config"
	"metabox/internal/dataplane"
	"metabox/internal/locale"
)

// fakeEditor is a UCI section: a write replaces it, a restore returns
// the snapshot.
type fakeEditor struct {
	gates

	mu         sync.Mutex
	section    dataplane.Snapshot
	written    []dataplane.Model
	restored   []dataplane.Snapshot
	restoreErr error
	chains     []string
}

func (e *fakeEditor) Snapshot(context.Context) (dataplane.Snapshot, error) {
	e.mu.Lock()
	defer e.mu.Unlock()

	return e.section, nil
}

func (e *fakeEditor) Write(ctx context.Context, m dataplane.Model) error {
	if err := e.pass(ctx, "Write"); err != nil {
		return err
	}

	e.mu.Lock()
	defer e.mu.Unlock()

	e.written = append(e.written, m)
	e.section = dataplane.Snapshot{Exists: true, Type: "dataplane", Options: map[string][]string{
		"source_ip": m.SourceIP,
		"dns_port":  {strconv.Itoa(m.DNSPort)},
	}}

	return nil
}

func (e *fakeEditor) Restore(_ context.Context, snap dataplane.Snapshot) error {
	e.mu.Lock()
	defer e.mu.Unlock()

	e.restored = append(e.restored, snap)
	if e.restoreErr != nil {
		return e.restoreErr
	}
	e.section = snap

	return nil
}

func (e *fakeEditor) Chains(context.Context) ([]string, dataplane.AppliedReason, error) {
	e.mu.Lock()
	defer e.mu.Unlock()

	return e.chains, "", nil
}

func (e *fakeEditor) counts() (int, int) {
	e.mu.Lock()
	defer e.mu.Unlock()

	return len(e.written), len(e.restored)
}

type fakeReloader struct {
	gates

	mu       sync.Mutex
	calls    int
	checks   int
	checkErr error
	// crash is the last crash reason procd reports for the service.
	crash string
}

// PID counts reloads: each one brings up a new sing-box process.
func (r *fakeReloader) PID(context.Context) (int, error) {
	r.mu.Lock()
	defer r.mu.Unlock()

	return r.calls + 1, nil
}

func (r *fakeReloader) CrashMark(context.Context) string { return "" }

func (r *fakeReloader) Crash(context.Context, string) (string, error) {
	r.mu.Lock()
	defer r.mu.Unlock()

	return r.crash, nil
}

func (r *fakeReloader) Reload(ctx context.Context) error {
	if err := r.pass(ctx, "Reload"); err != nil {
		return err
	}

	r.mu.Lock()
	defer r.mu.Unlock()

	r.calls++

	return nil
}

func (r *fakeReloader) CheckDataplane(context.Context) error {
	r.mu.Lock()
	defer r.mu.Unlock()

	r.checks++

	return r.checkErr
}

func (r *fakeReloader) count() int {
	r.mu.Lock()
	defer r.mu.Unlock()

	return r.calls
}

type fakePlaneStore struct {
	cfg []byte

	mu       sync.Mutex
	state    []byte
	stateErr error
	clearErr error
	// writeStarted and writeRelease gate one WritePlaneState after skipWrites have passed.
	skipWrites   int
	writeStarted chan struct{}
	writeRelease chan struct{}
}

// holdWrite arms the gate of the WritePlaneState that follows skip ungated writes. It is
// armed before Start: a gate armed afterwards races with the cycle, which may have written
// the record already on a slow machine.
func (s *fakePlaneStore) holdWrite(skip int) (started, release chan struct{}) {
	s.mu.Lock()
	defer s.mu.Unlock()

	s.skipWrites = skip
	s.writeStarted, s.writeRelease = make(chan struct{}), make(chan struct{})

	return s.writeStarted, s.writeRelease
}

func (s *fakePlaneStore) Read(context.Context) ([]byte, error) { return s.cfg, nil }

func (s *fakePlaneStore) ReadPlaneState(context.Context) ([]byte, error) {
	s.mu.Lock()
	defer s.mu.Unlock()

	if s.state == nil {
		return nil, config.ErrNoState
	}

	return s.state, nil
}

// WritePlaneState and ClearPlaneState refuse a cancelled context first, as config.Store does.
func (s *fakePlaneStore) WritePlaneState(ctx context.Context, data []byte) error {
	if err := ctx.Err(); err != nil {
		return err
	}

	s.mu.Lock()
	started, release := s.writeStarted, s.writeRelease
	if s.skipWrites > 0 {
		s.skipWrites--
		started, release = nil, nil
	} else {
		s.writeStarted, s.writeRelease = nil, nil
	}
	s.mu.Unlock()

	if started != nil {
		close(started)
		<-release
	}

	s.mu.Lock()
	defer s.mu.Unlock()

	if s.stateErr != nil {
		return s.stateErr
	}
	s.state = data

	return nil
}

func (s *fakePlaneStore) ClearPlaneState(ctx context.Context) error {
	if err := ctx.Err(); err != nil {
		return err
	}

	s.mu.Lock()
	defer s.mu.Unlock()

	if s.clearErr != nil {
		return s.clearErr
	}
	s.state = nil

	return nil
}

func (s *fakePlaneStore) setDiskErr(err error) {
	s.mu.Lock()
	defer s.mu.Unlock()

	s.stateErr = err
	s.clearErr = err
}

func (s *fakePlaneStore) saved() []byte {
	s.mu.Lock()
	defer s.mu.Unlock()

	return s.state
}

type failingProber struct{}

func (failingProber) Probe(context.Context, clashapi.DNSInbound) error {
	return errors.New("dns-in не ответил")
}

type planeHarness struct {
	*harness
	plane    *apply.Plane
	editor   *fakeEditor
	reloader *fakeReloader
	pstore   *fakePlaneStore
}

// previousSection is the section before the change: interception enabled, listed, admin at
// 192.168.1.10, dns-in on 5333.
func previousSection() dataplane.Snapshot {
	return dataplane.Snapshot{Exists: true, Type: "dataplane", Options: map[string][]string{
		"enabled":       {"1"},
		"acl_mode":      {"listed"},
		"source_ip":     {"192.168.1.10", "192.168.1.20"},
		"lan_interface": {"br-lan"},
	}}
}

func newPlaneHarness(t *testing.T, dns apply.DNSProber, cfg string, log *slog.Logger) *planeHarness {
	t.Helper()

	h := &planeHarness{
		harness:  newHarness(t),
		editor:   &fakeEditor{section: previousSection(), chains: dataplane.ExpectedChains()},
		reloader: &fakeReloader{},
		pstore:   &fakePlaneStore{cfg: []byte(cfg)},
	}
	h.plane = h.newPlane(dns, log)

	return h
}

func (h *planeHarness) newPlane(dns apply.DNSProber, log *slog.Logger) *apply.Plane {
	return apply.NewPlane(h.manager, h.editor, h.reloader, h.pstore, h.health, h.clock, log, apply.PlaneOptions{
		Window:       window,
		CycleTimeout: cycleTimeout,
		DNS:          dns,
	})
}

func (h *planeHarness) waitPlane(t *testing.T, phases ...apply.Phase) apply.Transaction {
	t.Helper()

	deadline := time.Now().Add(5 * time.Second)
	for time.Now().Before(deadline) {
		tx := h.plane.Current()
		for _, phase := range phases {
			if tx.Phase == phase {
				return tx
			}
		}

		time.Sleep(time.Millisecond)
	}

	t.Fatalf("dataplane change did not reach %v: phase %q", phases, h.plane.Current().Phase)

	return apply.Transaction{}
}

// aclChange is the same model without the administrator address.
func aclChange() dataplane.Model {
	m := dataplane.Defaults()
	m.SourceIP = []string{"192.168.1.20"}

	return m
}

var admin = apply.PlaneClient{Peer: netip.MustParseAddr("192.168.1.10")}

func TestPlaneConfirm(t *testing.T) {
	h := newPlaneHarness(t, nil, validConfig, slog.New(slog.DiscardHandler))
	t.Cleanup(h.plane.Close)

	tx, err := h.plane.Start(t.Context(), aclChange(), "", admin)
	if err != nil {
		t.Fatalf("dataplane change: %v", err)
	}

	if got := h.waitWindow(t); got != window {
		t.Errorf("window %v, expected %v", got, window)
	}

	h.waitPlane(t, apply.PhaseAwaitingConfirm)

	confirmed, err := h.plane.Confirm(t.Context(), tx.ID)
	if err != nil {
		t.Fatalf("confirm: %v", err)
	}

	if confirmed.Phase != apply.PhaseConfirmed {
		t.Errorf("phase %q, expected confirmation", confirmed.Phase)
	}

	h.plane.Close()

	if written, restored := h.editor.counts(); written != 1 || restored != 0 {
		t.Errorf("writes %d, rollbacks %d; expected one write without a rollback", written, restored)
	}
	if got := h.reloader.count(); got != 1 {
		t.Errorf("reload %d times, expected one", got)
	}
	if h.pstore.saved() != nil {
		t.Error("state of the confirmed change stayed on disk")
	}
}

// The client dropped the confirm request: the dataplane state on disk still becomes terminal.
func TestPlaneConfirmSurvivesCancelledRequest(t *testing.T) {
	h := newPlaneHarness(t, nil, validConfig, slog.New(slog.DiscardHandler))
	t.Cleanup(h.plane.Close)

	tx, err := h.plane.Start(t.Context(), aclChange(), "", admin)
	if err != nil {
		t.Fatalf("dataplane change: %v", err)
	}
	h.waitWindow(t)
	h.waitPlane(t, apply.PhaseAwaitingConfirm)

	gone, cancel := context.WithCancel(t.Context())
	cancel()

	if _, err := h.plane.Confirm(gone, tx.ID); err != nil {
		t.Fatalf("confirm with a dropped request: %v", err)
	}
	if h.pstore.saved() != nil {
		t.Error("state of the confirmed change stayed on disk")
	}
}

// A Confirm while the window record is being written is refused; after the record is
// on disk it goes through. See TestConfirmWaitsForWindowRecord.
func TestPlaneConfirmWaitsForWindowRecord(t *testing.T) {
	h := newPlaneHarness(t, nil, validConfig, slog.New(slog.DiscardHandler))
	t.Cleanup(h.plane.Close)

	// The first write is the journal, by Start itself; the second is the window record.
	stateStarted, stateRelease := h.pstore.holdWrite(1)

	tx, err := h.plane.Start(t.Context(), aclChange(), "", admin)
	if err != nil {
		t.Fatalf("dataplane change: %v", err)
	}
	entered(t, stateStarted)

	if _, err := h.plane.Confirm(t.Context(), tx.ID); !errors.Is(err, apply.ErrNothingToConfirm) {
		t.Errorf("confirm before the window record is on disk: got %v, expected ErrNothingToConfirm", err)
	}

	close(stateRelease)
	h.waitWindow(t)
	h.waitPlane(t, apply.PhaseAwaitingConfirm)

	if _, err := h.plane.Confirm(t.Context(), tx.ID); err != nil {
		t.Fatalf("confirm: %v", err)
	}
	if h.pstore.saved() != nil {
		t.Error("state of the confirmed change stayed on disk")
	}
}

// The disk refused the terminal state: the dataplane Confirm fails, the window stays open
// and the apply stays taken; a retry after the disk is back succeeds.
func TestPlaneConfirmFailsWhenStateNotSaved(t *testing.T) {
	h := newPlaneHarness(t, nil, validConfig, slog.New(slog.DiscardHandler))
	t.Cleanup(h.plane.Close)

	tx, err := h.plane.Start(t.Context(), aclChange(), "", admin)
	if err != nil {
		t.Fatalf("dataplane change: %v", err)
	}
	h.waitWindow(t)
	h.waitPlane(t, apply.PhaseAwaitingConfirm)

	h.pstore.setDiskErr(errors.New("файловая система только для чтения"))

	if _, err := h.plane.Confirm(t.Context(), tx.ID); !errors.Is(err, apply.ErrConfirmNotSaved) {
		t.Fatalf("got %v, expected ErrConfirmNotSaved", err)
	}
	if got := h.plane.Current().Phase; got != apply.PhaseAwaitingConfirm {
		t.Errorf("phase %q, expected the window still open", got)
	}
	if _, err := h.manager.Start(t.Context(), []byte(validConfig), apply.Lists{}, "", ""); !errors.Is(err, apply.ErrBusy) {
		t.Errorf("config apply after a failed confirm: got %v, expected ErrBusy", err)
	}

	h.pstore.setDiskErr(nil)

	if _, err := h.plane.Confirm(t.Context(), tx.ID); err != nil {
		t.Fatalf("confirm after the disk is back: %v", err)
	}
	if h.pstore.saved() != nil {
		t.Error("state of the confirmed change stayed on disk")
	}
}

// A change that takes the administrator address out of interception is applied and
// rolled back by the window without confirmation: it cuts the administrator off for no longer than the window.
func TestPlaneRollbackWithoutConfirmation(t *testing.T) {
	var logs bytes.Buffer

	h := newPlaneHarness(t, nil, validConfig, slog.New(slog.NewTextHandler(&logs, nil)))
	t.Cleanup(h.plane.Close)

	if _, err := h.plane.Start(t.Context(), aclChange(), "", admin); err != nil {
		t.Fatalf("dataplane change: %v", err)
	}

	h.waitWindow(t)
	h.waitPlane(t, apply.PhaseAwaitingConfirm)
	h.clock.fire()
	h.plane.Close()

	if got := h.plane.Current().Phase; got != apply.PhaseRolledBack {
		t.Errorf("phase %q, expected rollback", got)
	}

	h.editor.mu.Lock()
	restored := h.editor.restored
	section := h.editor.section
	h.editor.mu.Unlock()

	if len(restored) != 1 || !restored[0].Equal(previousSection()) || !section.Equal(previousSection()) {
		t.Errorf("rollback returned %+v, expected the previous section", restored)
	}
	if got := h.reloader.count(); got != 2 {
		t.Errorf("reload %d times, expected two: change and rollback", got)
	}
	if h.pstore.saved() != nil {
		t.Error("state of the rolled back change stayed on disk")
	}
	if !strings.Contains(logs.String(), "takes the request address out of interception") {
		t.Errorf("taking the administrator out of interception is not noted in the log:\n%s", logs.String())
	}
}

func TestPlaneNotesExcludedAdministrator(t *testing.T) {
	tests := []struct {
		name    string
		exclude []string
		want    bool
	}{
		{"subnet lists the administrator", nil, false},
		{"exclusion takes the administrator out", []string{"192.168.1.10"}, true},
	}

	for _, tt := range tests {
		t.Run(tt.name, func(t *testing.T) {
			var logs bytes.Buffer

			h := newPlaneHarness(t, nil, validConfig, slog.New(slog.NewTextHandler(&logs, nil)))
			t.Cleanup(h.plane.Close)

			m := dataplane.Defaults()
			m.SourceIP = []string{"192.168.1.0/24"}
			m.SourceIPExclude = tt.exclude

			if _, err := h.plane.Start(t.Context(), m, "", admin); err != nil {
				t.Fatalf("dataplane change: %v", err)
			}

			h.waitPlane(t, apply.PhaseAwaitingConfirm)
			h.plane.Close()

			if got := strings.Contains(logs.String(), "takes the request address out of interception"); got != tt.want {
				t.Errorf("warning in the log %v, expected %v:\n%s", got, tt.want, logs.String())
			}
		})
	}
}

func TestPlaneDNSPortProbeFailureRollsBack(t *testing.T) {
	m := aclChange()
	m.DNSPort = 5444

	cfg := `{"inbounds":[{"type":"direct","tag":"dns-in","listen":"127.0.0.1","listen_port":5444}],` +
		`"experimental":{"clash_api":{"external_controller":"127.0.0.1:9090"}}}`

	tests := []struct {
		name string
		cfg  string
	}{
		{"dns-in on the new port does not answer", cfg},
		{"no dns-in on the new port in the config", configWithDNSIn(5333)},
	}

	for _, tt := range tests {
		t.Run(tt.name, func(t *testing.T) {
			h := newPlaneHarness(t, failingProber{}, tt.cfg, slog.New(slog.DiscardHandler))
			t.Cleanup(h.plane.Close)

			if _, err := h.plane.Start(t.Context(), m, "", admin); err != nil {
				t.Fatalf("dataplane change: %v", err)
			}

			tx := h.waitPlane(t, apply.PhaseRolledBack)
			h.plane.Close()

			if tx.ReasonCode != apply.ReasonDNSProbeFailed {
				t.Errorf("code %q, expected %q", tx.ReasonCode, apply.ReasonDNSProbeFailed)
			}
			if _, restored := h.editor.counts(); restored != 1 {
				t.Errorf("rollbacks %d, expected one", restored)
			}
			if got := h.reloader.count(); got != 2 {
				t.Errorf("reload %d times, expected two", got)
			}
		})
	}
}

func TestPlaneReasonFollowsLang(t *testing.T) {
	m := aclChange()
	m.DNSPort = 5444

	for lang, want := range map[locale.Lang]string{
		locale.English: "the configuration has no DNS listener on port 5444",
		locale.Russian: "в конфиге не настроен приём DNS-запросов на порту 5444",
	} {
		t.Run(string(lang), func(t *testing.T) {
			h := newPlaneHarness(t, failingProber{}, configWithDNSIn(5333), slog.New(slog.DiscardHandler))
			h.plane.Close()
			h.plane = apply.NewPlane(h.manager, h.editor, h.reloader, h.pstore, h.health, h.clock, slog.New(slog.DiscardHandler), apply.PlaneOptions{
				Window:       window,
				CycleTimeout: cycleTimeout,
				DNS:          failingProber{},
				Lang:         lang,
			})
			t.Cleanup(h.plane.Close)

			if _, err := h.plane.Start(t.Context(), m, "", admin); err != nil {
				t.Fatalf("dataplane change: %v", err)
			}

			if tx := h.waitPlane(t, apply.PhaseRolledBack); tx.Reason != want {
				t.Errorf("reason %q, want %q", tx.Reason, want)
			}
		})
	}
}

func TestPlaneMissingChainsRollBack(t *testing.T) {
	h := newPlaneHarness(t, nil, validConfig, slog.New(slog.DiscardHandler))
	t.Cleanup(h.plane.Close)
	h.editor.chains = []string{"metabox_redirect"}

	if _, err := h.plane.Start(t.Context(), aclChange(), "", admin); err != nil {
		t.Fatalf("dataplane change: %v", err)
	}

	if tx := h.waitPlane(t, apply.PhaseRolledBack); tx.ReasonCode != apply.ReasonInterceptionMissing {
		t.Errorf("code %q, expected %q", tx.ReasonCode, apply.ReasonInterceptionMissing)
	}
}

// The chains stand, but the service misses its route or dnsmasq fragment: interception
// would silently stop, so the change rolls back.
func TestPlaneBrokenRoutingRollsBack(t *testing.T) {
	h := newPlaneHarness(t, nil, validConfig, slog.New(slog.DiscardHandler))
	t.Cleanup(h.plane.Close)
	h.reloader.checkErr = errors.New("service dataplane_check: exit code 1, no local route in table 100")

	if _, err := h.plane.Start(t.Context(), aclChange(), "", admin); err != nil {
		t.Fatalf("dataplane change: %v", err)
	}

	if tx := h.waitPlane(t, apply.PhaseRolledBack); tx.ReasonCode != apply.ReasonInterceptionMissing {
		t.Errorf("code %q, expected %q", tx.ReasonCode, apply.ReasonInterceptionMissing)
	}
}

// With the model disabled there is no route or fragment to look for.
func TestPlaneDisabledSkipsRoutingCheck(t *testing.T) {
	h := newPlaneHarness(t, nil, validConfig, slog.New(slog.DiscardHandler))
	t.Cleanup(h.plane.Close)
	h.editor.chains = nil
	h.reloader.checkErr = errors.New("must not be called")

	m := aclChange()
	m.Enabled = false

	if _, err := h.plane.Start(t.Context(), m, "", admin); err != nil {
		t.Fatalf("dataplane change: %v", err)
	}

	h.waitPlane(t, apply.PhaseAwaitingConfirm)

	h.reloader.mu.Lock()
	defer h.reloader.mu.Unlock()

	if h.reloader.checks != 0 {
		t.Errorf("routing checked %d times with the model disabled", h.reloader.checks)
	}
}

func TestPlaneInvalidModelReservesNothing(t *testing.T) {
	h := newPlaneHarness(t, nil, validConfig, slog.New(slog.DiscardHandler))
	t.Cleanup(h.plane.Close)

	m := aclChange()
	m.SourceIP = []string{"not-an-ip"}

	_, err := h.plane.Start(t.Context(), m, "", admin)
	if _, ok := errors.AsType[*dataplane.InvalidError](err); !ok {
		t.Fatalf("got %v, expected InvalidError", err)
	}

	if _, err := h.manager.Start(t.Context(), []byte(validConfig), apply.Lists{}, "", ""); err != nil {
		t.Errorf("after the rejected model the config apply is busy: %v", err)
	}
}

// The section was edited over SSH after the panel read the model: a change from a
// stale base is rejected before the write and does not take the apply.
func TestPlaneStaleBase(t *testing.T) {
	h := newPlaneHarness(t, nil, validConfig, slog.New(slog.DiscardHandler))
	t.Cleanup(h.plane.Close)

	stale := previousSection().Sum()

	h.editor.mu.Lock()
	h.editor.section.Options["source_ip"] = []string{"192.168.1.30"}
	edited := h.editor.section.Sum()
	h.editor.mu.Unlock()

	if _, err := h.plane.Start(t.Context(), aclChange(), stale, admin); !errors.Is(err, apply.ErrDataplaneModified) {
		t.Fatalf("got %v, expected ErrDataplaneModified", err)
	}

	if written, _ := h.editor.counts(); written != 0 {
		t.Errorf("UCI writes %d after the failure, expected none", written)
	}
	if h.pstore.saved() != nil {
		t.Error("the rejected change left state on disk")
	}

	if _, err := h.plane.Start(t.Context(), aclChange(), edited, admin); err != nil {
		t.Fatalf("change from a fresh base: %v", err)
	}

	h.waitPlane(t, apply.PhaseAwaitingConfirm)

	if written, _ := h.editor.counts(); written != 1 {
		t.Errorf("UCI writes %d, expected one", written)
	}
}

func TestPlaneAndApplyAreExclusive(t *testing.T) {
	t.Run("dataplane during a running config apply", func(t *testing.T) {
		h := newPlaneHarness(t, nil, validConfig, slog.New(slog.DiscardHandler))
		t.Cleanup(h.plane.Close)

		if _, err := h.manager.Start(t.Context(), []byte(validConfig), apply.Lists{}, "", ""); err != nil {
			t.Fatalf("apply: %v", err)
		}
		h.waitWindow(t)

		if _, err := h.plane.Start(t.Context(), aclChange(), "", admin); !errors.Is(err, apply.ErrBusy) {
			t.Errorf("got %v, expected ErrBusy", err)
		}
		if written, _ := h.editor.counts(); written != 0 {
			t.Error("model written during a running config apply")
		}
	})

	t.Run("config during a running dataplane change", func(t *testing.T) {
		h := newPlaneHarness(t, nil, validConfig, slog.New(slog.DiscardHandler))
		t.Cleanup(h.plane.Close)

		tx, err := h.plane.Start(t.Context(), aclChange(), "", admin)
		if err != nil {
			t.Fatalf("dataplane change: %v", err)
		}
		h.waitWindow(t)
		h.waitPlane(t, apply.PhaseAwaitingConfirm)

		if _, err := h.manager.Start(t.Context(), []byte(validConfig), apply.Lists{}, "", ""); !errors.Is(err, apply.ErrBusy) {
			t.Errorf("got %v, expected ErrBusy", err)
		}

		if _, err := h.plane.Confirm(t.Context(), tx.ID); err != nil {
			t.Fatalf("confirm: %v", err)
		}

		if _, err := h.manager.Start(t.Context(), []byte(validConfig), apply.Lists{}, "", ""); err != nil {
			t.Errorf("after confirm the config apply is busy: %v", err)
		}
	})
}

// The daemon crashed in the window: awaiting_confirm is on disk. The next start raises the window
// again, and without confirmation the previous model returns.
func TestPlaneReplayAfterCrashInWindow(t *testing.T) {
	h := newPlaneHarness(t, nil, validConfig, slog.New(slog.DiscardHandler))

	if _, err := h.plane.Start(t.Context(), aclChange(), "", admin); err != nil {
		t.Fatalf("dataplane change: %v", err)
	}
	h.waitWindow(t)
	h.waitPlane(t, apply.PhaseAwaitingConfirm)
	h.plane.Close()

	if h.pstore.saved() == nil {
		t.Fatal("daemon stop within the window left no state")
	}

	// A new daemon lifetime: its own Manager, the same disk and the same UCI.
	h.harness = newHarness(t)
	h.plane = h.newPlane(nil, slog.New(slog.DiscardHandler))
	t.Cleanup(h.plane.Close)

	if err := h.plane.Replay(t.Context()); err != nil {
		t.Fatalf("replay: %v", err)
	}

	if got := h.waitWindow(t); got != window {
		t.Errorf("restored window %v, expected %v", got, window)
	}

	if _, err := h.manager.Start(t.Context(), []byte(validConfig), apply.Lists{}, "", ""); !errors.Is(err, apply.ErrBusy) {
		t.Errorf("in the restored window the config apply is not busy: %v", err)
	}

	h.clock.fire()
	h.plane.Close()

	if got := h.plane.Current().Phase; got != apply.PhaseRolledBack {
		t.Errorf("phase %q, expected rollback", got)
	}
	if _, restored := h.editor.counts(); restored != 1 {
		t.Errorf("rollbacks %d, expected one", restored)
	}
	if h.pstore.saved() != nil {
		t.Error("state stayed on disk after rollback")
	}
}

// Power lost inside the window rollback after the snapshot was written back: the section is
// the previous one while dataplane.json still holds the window. Restoring the window would let
// Confirm keep the previous section as the confirmed change, so the rollback is finished.
func TestPlaneReplayFinishesRollbackInterruptedInWindow(t *testing.T) {
	h := newPlaneHarness(t, nil, validConfig, slog.New(slog.DiscardHandler))

	if _, err := h.plane.Start(t.Context(), aclChange(), "", admin); err != nil {
		t.Fatalf("dataplane change: %v", err)
	}
	h.waitWindow(t)
	h.waitPlane(t, apply.PhaseAwaitingConfirm)

	// The state removal does not reach the disk: the record of the window outlives Restore.
	h.pstore.mu.Lock()
	h.pstore.clearErr = errors.New("питание пропало")
	h.pstore.mu.Unlock()

	h.clock.fire()
	h.waitPlane(t, apply.PhaseRolledBack)
	h.plane.Close()

	var saved apply.Transaction
	if err := json.Unmarshal(h.pstore.saved(), &saved); err != nil {
		t.Fatalf("parsing state: %v", err)
	}
	if saved.Phase != apply.PhaseAwaitingConfirm {
		t.Fatalf("state on disk in phase %q, expected the window", saved.Phase)
	}
	if section, _ := h.editor.Snapshot(t.Context()); !section.Equal(previousSection()) {
		t.Fatalf("section %+v, expected the previous one written back", section)
	}

	// A new daemon lifetime: its own Manager, the same disk and the same UCI.
	h.pstore.mu.Lock()
	h.pstore.clearErr = nil
	h.pstore.mu.Unlock()
	h.harness = newHarness(t)
	h.plane = h.newPlane(nil, slog.New(slog.DiscardHandler))
	t.Cleanup(h.plane.Close)

	if err := h.plane.Replay(t.Context()); err != nil {
		t.Fatalf("replay: %v", err)
	}

	if got := h.plane.Current().Phase; got != apply.PhaseRolledBack {
		t.Errorf("phase %q, expected the rollback finished", got)
	}
	if _, restored := h.editor.counts(); restored != 2 {
		t.Errorf("rollbacks %d, expected the replay to repeat the interrupted one", restored)
	}
	if h.reloader.count() != 3 {
		t.Errorf("reload %d times, expected the change, the rollback and its replay", h.reloader.count())
	}
	if h.pstore.saved() != nil {
		t.Error("state stayed on disk after the replay")
	}
	if _, err := h.manager.Start(t.Context(), []byte(validConfig), apply.Lists{}, "", ""); err != nil {
		t.Errorf("after the finished rollback the config apply is busy: %v", err)
	}
}

func TestPlaneReplay(t *testing.T) {
	tests := []struct {
		name         string
		state        string
		section      dataplane.Snapshot
		wantRestored int
	}{
		{
			name:         "window expired",
			state:        `{"id":"x","phase":"awaiting_confirm","window":0,"previous":{"exists":false}}`,
			section:      previousSection(),
			wantRestored: 1,
		},
		{
			name:         "interrupted after the write",
			state:        `{"id":"x","phase":"applying","window":60000000000,"previous":{"exists":false}}`,
			section:      previousSection(),
			wantRestored: 1,
		},
		{
			name:         "interrupted before the write",
			state:        `{"id":"x","phase":"applying","window":60000000000,"previous":{"exists":false}}`,
			section:      dataplane.Snapshot{},
			wantRestored: 0,
		},
		{
			name:         "finished phase",
			state:        `{"id":"x","phase":"confirmed","window":0,"previous":{"exists":false}}`,
			section:      previousSection(),
			wantRestored: 0,
		},
	}

	for _, tt := range tests {
		t.Run(tt.name, func(t *testing.T) {
			h := newPlaneHarness(t, nil, validConfig, slog.New(slog.DiscardHandler))
			t.Cleanup(h.plane.Close)
			h.editor.section = tt.section
			h.pstore.state = []byte(tt.state)

			if err := h.plane.Replay(t.Context()); err != nil {
				t.Fatalf("replay: %v", err)
			}

			if _, restored := h.editor.counts(); restored != tt.wantRestored {
				t.Errorf("rollbacks %d, expected %d", restored, tt.wantRestored)
			}
			if h.reloader.count() != tt.wantRestored {
				t.Errorf("reload %d times, expected %d", h.reloader.count(), tt.wantRestored)
			}
			if h.pstore.saved() != nil {
				t.Error("state stayed on disk")
			}
			if h.plane.Current().Active() {
				t.Errorf("after the replay the transaction is active: %+v", h.plane.Current())
			}
		})
	}
}

// The daemon stops in the middle of a dataplane step: no rollback in the dying process,
// the state stays for the next start. A model that was not written is cleared by the
// replay; a written one is rolled back.
func TestPlaneCloseDuringStepLeavesReplayableState(t *testing.T) {
	tests := []struct {
		name    string
		hold    func(h *planeHarness) (started, release chan struct{})
		written bool
	}{
		{"write", func(h *planeHarness) (chan struct{}, chan struct{}) { return h.editor.hold("Write") }, false},
		{"reload", func(h *planeHarness) (chan struct{}, chan struct{}) { return h.reloader.hold("Reload") }, true},
	}

	for _, tt := range tests {
		t.Run(tt.name, func(t *testing.T) {
			h := newPlaneHarness(t, nil, validConfig, slog.New(slog.DiscardHandler))
			started, _ := tt.hold(h)

			tx, err := h.plane.Start(t.Context(), aclChange(), "", admin)
			if err != nil {
				t.Fatalf("dataplane change: %v", err)
			}
			entered(t, started)

			h.plane.Close()

			if _, restored := h.editor.counts(); restored != 0 {
				t.Errorf("rollbacks %d in the stopping daemon, expected none", restored)
			}
			if got := h.plane.Current().Phase; got != apply.PhaseApplying {
				t.Errorf("phase %q after the stop, expected applying", got)
			}

			var saved apply.Transaction
			if err := json.Unmarshal(h.pstore.saved(), &saved); err != nil {
				t.Fatalf("parsing state: %v", err)
			}
			if saved.ID != tx.ID || saved.Phase != apply.PhaseApplying {
				t.Fatalf("state on disk %+v, expected the applying transaction %s", saved, tx.ID)
			}

			// A new daemon lifetime: its own Manager, the same disk and the same UCI.
			h.harness = newHarness(t)
			h.plane = h.newPlane(nil, slog.New(slog.DiscardHandler))
			t.Cleanup(h.plane.Close)

			if err := h.plane.Replay(t.Context()); err != nil {
				t.Fatalf("replay: %v", err)
			}

			written, restored := h.editor.counts()
			if (restored == 1) != tt.written {
				t.Errorf("replay rolled back %d times with %d writes, expected a rollback: %v", restored, written, tt.written)
			}
			if h.pstore.saved() != nil {
				t.Error("state stayed on disk after the replay")
			}
			if h.plane.Current().Active() {
				t.Errorf("after the replay the transaction is active: %+v", h.plane.Current())
			}
		})
	}
}
