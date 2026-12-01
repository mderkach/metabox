package diag_test

import (
	"context"
	"encoding/json"
	"errors"
	"slices"
	"strconv"
	"testing"
	"time"

	"metabox/internal/config"
	"metabox/internal/devices"
	"metabox/internal/diag"
	"metabox/internal/locale"
)

type fakeRuntime struct {
	bodies map[string]string
	err    error
}

func (f fakeRuntime) Snapshot(_ context.Context, path string) (json.RawMessage, error) {
	if f.err != nil {
		return nil, f.err
	}
	body, ok := f.bodies[path]
	if !ok {
		return nil, errors.New("missing runtime snapshot")
	}

	return json.RawMessage(body), nil
}

type fakeVerifier struct {
	verified bool
	source   diag.RuntimeSource
	err      error
}

func (f fakeVerifier) VerifiedSnapshot(ctx context.Context, fn func(context.Context, diag.RuntimeSource, string) error) (bool, error) {
	if !f.verified {
		return false, f.err
	}
	if err := fn(ctx, f.source, ""); err != nil {
		return false, err
	}

	return true, nil
}

type fakeDevices struct {
	list []devices.Device
	err  error
}

func (f fakeDevices) List(context.Context) ([]devices.Device, error) {
	return f.list, f.err
}

const serviceConfigFixture = `{
	"outbounds": [
		{"type": "direct", "tag": "direct"},
		{"type": "selector", "tag": "proxy", "outbounds": ["hk-01", "sg-01"]}
	],
	"dns": {
		"final": "dns-direct",
		"servers": [
			{"tag": "dns-direct", "type": "https", "server": "1.1.1.1"},
			{"tag": "dns-remote", "type": "https", "server": "8.8.8.8", "detour": "proxy"}
		],
		"rules": [
			{"rule_set": "youtube", "server": "dns-remote"}
		]
	},
	"route": {
		"final": "direct",
		"rules": [
			{"action": "sniff"},
			// YouTube
			{"rule_set": "youtube", "outbound": "proxy"},
			{"rule_set": "ads", "action": "reject"},
			{"domain": "example.com", "outbound": "direct"}
		]
	}
}`

