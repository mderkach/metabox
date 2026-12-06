package httpapi_test

import (
	"context"
	"encoding/json"
	"errors"
	"net/http"
	"net/http/httptest"
	"net/netip"
	"reflect"
	"strings"
	"sync/atomic"
	"testing"

	"metabox/internal/auth"
	"metabox/internal/contract"
	"metabox/internal/dataplane"
	"metabox/internal/httpapi"
)

type fakeNetworks func(context.Context) ([]dataplane.Network, error)

func (f fakeNetworks) Networks(ctx context.Context) ([]dataplane.Network, error) { return f(ctx) }

func TestDataplaneNetworks(t *testing.T) {
	tests := []struct {
		name     string
		networks []dataplane.Network
		want     []contract.Network
	}{
		{
			name:     "resolved VLAN and aliases",
			networks: []dataplane.Network{{Name: "guest", Device: "br-lan.20", BaseDevice: "br-lan", Aliases: []string{"guest6", "iot"}, Active: true, Role: dataplane.NetworkLocal}},
			want:     []contract.Network{{Name: "guest", Device: "br-lan.20", BaseDevice: "br-lan", Aliases: []string{"guest6", "iot"}, Active: true, Role: contract.NetworkLocal}},
		},
		{
			name:     "unknown inactive and uplink remain distinguishable",
			networks: []dataplane.Network{{Name: "unresolved", Role: dataplane.NetworkUnknown}, {Name: "wan", Device: "eth1", BaseDevice: "eth1", Active: true, Role: dataplane.NetworkUplink}},
			want:     []contract.Network{{Name: "unresolved", Aliases: []string{}, Role: contract.NetworkUnknown}, {Name: "wan", Device: "eth1", BaseDevice: "eth1", Aliases: []string{}, Active: true, Role: contract.NetworkUplink}},
		},
		{name: "empty inventory is an array", want: []contract.Network{}},
	}
	for _, tt := range tests {
		t.Run(tt.name, func(t *testing.T) {
			srv := httptest.NewServer(httpapi.NewServer(nil, nil, testLogger(t), httpapi.Options{
				Networks: fakeNetworks(func(context.Context) ([]dataplane.Network, error) { return tt.networks, nil }),
			}))
			t.Cleanup(srv.Close)

			got := request(t, srv, http.MethodGet, "/api/dataplane/networks", "", nil)
			if got.status != http.StatusOK {
				t.Fatalf("status %d, body %s", got.status, got.body)
			}
			if got.header.Get("Content-Type") != "application/json; charset=utf-8" || got.header.Get("Cache-Control") != "no-store" {
				t.Errorf("response headers %v", got.header)
			}
			var body contract.DataplaneNetworks
			got.decode(t, &body)
			if !reflect.DeepEqual(body.Networks, tt.want) {
				t.Errorf("networks %#v, want %#v", body.Networks, tt.want)
			}
		})
	}
}

func TestDataplaneNetworksRequireSession(t *testing.T) {
	guard, err := auth.New(t.Context(), &memoryAuthStore{}, auth.Options{Iterations: 1000})
	if err != nil {
		t.Fatal(err)
	}
	if _, err := guard.SetPassword(t.Context(), netip.MustParseAddr("192.0.2.20"), "", "", panelPassword); err != nil {
		t.Fatal(err)
	}
	var calls atomic.Int32
	srv := httptest.NewServer(httpapi.NewServer(nil, nil, testLogger(t), httpapi.Options{
		Auth: guard,
		Networks: fakeNetworks(func(context.Context) ([]dataplane.Network, error) {
			calls.Add(1)

			return nil, nil
		}),
	}))
	t.Cleanup(srv.Close)

	got := request(t, srv, http.MethodGet, "/api/dataplane/networks", "", nil)
	if got.status != http.StatusUnauthorized || calls.Load() != 0 {
		t.Fatalf("unauthenticated status %d, reads %d", got.status, calls.Load())
	}
	browser := newBrowser(t, srv)
	login := browser.do(http.MethodPost, "/api/auth/login", map[string]string{"password": panelPassword})
	if login.status != http.StatusNoContent {
		t.Fatalf("login status %d, body %s", login.status, login.body)
	}
	got = browser.do(http.MethodGet, "/api/dataplane/networks", nil)
	if got.status != http.StatusOK || calls.Load() != 1 {
		t.Errorf("authenticated status %d, reads %d", got.status, calls.Load())
	}
}

