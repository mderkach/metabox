package clashapi_test

import (
	"bytes"
	"errors"
	"slices"
	"testing"

	"metabox/internal/clashapi"
)

func TestReadServiceRoutePreservesBytesAndExtractsFields(t *testing.T) {
	raw := []byte(`{
		"outbounds": [
			{"type": "direct", "tag": "direct"},
			{"type": "selector", "tag": "proxy", "outbounds": ["node-a"]}
		],
		"endpoints": [
			{"type": "wireguard", "tag": "wg-exit"}
		],
		"dns": {
			"final": "dns-direct",
			"servers": [
				{"tag": "dns-direct", "type": "https", "server": "1.1.1.1"},
				{"tag": "dns-remote", "type": "https", "server": "8.8.8.8", "detour": "proxy"}
			],
			"rules": [
				{"rule_set": "youtube", "server": "dns-remote"},
				{"rule_set": ["github", "notion"], "action": "route", "server": "dns-remote"}
			]
		},
		"route": {
			"final": "direct",
			"rules": [
				{"action": "sniff"},
				// YouTube
				{"rule_set": "youtube", "outbound": "proxy"},
				{"type": "logical", "mode": "or", "rules": [{"rule_set": ["github", "notion"]}], "outbound": "wg-exit"},
				{"rule_set": "ads", "action": "reject"},
			]
		}
	}`)
	orig := bytes.Clone(raw)

	got, err := clashapi.ReadServiceRoute(raw)
	if err != nil {
		t.Fatalf("read service route: %v", err)
	}
	if !bytes.Equal(raw, orig) {
		t.Fatal("ReadServiceRoute mutated input bytes")
	}

	if got.Final != "direct" || got.DNSFinal != "dns-direct" {
		t.Errorf("finals: got (%q, %q)", got.Final, got.DNSFinal)
	}
	if got.Outbounds["proxy"] != "selector" || got.Outbounds["wg-exit"] != "wireguard" {
		t.Errorf("outbounds: %+v", got.Outbounds)
	}
	if len(got.Rules) != 4 {
		t.Fatalf("rules count: got %d, want 4", len(got.Rules))
	}

	yt := got.Rules[1]
	if yt.Name != "YouTube" || !slices.Equal(yt.Services, []string{"youtube"}) || yt.Action != "route" || yt.Outbound != "proxy" {
		t.Errorf("youtube rule: %+v", yt)
	}

	logical := got.Rules[2]
	if !slices.Equal(logical.Services, []string{"github", "notion"}) || logical.Outbound != "wg-exit" {
		t.Errorf("logical rule: %+v", logical)
	}

	reject := got.Rules[3]
	if !slices.Equal(reject.Services, []string{"ads"}) || reject.Action != "reject" || reject.Outbound != "" {
		t.Errorf("reject rule: %+v", reject)
	}

	if srv := got.DNSServers["dns-remote"]; srv.Detour != "proxy" || srv.Type != "https" || srv.Server != "8.8.8.8" {
		t.Errorf("dns server: %+v", srv)
	}
	if len(got.DNSRules) != 2 || !slices.Equal(got.DNSRules[0].Services, []string{"youtube"}) {
		t.Errorf("dns rules: %+v", got.DNSRules)
	}
}

func TestReadServiceRouteRejectsAmbiguousRouteKeys(t *testing.T) {
	for _, raw := range []string{
		`{"route":{"rules":[{}]},"Route":{"rules":[{}]}}`,
		`{"route":{"rules":[{}],"rules":[{}]}}`,
	} {
		if _, err := clashapi.ReadServiceRoute([]byte(raw)); !errors.Is(err, clashapi.ErrAmbiguousRouteConfig) {
			t.Errorf("%q: got %v, want ErrAmbiguousRouteConfig", raw, err)
		}
	}
}
