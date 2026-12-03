package apply_test

import (
	"bytes"
	"encoding/json"
	"errors"
	"log/slog"
	"net/netip"
	"strings"
	"testing"

	"metabox/internal/apply"
	"metabox/internal/dataplane"
)

func TestPlaneInterceptionImpact(t *testing.T) {
	const (
		ip     = "192.168.1.10"
		other  = "192.168.1.20"
		subnet = "192.168.1.0/24"
		mac    = "aa:bb:cc:dd:ee:ff"
	)
	type scope = map[string][]string
	host := scope{"source_ip": {ip}}
	hostPrefix := scope{"source_ip": {ip + "/32"}}
	otherHost := scope{"source_ip": {other}}
	bothHosts := scope{"source_ip": {ip, other}}
	wide := scope{"source_ip": {subnet}}
	lost := apply.InterceptionImpact{Status: apply.ImpactRemoved, Reason: apply.ImpactLostAddress, Address: ip}
	lostSubnet := apply.InterceptionImpact{Status: apply.ImpactRemoved, Reason: apply.ImpactLostSubnet, Address: ip, Subnet: subnet}
	excluded := apply.InterceptionImpact{Status: apply.ImpactRemoved, Reason: apply.ImpactExplicitExclusion, Address: ip, Subnet: subnet}
	unknown := apply.InterceptionImpact{Status: apply.ImpactUnknown, Reason: apply.ImpactUnavailableAddress}
	macDependent := apply.InterceptionImpact{Status: apply.ImpactUnknown, Reason: apply.ImpactMACDependent}
	retained := apply.InterceptionImpact{Status: apply.ImpactRetained}
	notApplicable := apply.InterceptionImpact{Status: apply.ImpactNotApplicable}

	cases := []struct {
		name string
		prev scope
		next scope
		peer apply.PlaneClient
		want apply.InterceptionImpact
	}{
		{"exact address removed", bothHosts, otherHost, admin, lost},
		{"host prefix removed", hostPrefix, otherHost, admin, lost},
		{"IPv4-mapped peer is canonicalized", host, otherHost, apply.PlaneClient{Peer: netip.MustParseAddr("::ffff:" + ip)}, lost},
		{"explicit exclusion overrides a kept subnet and a MAC allow", wide, scope{"source_ip": {subnet}, "source_ip_exclude": {ip}, "source_mac": {mac}}, admin, excluded},
		{"most specific previous subnet is reported when all coverage is removed", scope{"source_ip": {"192.168.0.0/16", subnet, ip}}, otherHost, admin, lostSubnet},
		{"another subnet keeps the peer intercepted", scope{"source_ip": {"192.168.0.0/16", subnet}}, wide, admin, retained},
		{"another exact rule keeps the peer intercepted", wide, host, admin, retained},
		{"the peer was already bypassed", otherHost, scope{}, admin, notApplicable},
		{"previous explicit exclusion overrides a MAC allow", scope{"source_ip_exclude": {ip}, "source_mac": {mac}}, otherHost, admin, notApplicable},
		{"all to listed can remove the peer", scope{"acl_mode": {"all"}}, otherHost, admin, lost},
		{"all to listed can keep the peer", scope{"acl_mode": {"all"}}, host, admin, retained},
		{"all mode does not assess exclusion", host, scope{"acl_mode": {"all"}}, admin, notApplicable},
		{"disabling interception is outside the ACL check", host, scope{"enabled": {"0"}}, admin, notApplicable},
		{"enabling interception cannot remove the peer", scope{"enabled": {"0"}, "source_ip": {ip}}, otherHost, admin, notApplicable},
		{"DNS-only edit ignores an unknown address", host, scope{"source_ip": {ip}, "dns_port": {"5353"}}, apply.PlaneClient{}, notApplicable},
		{"reordered and repeated rules keep the same scope", bothHosts, scope{"source_ip": {other, ip, ip}}, apply.PlaneClient{}, notApplicable},
		{"host and equivalent prefix keep the same scope", host, hostPrefix, apply.PlaneClient{}, notApplicable},
		{"marked intermediary address cannot be attributed to the device", host, otherHost, apply.PlaneClient{Peer: admin.Peer, Indirect: true}, unknown},
		{"missing peer address", host, otherHost, apply.PlaneClient{}, unknown},
		{"IPv6 peer cannot be assessed against IPv4 rules", host, otherHost, apply.PlaneClient{Peer: netip.MustParseAddr("2001:db8::10")}, unknown},
		{"loopback address cannot identify the device", host, otherHost, apply.PlaneClient{Peer: netip.MustParseAddr("127.0.0.1")}, unknown},
		{"MAC allow can keep an otherwise removed peer", host, scope{"source_mac": {mac}}, admin, macDependent},
		{"MAC exclusion can bypass a kept address", host, scope{"source_ip": {ip}, "source_mac_exclude": {mac}}, admin, macDependent},
		{"the previous MAC can determine removal", scope{"source_mac": {mac}}, otherHost, admin, macDependent},
		{"uncertain previous MAC does not matter when the new address is included", scope{"source_mac": {mac}}, host, admin, notApplicable},
		{"MAC exclusion cannot override the absence of an allow", host, scope{"source_ip": {other}, "source_mac_exclude": {mac}}, admin, lost},
		{"unreadable previous ACL yields uncertainty", scope{"acl_mode": {"invalid"}}, host, admin, apply.InterceptionImpact{Status: apply.ImpactUnknown, Reason: apply.ImpactUnreadablePrevious}},
	}

	for _, tt := range cases {
		t.Run(tt.name, func(t *testing.T) {
			h := newPlaneHarness(t, nil, validConfig, slog.New(slog.DiscardHandler))
			h.editor.section = dataplane.Snapshot{Exists: true, Type: "dataplane", Options: tt.prev}
			next, err := (dataplane.Snapshot{Exists: true, Type: "dataplane", Options: tt.next}).Model()
			if err != nil {
				t.Fatal(err)
			}

			got, err := h.plane.Preview(t.Context(), next, h.editor.section.Sum(), tt.peer)
			if err != nil || got != tt.want {
				t.Fatalf("assessment %+v, err %v; want %+v", got, err, tt.want)
			}
		})
	}
}

