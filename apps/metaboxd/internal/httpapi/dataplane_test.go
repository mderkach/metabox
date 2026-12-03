package httpapi_test

import (
	"bytes"
	"context"
	"encoding/json"
	"io"
	"net"
	"net/http"
	"net/http/httptest"
	"net/netip"
	"slices"
	"strings"
	"sync"
	"testing"
	"time"

	"metabox/internal/apply"
	"metabox/internal/auth"
	"metabox/internal/contract"
	"metabox/internal/dataplane"
	"metabox/internal/httpapi"
)

type fakeDataplane struct {
	snap    dataplane.Snapshot
	err     error
	applied bool
	reason  dataplane.AppliedReason
}

func (f fakeDataplane) Snapshot(context.Context) (dataplane.Snapshot, error) { return f.snap, f.err }

func (f fakeDataplane) Applied(context.Context) (bool, dataplane.AppliedReason, error) {
	return f.applied, f.reason, nil
}

func newDataplaneServer(t *testing.T, plane httpapi.DataplaneReader) *httptest.Server {
	t.Helper()

	srv := httptest.NewServer(httpapi.NewServer(&fakeApplier{}, fakeReader{}, testLogger(t), httpapi.Options{
		Version:   "test",
		Dataplane: plane,
	}))
	t.Cleanup(srv.Close)

	return srv
}

func TestDataplaneModel(t *testing.T) {
	srv := newDataplaneServer(t, fakeDataplane{reason: dataplane.NFTUnavailable})

	got := request(t, srv, http.MethodGet, "/api/dataplane", "", nil)
	if got.status != http.StatusOK {
		t.Fatalf("code %d, body %s", got.status, got.body)
	}

	if etag := got.header.Get("ETag"); etag != `"`+(dataplane.Snapshot{}).Sum()+`"` {
		t.Errorf("ETag %q, expected the section fingerprint", etag)
	}

	var body contract.Dataplane
	got.decode(t, &body)

	if body.Model.RedirectPort != 5331 || body.Applied || body.AppliedReason != contract.NFTUnavailable {
		t.Errorf("response %+v", body)
	}
}

func TestDataplaneInvalid(t *testing.T) {
	fields := []dataplane.FieldError{{Field: "acl_mode", Value: "some", Reason: dataplane.ReasonInvalid}}
	srv := newDataplaneServer(t, fakeDataplane{snap: dataplane.Snapshot{
		Exists: true, Type: "dataplane", Options: map[string][]string{"acl_mode": {"some"}},
	}})

	got := request(t, srv, http.MethodGet, "/api/dataplane", "", nil)
	if got.status != http.StatusUnprocessableEntity {
		t.Fatalf("code %d, body %s", got.status, got.body)
	}

	var body struct {
		Code    contract.ErrorCode        `json:"code"`
		Details contract.DataplaneDetails `json:"details"`
	}
	got.decode(t, &body)

	want := contract.FieldError{Field: fields[0].Field, Value: fields[0].Value, Reason: contract.FieldReason(fields[0].Reason)}
	if body.Code != contract.ErrDataplaneInvalid || len(body.Details.Fields) != 1 || body.Details.Fields[0] != want {
		t.Errorf("failure %+v", body)
	}
}

func TestDataplaneWithoutReader(t *testing.T) {
	srv := newDataplaneServer(t, nil)

	if got := request(t, srv, http.MethodGet, "/api/dataplane", "", nil); got.status != http.StatusNotFound {
		t.Errorf("without a reader the handler answered %d", got.status)
	}
}

type fakePlaneApplier struct {
	mu           sync.Mutex
	current      apply.Transaction
	startErr     error
	previewErr   error
	previewCalls int
	model        dataplane.Model
	base         string
	client       apply.PlaneClient
}

func (f *fakePlaneApplier) Preview(_ context.Context, m dataplane.Model, base string, client apply.PlaneClient) (apply.InterceptionImpact, error) {
	f.mu.Lock()
	defer f.mu.Unlock()

	f.previewCalls++
	f.model, f.base, f.client = m, base, client

	return apply.InterceptionImpact{Status: apply.ImpactUnknown, Reason: apply.ImpactUnavailableAddress}, f.previewErr
}

func (f *fakePlaneApplier) Start(_ context.Context, m dataplane.Model, base string, client apply.PlaneClient) (apply.PlaneStart, error) {
	f.mu.Lock()
	defer f.mu.Unlock()

	if f.startErr != nil {
		return apply.PlaneStart{}, f.startErr
	}

	f.model, f.base, f.client = m, base, client
	f.current = apply.Transaction{ID: "plane-1", Phase: apply.PhaseApplying, Window: time.Minute}

	return apply.PlaneStart{
		Transaction: f.current,
		Impact:      apply.InterceptionImpact{Status: apply.ImpactUnknown, Reason: apply.ImpactUnavailableAddress},
	}, nil
}