func TestDataplaneNetworksFailureDoesNotBlockModel(t *testing.T) {
	plane := &fakePlaneApplier{}
	srv := httptest.NewServer(httpapi.NewServer(nil, nil, testLogger(t), httpapi.Options{
		Dataplane: fakeDataplane{snap: dataplane.Snapshot{Exists: true, Type: "dataplane", Options: map[string][]string{"lan_interface": {"saved-missing"}}}},
		Plane:     plane,
		Networks: fakeNetworks(func(context.Context) ([]dataplane.Network, error) {
			return nil, errors.New("private command details")
		}),
	}))
	t.Cleanup(srv.Close)

	got := request(t, srv, http.MethodGet, "/api/dataplane/networks", "", nil)
	if got.status != http.StatusInternalServerError || strings.Contains(got.body, "private command details") {
		t.Fatalf("inventory failure status %d, body %s", got.status, got.body)
	}
	var failure contract.Error
	got.decode(t, &failure)
	if failure.Code != contract.ErrInternal {
		t.Errorf("failure code %q, want internal", failure.Code)
	}

	got = request(t, srv, http.MethodGet, "/api/dataplane", "", nil)
	if got.status != http.StatusOK {
		t.Fatalf("model status %d, body %s", got.status, got.body)
	}
	var saved contract.Dataplane
	got.decode(t, &saved)
	if !reflect.DeepEqual(saved.Model.LANInterface, []string{"saved-missing"}) {
		t.Fatalf("saved interfaces changed: %v", saved.Model.LANInterface)
	}
	saved.Model.DNSHijack = false
	body, err := json.Marshal(contract.DataplaneChange{Model: saved.Model})
	if err != nil {
		t.Fatal(err)
	}
	changed := putDataplane(t, srv, got.header.Get("ETag"), body)
	if changed.status != http.StatusAccepted {
		t.Fatalf("ordinary edit status %d, body %s", changed.status, changed.body)
	}
	plane.mu.Lock()
	defer plane.mu.Unlock()
	if plane.model.DNSHijack || !reflect.DeepEqual(plane.model.LANInterface, []string{"saved-missing"}) {
		t.Errorf("changed model %+v", plane.model)
	}
}

func TestDataplaneNetworksPassesCancellation(t *testing.T) {
	ctx, cancel := context.WithCancel(t.Context())
	cancel()
	called := false
	srv := httpapi.NewServer(nil, nil, testLogger(t), httpapi.Options{
		Networks: fakeNetworks(func(ctx context.Context) ([]dataplane.Network, error) {
			called = true
			if !errors.Is(ctx.Err(), context.Canceled) {
				t.Errorf("reader context error %v, want cancellation", ctx.Err())
			}

			return nil, ctx.Err()
		}),
	})
	rec := httptest.NewRecorder()
	srv.ServeHTTP(rec, httptest.NewRequestWithContext(ctx, http.MethodGet, "http://192.0.2.1/api/dataplane/networks", nil))
	if !called || rec.Body.Len() != 0 {
		t.Errorf("called %v, response %s", called, rec.Body)
	}
}

func TestDataplaneNetworksWithoutReader(t *testing.T) {
	srv := newDataplaneServer(t, fakeDataplane{})
	got := request(t, srv, http.MethodGet, "/api/dataplane/networks", "", nil)
	if got.status != http.StatusNotFound {
		t.Errorf("without inventory reader status %d, want 404", got.status)
	}
}