func TestPlanePreviewKeepsTransactionStatePrivate(t *testing.T) {
	var logs bytes.Buffer
	h := newPlaneHarness(t, nil, validConfig, slog.New(slog.NewTextHandler(&logs, nil)))
	t.Cleanup(h.plane.Close)
	base := previousSection().Sum()

	preview, err := h.plane.Preview(t.Context(), aclChange(), base, admin)
	if err != nil || preview.Status != apply.ImpactRemoved {
		t.Fatalf("preview %+v, err %v; expected the address removal", preview, err)
	}

	if writes, restores := h.editor.counts(); writes != 0 || restores != 0 || h.reloader.count() != 0 {
		t.Error("preview touched the model or reloaded the service")
	}
	if h.pstore.saved() != nil || h.plane.Current().ID != "" {
		t.Error("preview started or wrote a transaction")
	}
	if logs.Len() != 0 || len(h.clock.called) != 0 {
		t.Error("preview logged an apply event or started a confirmation timer")
	}

	result, err := h.plane.Start(t.Context(), aclChange(), base, admin)
	if err != nil || result.Impact != preview {
		t.Fatalf("apply %+v, err %v; expected the preview assessment %+v", result, err, preview)
	}
	h.waitPlane(t, apply.PhaseAwaitingConfirm)
	var saved map[string]json.RawMessage
	if err := json.Unmarshal(h.pstore.saved(), &saved); err != nil {
		t.Fatalf("reading transaction state: %v", err)
	}
	if _, ok := saved["interception_impact"]; ok || bytes.Contains(h.pstore.saved(), []byte("no_longer_listed_by_address")) {
		t.Error("the request-scoped assessment leaked into transaction state")
	}
	if _, err := h.plane.Confirm(t.Context(), result.ID); err != nil {
		t.Fatal(err)
	}
	h.plane.Close()
	if !strings.Contains(logs.String(), "takes the request address out of interception") {
		t.Error("the apply no longer logs the address removal")
	}
}

func TestPlanePreviewRejectsStaleAndInvalidCandidates(t *testing.T) {
	h := newPlaneHarness(t, nil, validConfig, slog.New(slog.DiscardHandler))
	t.Cleanup(h.plane.Close)
	previous := previousSection()
	base := previous.Sum()
	if _, err := h.plane.Preview(t.Context(), aclChange(), base, admin); err != nil {
		t.Fatalf("preview with a current base: %v", err)
	}

	h.editor.section.Options["source_ip"] = []string{"192.168.1.30"}
	if _, err := h.plane.Preview(t.Context(), aclChange(), base, admin); !errors.Is(err, apply.ErrDataplaneModified) {
		t.Errorf("stale preview error %v, want ErrDataplaneModified", err)
	}
	if _, err := h.plane.Start(t.Context(), aclChange(), base, admin); !errors.Is(err, apply.ErrDataplaneModified) {
		t.Errorf("stale apply error %v, want ErrDataplaneModified", err)
	}
	invalid := aclChange()
	invalid.DNSPort = 0
	_, err := h.plane.Preview(t.Context(), invalid, h.editor.section.Sum(), admin)
	if _, ok := errors.AsType[*dataplane.InvalidError](err); !ok {
		t.Errorf("invalid model error %v, want InvalidError", err)
	}
	if writes, _ := h.editor.counts(); writes > 0 || h.pstore.saved() != nil || len(h.clock.called) != 0 {
		t.Error("a rejected candidate touched transaction state")
	}
}