func (f *fakePlaneApplier) Confirm(_ context.Context, id string) (apply.Transaction, error) {
	f.mu.Lock()
	defer f.mu.Unlock()

	if id != f.current.ID {
		return apply.Transaction{}, apply.ErrUnknownTransaction
	}

	f.current.Phase = apply.PhaseConfirmed

	return f.current, nil
}

func (f *fakePlaneApplier) Current() apply.Transaction {
	f.mu.Lock()
	defer f.mu.Unlock()

	return f.current
}

func newPlaneServer(t *testing.T, plane httpapi.PlaneApplier) *httptest.Server {
	t.Helper()

	srv := httptest.NewServer(httpapi.NewServer(&fakeApplier{}, fakeReader{}, testLogger(t), httpapi.Options{
		Version:   "test",
		Dataplane: fakeDataplane{},
		Plane:     plane,
	}))
	t.Cleanup(srv.Close)

	return srv
}

func TestDataplaneChangeCycle(t *testing.T) {
	plane := &fakePlaneApplier{}
	srv := newPlaneServer(t, plane)

	model := dataplane.Defaults()
	model.SourceIP = []string{"192.168.1.10"}

	body, err := json.Marshal(struct {
		Model dataplane.Model `json:"model"`
	}{model})
	if err != nil {
		t.Fatal(err)
	}

	etag := request(t, srv, http.MethodGet, "/api/dataplane", "", nil).header.Get("ETag")

	got := putDataplane(t, srv, etag, body)
	if got.status != http.StatusAccepted {
		t.Fatalf("code %d, body %s", got.status, got.body)
	}

	var accepted contract.DataplaneApply
	got.decode(t, &accepted)

	if accepted.Impact != (contract.InterceptionImpact{Status: contract.ImpactUnknown, Reason: contract.ImpactUnavailableAddress}) {
		t.Errorf("apply assessment %+v", accepted.Impact)
	}
	if got.header.Get("Cache-Control") != "no-store" {
		t.Errorf("cache-control %q, want no-store", got.header.Get("Cache-Control"))
	}
	tx := accepted.Transaction

	if tx.ID != "plane-1" || !slices.Equal(plane.model.SourceIP, model.SourceIP) {
		t.Errorf("transaction %+v, model %+v", tx, plane.model)
	}
	if want := (dataplane.Snapshot{}).Sum(); plane.base != want {
		t.Errorf("change base %q, expected the fingerprint from ETag %q", plane.base, want)
	}
	if !plane.client.Peer.IsLoopback() {
		t.Errorf("client address %v, expected the request address", plane.client)
	}

	var status contract.Status
	request(t, srv, http.MethodGet, "/api/status", "", nil).decode(t, &status)

	if status.DataplaneTransaction == nil || status.DataplaneTransactionHref != "/api/dataplane/apply/plane-1" {
		t.Errorf("status without a dataplane change: %+v", status)
	}
	if status.Transaction != nil {
		t.Error("dataplane change shown as a config transaction")
	}

	state := request(t, srv, http.MethodGet, "/api/dataplane/apply/plane-1", "", nil)
	if state.status != http.StatusOK {
		t.Errorf("state: code %d", state.status)
	}
	expectNoImpact(t, state)

	if got := request(t, srv, http.MethodGet, "/api/dataplane/apply/other", "", nil); got.status != http.StatusNotFound {
		t.Errorf("foreign transaction: code %d", got.status)
	}

	got = request(t, srv, http.MethodPost, "/api/dataplane/apply/plane-1/confirm", srv.URL, nil)
	if got.status != http.StatusOK {
		t.Fatalf("confirm: code %d, body %s", got.status, got.body)
	}

	expectNoImpact(t, got)
	got.decode(t, &tx)
	if tx.Phase != contract.PhaseConfirmed {
		t.Errorf("phase %q, expected confirmation", tx.Phase)
	}
}

