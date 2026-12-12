package httpapi_test

import (
	"context"
	"encoding/json"
	"net/http"
	"net/http/httptest"
	"testing"

	"metabox/internal/contract"
	"metabox/internal/diag"
	"metabox/internal/httpapi"
)

type fakeDiagBundler struct {
	lastReq diag.BundleRequest
	bundle  contract.DiagnosticBundle
}

func (f *fakeDiagBundler) Assemble(_ context.Context, req diag.BundleRequest) contract.DiagnosticBundle {
	f.lastReq = req
	return f.bundle
}

func TestDiagBundleAndTraceRoutes(t *testing.T) {
	bundler := &fakeDiagBundler{
		bundle: contract.DiagnosticBundle{
			Kind:          "metabox.diagnostic-bundle",
			BundleVersion: 1,
			Restorable:    false,
			System:        contract.DiagnosticSystemSection{Status: contract.DiagnosticSectionOK},
			Settings:      contract.DiagnosticSettingsSection{Status: contract.DiagnosticSectionOK},
			Diagnostics:   contract.DiagnosticChecksSection{Status: contract.DiagnosticSectionOK},
			Network:       contract.DiagnosticNetworkSection{Status: contract.DiagnosticSectionOK},
			Config:        contract.DiagnosticConfigSection{Status: contract.DiagnosticSectionOK},
			Logs:          contract.DiagnosticLogsSection{Status: contract.DiagnosticSectionOK},
		},
	}
	tracer := diag.NewTracer(nil, diag.TracerOptions{})
	defer tracer.Close()

	srv := httptest.NewServer(httpapi.NewServer(
		&fakeApplier{},
		fakeReader{},
		testLogger(t),
		httpapi.Options{
			Version:    "test",
			DiagBundle: bundler,
			DiagTrace:  tracer,
		},
	))
	t.Cleanup(srv.Close)

	t.Run("GET /api/diag/bundle parses query and sets no-store", func(t *testing.T) {
		res := request(t, srv, http.MethodGet, "/api/diag/bundle?lines=150&level=warn&proxy=node-a&trace=true", "", nil)

		if res.status != http.StatusOK {
			t.Fatalf("status = %d, want 200 (%s)", res.status, res.body)
		}
		if got := res.header.Get("Cache-Control"); got != "no-store" {
			t.Errorf("Cache-Control = %q, want no-store", got)
		}
		if bundler.lastReq.Lines != 150 || bundler.lastReq.Proxy != "node-a" || !bundler.lastReq.IncludeTrace {
			t.Errorf("unexpected bundle request: %+v", bundler.lastReq)
		}

		var got contract.DiagnosticBundle
		if err := json.Unmarshal([]byte(res.body), &got); err != nil {
			t.Fatalf("decode bundle: %v", err)
		}
		if got.Kind != "metabox.diagnostic-bundle" || got.Restorable {
			t.Errorf("unexpected bundle envelope: %+v", got)
		}
	})

	t.Run("GET /api/diag/bundle rejects bad query", func(t *testing.T) {
		for _, path := range []string{
			"/api/diag/bundle?lines=0",
			"/api/diag/bundle?lines=1001",
			"/api/diag/bundle?level=invalid",
			"/api/diag/bundle?trace=maybe",
		} {
			res := request(t, srv, http.MethodGet, path, "", nil)
			if res.status != http.StatusBadRequest {
				t.Errorf("GET %s status = %d, want 400", path, res.status)
			}
		}
	})

	t.Run("trace start, conflict, stop, and delete lifecycle", func(t *testing.T) {
		res := request(t, srv, http.MethodGet, "/api/diag/trace", "", nil)
		var st contract.DiagnosticTraceStatus
		if err := json.Unmarshal([]byte(res.body), &st); err != nil {
			t.Fatalf("decode status: %v", err)
		}
		if st.State != contract.DiagnosticTraceIdle {
			t.Fatalf("initial state = %s, want idle", st.State)
		}

		bad := request(t, srv, http.MethodPost, "/api/diag/trace", srv.URL, []byte(`{"duration_seconds":5}`))
		if bad.status != http.StatusBadRequest {
			t.Fatalf("invalid duration status = %d, want 400", bad.status)
		}

		start := request(t, srv, http.MethodPost, "/api/diag/trace", srv.URL, []byte(`{"duration_seconds":30}`))
		if start.status != http.StatusOK {
			t.Fatalf("start status = %d, want 200 (%s)", start.status, start.body)
		}
		if err := json.Unmarshal([]byte(start.body), &st); err != nil {
			t.Fatalf("decode start: %v", err)
		}
		if st.State != contract.DiagnosticTraceRecording || st.DurationSeconds != 30 {
			t.Fatalf("started status = %+v", st)
		}

		conflict := request(t, srv, http.MethodPost, "/api/diag/trace", srv.URL, []byte(`{"duration_seconds":30}`))
		var apiErr contract.Error
		_ = json.Unmarshal([]byte(conflict.body), &apiErr)
		if conflict.status != http.StatusConflict || apiErr.Code != contract.ErrTraceInProgress {
			t.Fatalf("conflict = %d %q, want 409 trace_in_progress", conflict.status, apiErr.Code)
		}

		stop := request(t, srv, http.MethodPost, "/api/diag/trace/stop", srv.URL, nil)
		if stop.status != http.StatusOK {
			t.Fatalf("stop status = %d, want 200", stop.status)
		}
		_ = json.Unmarshal([]byte(stop.body), &st)
		if st.State != contract.DiagnosticTraceCaptured {
			t.Fatalf("stopped state = %s, want captured", st.State)
		}

		del := request(t, srv, http.MethodDelete, "/api/diag/trace", srv.URL, nil)
		if del.status != http.StatusNoContent {
			t.Fatalf("delete status = %d, want 204", del.status)
		}

		after := request(t, srv, http.MethodGet, "/api/diag/trace", "", nil)
		_ = json.Unmarshal([]byte(after.body), &st)
		if st.State != contract.DiagnosticTraceIdle {
			t.Fatalf("after delete state = %s, want idle", st.State)
		}
	})
}