func TestServiceTargetResolutionAndObservations(t *testing.T) {
	etag := strconv.Quote(config.Sum([]byte(serviceConfigFixture)))
	fixedNow := func() time.Time { return time.Date(2026, 11, 30, 12, 0, 0, 0, time.UTC) }
	idx1 := 1
	idx2 := 2
	idx3 := 3
	idx9 := 9

	runtime := fakeRuntime{bodies: map[string]string{
		"/rules": `{"rules":[
			{"type":"default","payload":"","proxy":"sniff"},
			{"type":"default","payload":"rule_set=youtube","proxy":"route(proxy)"},
			{"type":"default","payload":"rule_set=ads","proxy":"reject"},
			{"type":"default","payload":"domain=example.com","proxy":"route(direct)"}
		]}`,
		"/proxies": `{"proxies":{"proxy":{"type":"Selector","now":"hk-01"}}}`,
		"/connections": `{"connections":[
			{
				"id":"c-1",
				"rule":"rule_set=youtube => route(proxy)",
				"chains":["hk-01","proxy"],
				"upload":120,
				"download":4500,
				"start":"2026-11-30T11:59:10Z",
				"metadata":{"network":"tcp","sourceIP":"192.168.1.25","destinationIP":"142.250.1.1","destinationPort":"443","host":"www.youtube.com"}
			},
			{
				"id":"c-other",
				"rule":"domain=example.com => route(direct)",
				"chains":["direct"],
				"upload":10,
				"download":20,
				"start":"2026-11-30T11:59:20Z",
				"metadata":{"network":"tcp","sourceIP":"192.168.1.26","destinationIP":"93.184.216.34","destinationPort":"443","host":"example.com"}
			}
		]}`,
	}}

	devs := fakeDevices{list: []devices.Device{
		{IP: "192.168.1.25", MAC: "aa:bb:cc:dd:ee:01", Name: "Living Room TV"},
	}}

	t.Run("resolved with provable match", func(t *testing.T) {
		svc := diag.NewServiceChecker(
			fakeConfig{data: []byte(serviceConfigFixture)},
			fakeVerifier{verified: true, source: runtime},
			devs,
			diag.ServiceOptions{Lang: locale.English, Now: fixedNow},
		)

		got, err := svc.Service(t.Context(), diag.ServiceTarget{ETag: etag, Index: &idx1, Service: "youtube"})
		if err != nil {
			t.Fatal(err)
		}
		if got.Status != diag.TargetResolved || got.Rule == nil {
			t.Fatalf("status: %+v", got)
		}
		if got.Rule.Outbound != "proxy" || got.Rule.OutboundType != "selector" || got.Rule.ActiveNode != "hk-01" {
			t.Errorf("outbound context: %+v", got.Rule)
		}
		if got.Rule.Name != "YouTube" || got.Rule.DNSServer != "dns-remote" || got.Rule.DNSDetour != "proxy" {
			t.Errorf("rule/dns context: %+v", got.Rule)
		}
		if got.Observations == nil || got.Observations.Status != diag.ObservationMatched {
			t.Fatalf("observations: %+v", got.Observations)
		}
		if got.Observations.ObservedAt != "2026-11-30T12:00:00Z" {
			t.Errorf("observed_at: got %q", got.Observations.ObservedAt)
		}
		if len(got.Observations.Matches) != 1 {
			t.Fatalf("matches count: got %d, want 1", len(got.Observations.Matches))
		}
		m := got.Observations.Matches[0]
		if m.ConnectionID != "c-1" || m.DeviceName != "Living Room TV" || m.ObservedOutbound != "hk-01" || !slices.Equal(m.Chain, []string{"hk-01", "proxy"}) {
			t.Errorf("match: %+v", m)
		}
	})

	t.Run("resolved with absence of live match", func(t *testing.T) {
		noMatchRuntime := fakeRuntime{bodies: map[string]string{
			"/rules":       runtime.bodies["/rules"],
			"/proxies":     runtime.bodies["/proxies"],
			"/connections": `{"connections":[]}`,
		}}
		svc := diag.NewServiceChecker(
			fakeConfig{data: []byte(serviceConfigFixture)},
			fakeVerifier{verified: true, source: noMatchRuntime},
			devs,
			diag.ServiceOptions{Now: fixedNow},
		)

		got, err := svc.Service(t.Context(), diag.ServiceTarget{ETag: etag, Service: "youtube"})
		if err != nil {
			t.Fatal(err)
		}
		if got.Status != diag.TargetResolved || got.Observations == nil || got.Observations.Status != diag.ObservationNone || len(got.Observations.Matches) != 0 {
			t.Errorf("expected ObservationNone, got %+v", got)
		}
	})

	t.Run("missing, stale, ambiguous, and draft-only targets", func(t *testing.T) {
		svc := diag.NewServiceChecker(
			fakeConfig{data: []byte(serviceConfigFixture)},
			fakeVerifier{verified: true, source: runtime},
			devs,
			diag.ServiceOptions{Now: fixedNow},
		)

		cases := []struct {
			name       string
			cfg        fakeConfig
			target     diag.ServiceTarget
			wantStatus diag.ServiceTargetStatus
			wantReason diag.ServiceTargetReason
		}{
			{
				name:       "draft only",
				cfg:        fakeConfig{data: []byte(serviceConfigFixture)},
				target:     diag.ServiceTarget{ETag: etag, Index: &idx1, Service: "youtube", Draft: true},
				wantStatus: diag.TargetDraftOnly,
				wantReason: diag.TargetReasonDraftOnly,
			},
			{
				name:       "config missing",
				cfg:        fakeConfig{err: config.ErrNoConfig},
				target:     diag.ServiceTarget{Index: &idx1},
				wantStatus: diag.TargetMissing,
				wantReason: diag.TargetReasonConfigMissing,
			},
			{
				name:       "stale etag",
				cfg:        fakeConfig{data: []byte(serviceConfigFixture)},
				target:     diag.ServiceTarget{ETag: `"old"`, Index: &idx1, Service: "youtube"},
				wantStatus: diag.TargetStale,
				wantReason: diag.TargetReasonRevisionChanged,
			},
			{
				name:       "stale rule mismatch without etag",
				cfg:        fakeConfig{data: []byte(serviceConfigFixture)},
				target:     diag.ServiceTarget{Index: &idx1, Service: "netflix"},
				wantStatus: diag.TargetStale,
				wantReason: diag.TargetReasonRuleChanged,
			},
			{
				name:       "missing target params",
				cfg:        fakeConfig{data: []byte(serviceConfigFixture)},
				target:     diag.ServiceTarget{ETag: etag},
				wantStatus: diag.TargetMissing,
				wantReason: diag.TargetReasonTargetMissing,
			},
			{
				name:       "out of range index",
				cfg:        fakeConfig{data: []byte(serviceConfigFixture)},
				target:     diag.ServiceTarget{ETag: etag, Index: &idx9},
				wantStatus: diag.TargetMissing,
				wantReason: diag.TargetReasonRuleOutOfRange,
			},
			{
				name:       "non service rule",
				cfg:        fakeConfig{data: []byte(serviceConfigFixture)},
				target:     diag.ServiceTarget{ETag: etag, Index: &idx3},
				wantStatus: diag.TargetMissing,
				wantReason: diag.TargetReasonNotServiceRule,
			},
			{
				name:       "missing service tag",
				cfg:        fakeConfig{data: []byte(serviceConfigFixture)},
				target:     diag.ServiceTarget{ETag: etag, Service: "netflix"},
				wantStatus: diag.TargetMissing,
				wantReason: diag.TargetReasonServiceNotFound,
			},
			{
				name: "ambiguous service across multiple rules",
				cfg: fakeConfig{data: []byte(`{"route":{"rules":[
					{"rule_set":"youtube","outbound":"proxy"},
					{"rule_set":"youtube","outbound":"direct"}
				]}}`)},
				target:     diag.ServiceTarget{Service: "youtube"},
				wantStatus: diag.TargetAmbiguous,
				wantReason: diag.TargetReasonMultipleRules,
			},
			{
				name:       "ambiguous duplicate route config",
				cfg:        fakeConfig{data: []byte(`{"route":{"rules":[{"rule_set":"youtube","outbound":"proxy"}]},"Route":{"rules":[]}}`)},
				target:     diag.ServiceTarget{Service: "youtube"},
				wantStatus: diag.TargetAmbiguous,
				wantReason: diag.TargetReasonAmbiguousConfig,
			},
		}

		for _, tc := range cases {
			t.Run(tc.name, func(t *testing.T) {
				checker := diag.NewServiceChecker(tc.cfg, fakeVerifier{verified: true, source: runtime}, devs, diag.ServiceOptions{Now: fixedNow})
				got, err := checker.Service(t.Context(), tc.target)
				if err != nil {
					t.Fatal(err)
				}
				if got.Status != tc.wantStatus || got.Reason != tc.wantReason {
					t.Errorf("got (%s, %s), want (%s, %s)", got.Status, got.Reason, tc.wantStatus, tc.wantReason)
				}
				if got.Rule != nil || got.Observations != nil {
					t.Errorf("unresolved target must not attribute rule or observations: %+v", got)
				}
			})
		}

		t.Run("not counted reject rule", func(t *testing.T) {
			got, err := svc.Service(t.Context(), diag.ServiceTarget{ETag: etag, Index: &idx2, Service: "ads"})
			if err != nil {
				t.Fatal(err)
			}
			if got.Observations == nil || got.Observations.Status != diag.ObservationNotCounted {
				t.Errorf("expected ObservationNotCounted, got %+v", got.Observations)
			}
		})
	})

	t.Run("ambiguous runtime rule does not attribute connections", func(t *testing.T) {
		dupConfig := `{"route":{"rules":[
			{"rule_set":"youtube","outbound":"proxy"},
			{"rule_set":"youtube","outbound":"proxy"}
		]}}`
		dupRuntime := fakeRuntime{bodies: map[string]string{
			"/rules": `{"rules":[
				{"type":"default","payload":"rule_set=youtube","proxy":"route(proxy)"},
				{"type":"default","payload":"rule_set=youtube","proxy":"route(proxy)"}
			]}`,
			"/connections": runtime.bodies["/connections"],
		}}
		idx0 := 0
		svc := diag.NewServiceChecker(
			fakeConfig{data: []byte(dupConfig)},
			fakeVerifier{verified: true, source: dupRuntime},
			devs,
			diag.ServiceOptions{Now: fixedNow},
		)

		got, err := svc.Service(t.Context(), diag.ServiceTarget{Index: &idx0, Service: "youtube"})
		if err != nil {
			t.Fatal(err)
		}
		if got.Observations == nil || got.Observations.Status != diag.ObservationAmbiguous || len(got.Observations.Matches) != 0 {
			t.Errorf("expected ObservationAmbiguous with zero matches, got %+v", got.Observations)
		}
	})

	t.Run("unverified revision and stopped runtime", func(t *testing.T) {
		svcUnverified := diag.NewServiceChecker(
			fakeConfig{data: []byte(serviceConfigFixture)},
			fakeVerifier{verified: false},
			devs,
			diag.ServiceOptions{RuntimeAlive: func(context.Context) bool { return true }, Now: fixedNow},
		)
		got, err := svcUnverified.Service(t.Context(), diag.ServiceTarget{ETag: etag, Index: &idx1})
		if err != nil {
			t.Fatal(err)
		}
		if got.Observations == nil || got.Observations.Status != diag.ObservationRevisionUnverified {
			t.Errorf("expected ObservationRevisionUnverified, got %+v", got.Observations)
		}

		svcStopped := diag.NewServiceChecker(
			fakeConfig{data: []byte(serviceConfigFixture)},
			fakeVerifier{verified: false},
			devs,
			diag.ServiceOptions{RuntimeAlive: func(context.Context) bool { return false }, Now: fixedNow},
		)
		got, err = svcStopped.Service(t.Context(), diag.ServiceTarget{ETag: etag, Index: &idx1})
		if err != nil {
			t.Fatal(err)
		}
		if got.Observations == nil || got.Observations.Status != diag.ObservationRuntimeUnavailable {
			t.Errorf("expected ObservationRuntimeUnavailable, got %+v", got.Observations)
		}
	})
}