func TestDataplaneChangeRejected(t *testing.T) {
	tests := []struct {
		name     string
		startErr error
		body     string
		status   int
		code     contract.ErrorCode
	}{
		{"body is not JSON", nil, "{", http.StatusBadRequest, contract.ErrDataplaneInvalid},
		{
			"model not accepted", &dataplane.InvalidError{Fields: []dataplane.FieldError{{Field: "dns_port", Reason: dataplane.ReasonOutOfRange}}},
			`{"model":{}}`, http.StatusUnprocessableEntity, contract.ErrDataplaneInvalid,
		},
		{"a config apply is running", apply.ErrBusy, `{"model":{}}`, http.StatusConflict, contract.ErrApplyInProgress},
		{
			"section changed after reading", apply.ErrDataplaneModified, `{"model":{}}`,
			http.StatusPreconditionFailed, contract.ErrDataplaneModified,
		},
	}

	for _, tt := range tests {
		t.Run(tt.name, func(t *testing.T) {
			srv := newPlaneServer(t, &fakePlaneApplier{startErr: tt.startErr})

			got := putDataplane(t, srv, `"base"`, []byte(tt.body))
			if got.status != tt.status {
				t.Fatalf("code %d, expected %d; body %s", got.status, tt.status, got.body)
			}

			var body contract.Error
			got.decode(t, &body)

			if body.Code != tt.code {
				t.Errorf("rejection code %q, expected %q", body.Code, tt.code)
			}
		})
	}
}

func TestDataplaneChangeWithoutIfMatch(t *testing.T) {
	plane := &fakePlaneApplier{}
	srv := newPlaneServer(t, plane)

	got := request(t, srv, http.MethodPut, "/api/dataplane", srv.URL, []byte(`{"model":{}}`))
	if got.status != http.StatusPreconditionRequired {
		t.Fatalf("code %d, body %s", got.status, got.body)
	}

	var body contract.Error
	got.decode(t, &body)

	if body.Code != contract.ErrDataplaneModified {
		t.Errorf("rejection code %q, expected %q", body.Code, contract.ErrDataplaneModified)
	}
	if plane.Current().ID != "" {
		t.Error("a change without If-Match reached the transaction")
	}
}

func TestDataplaneChangeWithoutPlane(t *testing.T) {
	srv := newPlaneServer(t, nil)

	if got := putDataplane(t, srv, `"base"`, []byte(`{"model":{}}`)); got.status != http.StatusNotFound {
		t.Errorf("without a dataplane change PUT answered %d", got.status)
	}
}

func TestDataplanePreviewRequestSource(t *testing.T) {
	const address = "192.0.2.20:1234"
	cases := []struct {
		name     string
		remote   string
		local    string
		header   string
		indirect bool
		valid    bool
	}{
		{"direct IPv4", address, "192.0.2.1:8080", "", false, true},
		{"RFC forwarding header", address, "", "Forwarded", true, true},
		{"non-loopback dev proxy", address, "", "X-Forwarded-For", true, true},
		{"forwarded protocol without an address", address, "", "X-Forwarded-Proto", true, true},
		{"real IP header is only a proxy signal", address, "", "X-Real-IP", true, true},
		{"peer matches the router endpoint", address, "192.0.2.20:8080", "", true, true},
		{"unparseable peer", "invalid", "", "", false, false},
	}
	for _, tt := range cases {
		t.Run(tt.name, func(t *testing.T) {
			plane := &fakePlaneApplier{}
			srv := httpapi.NewServer(nil, nil, testLogger(t), httpapi.Options{Plane: plane})
			req := previewRequest(t, `"base"`, `{"model":{"source_ip":["192.168.1.10"]}}`)
			req.RemoteAddr = tt.remote
			if tt.local != "" {
				local := net.TCPAddrFromAddrPort(netip.MustParseAddrPort(tt.local))
				req = req.WithContext(context.WithValue(req.Context(), http.LocalAddrContextKey, local))
			}
			if tt.header != "" {
				req.Header.Set(tt.header, "192.168.1.10")
			}

			rec := httptest.NewRecorder()
			srv.ServeHTTP(rec, req)
			if rec.Code != http.StatusOK || rec.Header().Get("Cache-Control") != "no-store" {
				t.Fatalf("preview response %d headers %v body %s", rec.Code, rec.Header(), rec.Body)
			}
			var data contract.DataplanePreview
			if err := json.Unmarshal(rec.Body.Bytes(), &data); err != nil {
				t.Fatal(err)
			}
			if data.Impact != (contract.InterceptionImpact{Status: contract.ImpactUnknown, Reason: contract.ImpactUnavailableAddress}) {
				t.Errorf("preview assessment %+v", data.Impact)
			}
			if plane.previewCalls != 1 || plane.base != "base" || !slices.Equal(plane.model.SourceIP, []string{"192.168.1.10"}) {
				t.Error("preview did not receive the candidate and its base")
			}
			if plane.client.Indirect != tt.indirect || plane.client.Peer.IsValid() != tt.valid {
				t.Errorf("peer passed to preview %+v", plane.client)
			} else if tt.valid && plane.client.Peer != netip.MustParseAddrPort(tt.remote).Addr() {
				t.Errorf("peer %v came from somewhere other than the socket", plane.client.Peer)
			}
			if plane.Current().ID != "" {
				t.Error("preview started a transaction")
			}
		})
	}
}

