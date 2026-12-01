package httpapi_test

import (
	"context"
	"encoding/json"
	"net/http"
	"net/http/httptest"
	"testing"

	"metabox/internal/diag"
	"metabox/internal/httpapi"
)

type fakeServiceDiag struct {
	report      diag.ServiceReport
	probeReport diag.ServiceProbeReport
	err         error
	lastTarget  diag.ServiceTarget
	lastProbe   diag.ServiceProbeRequest
	targetCalls int
	probeCalls  int
}

func (f *fakeServiceDiag) Service(_ context.Context, target diag.ServiceTarget) (diag.ServiceReport, error) {
	f.targetCalls++
	f.lastTarget = target
	if f.err != nil {
		return diag.ServiceReport{}, f.err
	}

	return f.report, nil
}

func (f *fakeServiceDiag) ProbeService(_ context.Context, req diag.ServiceProbeRequest) (diag.ServiceProbeReport, error) {
	f.probeCalls++
	f.lastProbe = req
	if f.err != nil {
		return diag.ServiceProbeReport{}, f.err
	}

	return f.probeReport, nil
}

func TestServiceDiag(t *testing.T) {
	svc := &fakeServiceDiag{
		report: diag.ServiceReport{
			Status: diag.TargetResolved,
			Rule: &diag.ServiceRuleContext{
				Index:    1,
				ETag:     `"abc"`,
				Services: []string{"youtube"},
				Action:   "route",
				Outbound: "proxy",
			},
			Observations: &diag.ServiceObservations{
				Status:  diag.ObservationNone,
				Matches: []diag.ServiceObservation{},
			},
		},
	}

	srv := httptest.NewServer(httpapi.NewServer(
		&fakeApplier{},
		fakeReader{},
		testLogger(t),
		httpapi.Options{Version: "test", ServiceDiag: svc},
	))
	t.Cleanup(srv.Close)

	got := request(t, srv, http.MethodGet, `/api/diag/service?etag=%22abc%22&index=1&service=youtube&draft=false`, "", nil)
	if got.status != http.StatusOK {
		t.Fatalf("status: got %d, want 200 (%s)", got.status, got.body)
	}
	if svc.targetCalls != 1 || svc.lastTarget.ETag != `"abc"` || svc.lastTarget.Index == nil || *svc.lastTarget.Index != 1 || svc.lastTarget.Service != "youtube" || svc.lastTarget.Draft {
		t.Errorf("parsed target: %+v", svc.lastTarget)
	}
	if got.header.Get("Cache-Control") != "no-store" {
		t.Errorf("cache-control: got %q, want no-store", got.header.Get("Cache-Control"))
	}

	var parsed diag.ServiceReport
	if err := json.Unmarshal([]byte(got.body), &parsed); err != nil {
		t.Fatalf("unmarshal: %v", err)
	}
	if parsed.Status != diag.TargetResolved || parsed.Rule == nil || parsed.Rule.Outbound != "proxy" {
		t.Errorf("parsed body: %+v", parsed)
	}

	t.Run("invalid query parameters return 400 diag_query_invalid", func(t *testing.T) {
		for _, path := range []string{
			"/api/diag/service?index=notanint",
			"/api/diag/service?draft=maybe",
		} {
			resp := request(t, srv, http.MethodGet, path, "", nil)
			if resp.status != http.StatusBadRequest {
				t.Errorf("%s: status %d, want 400", path, resp.status)
			}
			var errBody struct {
				Code string `json:"code"`
			}
			if err := json.Unmarshal([]byte(resp.body), &errBody); err != nil || errBody.Code != "diag_query_invalid" {
				t.Errorf("%s: body %q", path, resp.body)
			}
		}
	})

	t.Run("POST /api/diag/service/probe forwards request and sets no-store", func(t *testing.T) {
		svc.probeReport = diag.ServiceProbeReport{
			Target:    svc.report,
			CheckedAt: "2026-11-30T12:00:00Z",
			Probes: []diag.ServiceProbeResult{
				{
					Scope:       diag.ProbeScopeRouterRouted,
					Protocol:    diag.ProbeProtocolTCPHTTPS,
					Status:      diag.ProbeStatusObserved,
					Method:      diag.ProbeMethodBoundSOCKS5,
					Source:      "router",
					Path:        "proxy",
					Observed:    "203.0.113.50",
					Attribution: diag.AttributionIPReflectorOnly,
				},
			},
		}

		resp := request(t, srv, http.MethodPost, "/api/diag/service/probe", srv.URL, []byte(`{"index":1,"service":"youtube","direct":true}`))
		if resp.status != http.StatusOK {
			t.Fatalf("probe status: got %d, want 200: %s", resp.status, resp.body)
		}
		if resp.header.Get("Cache-Control") != "no-store" {
			t.Errorf("probe cache-control: got %q, want no-store", resp.header.Get("Cache-Control"))
		}
		if svc.probeCalls != 1 || svc.lastProbe.Target.Index == nil || *svc.lastProbe.Target.Index != 1 || !svc.lastProbe.Direct {
			t.Errorf("forwarded probe request: %+v (calls=%d)", svc.lastProbe, svc.probeCalls)
		}

		bad := request(t, srv, http.MethodPost, "/api/diag/service/probe", srv.URL, []byte(`{bad json`))
		if bad.status != http.StatusBadRequest {
			t.Errorf("bad body status: got %d, want 400", bad.status)
		}
	})
}

func TestServiceDiagAbsent(t *testing.T) {
	srv := httptest.NewServer(httpapi.NewServer(
		&fakeApplier{},
		fakeReader{},
		testLogger(t),
		httpapi.Options{Version: "test"},
	))
	t.Cleanup(srv.Close)

	got := request(t, srv, http.MethodGet, "/api/diag/service?service=youtube", "", nil)
	if got.status != http.StatusNotFound {
		t.Errorf("status: got %d, want 404", got.status)
	}
}