func TestDataplanePreviewRejected(t *testing.T) {
	guard, err := auth.New(t.Context(), &memoryAuthStore{}, auth.Options{Iterations: 1000})
	if err != nil {
		t.Fatal(err)
	}
	if _, err := guard.SetPassword(t.Context(), netip.MustParseAddr("192.0.2.20"), "", "", panelPassword); err != nil {
		t.Fatal(err)
	}

	cases := []struct {
		name       string
		match      string
		body       string
		origin     string
		auth       httpapi.Guard
		previewErr error
		want       int
		calls      int
	}{
		{"missing origin", `"base"`, "{}", "", nil, nil, http.StatusForbidden, 0},
		{"foreign origin", `"base"`, "{}", "http://192.0.2.45", nil, nil, http.StatusForbidden, 0},
		{"login required", `"base"`, "{}", "http://192.0.2.1", guard, nil, http.StatusUnauthorized, 0},
		{"missing If-Match", "", "{}", "http://192.0.2.1", nil, nil, http.StatusPreconditionRequired, 0},
		{"wildcard does not identify a section", "*", "{}", "http://192.0.2.1", nil, nil, http.StatusPreconditionRequired, 0},
		{"malformed JSON", `"base"`, "{", "http://192.0.2.1", nil, nil, http.StatusBadRequest, 0},
		{"invalid model", `"base"`, "{}", "http://192.0.2.1", nil, &dataplane.InvalidError{}, http.StatusUnprocessableEntity, 1},
		{"stale model", `"stale"`, "{}", "http://192.0.2.1", nil, apply.ErrDataplaneModified, http.StatusPreconditionFailed, 1},
	}
	for _, tt := range cases {
		t.Run(tt.name, func(t *testing.T) {
			plane := &fakePlaneApplier{previewErr: tt.previewErr}
			srv := httpapi.NewServer(nil, nil, testLogger(t), httpapi.Options{Plane: plane, Auth: tt.auth})
			req := previewRequest(t, tt.match, tt.body)
			req.Header.Set("Origin", tt.origin)
			rec := httptest.NewRecorder()

			srv.ServeHTTP(rec, req)

			if rec.Code != tt.want || plane.previewCalls != tt.calls {
				t.Errorf("got status %d in %d preview calls, want %d in %d; body %s", rec.Code, plane.previewCalls, tt.want, tt.calls, rec.Body)
			}
			if plane.Current().ID != "" {
				t.Error("rejected preview started a transaction")
			}
		})
	}
}

func previewRequest(t *testing.T, ifMatch, body string) *http.Request {
	t.Helper()

	req := httptest.NewRequestWithContext(t.Context(), http.MethodPost, "http://192.0.2.1/api/dataplane/preview", strings.NewReader(body))
	req.Header.Set("If-Match", ifMatch)
	req.Header.Set("Origin", "http://192.0.2.1")

	return req
}

func expectNoImpact(t *testing.T, got response) {
	t.Helper()

	var body map[string]json.RawMessage
	got.decode(t, &body)
	if _, ok := body["interception_impact"]; ok {
		t.Error("request-scoped assessment leaked into transaction state")
	}
}

// putDataplane is PUT /api/dataplane with its own Origin and If-Match.
func putDataplane(t *testing.T, srv *httptest.Server, ifMatch string, body []byte) response {
	t.Helper()

	req, err := http.NewRequestWithContext(t.Context(), http.MethodPut, srv.URL+"/api/dataplane", bytes.NewReader(body))
	if err != nil {
		t.Fatal(err)
	}

	req.Header.Set("Origin", srv.URL)
	req.Header.Set("If-Match", ifMatch)

	resp, err := srv.Client().Do(req)
	if err != nil {
		t.Fatal(err)
	}
	defer func() {
		if err := resp.Body.Close(); err != nil {
			t.Errorf("closing the response body: %v", err)
		}
	}()

	raw, err := io.ReadAll(resp.Body)
	if err != nil {
		t.Fatal(err)
	}

	return response{status: resp.StatusCode, contentType: resp.Header.Get("Content-Type"), header: resp.Header, body: string(raw)}
}
