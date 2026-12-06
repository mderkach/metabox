package dataplane_test

import (
	"context"
	"errors"
	"reflect"
	"testing"

	"metabox/internal/dataplane"
)

const testUBus = "/sbin/ubus"

const networkFirewall = `firewall.inside=zone
firewall.inside.name='inside'
firewall.inside.network='office' 'alias' 'second_alias' 'vlan' 'down' 'unresolved' 'unresolved_other'
firewall.outside=zone
firewall.outside.name='outside'
firewall.outside.network='internet' 'internet6'
firewall.outside.masq='1'
firewall.forward=forwarding
firewall.forward.src='inside'
firewall.forward.dest='outside'
`

func TestNetworksInventory(t *testing.T) {
	runner := &fakeRunner{replies: map[string]reply{
		testUBus: {stdout: `{"interface":[
			{"interface":"office","up":true,"l3_device":"br-office","device":"br-office"},
			{"interface":"second_alias","up":true,"l3_device":"br-office","device":"br-office"},
			{"interface":"alias","up":false,"l3_device":"br-office","device":"br-office"},
			{"interface":"vlan","up":true,"l3_device":"eth0.20","device":"eth0"},
			{"interface":"down","up":false,"l3_device":"br-down","device":"br-down"},
			{"interface":"unresolved","up":true,"device":"eth1"},
			{"interface":"unresolved_other","up":false},
			{"interface":"internet","up":true,"l3_device":"pppoe-out","device":"eth2"},
			{"interface":"lan_trusted_name","up":true,"l3_device":"eth3","device":"eth3"},
			{"interface":"system","up":true,"l3_device":"lo","device":"lo"},
			{"interface":"loopback","up":false}
		]}`},
		testUCI: {stdout: networkFirewall},
	}}
	got, err := dataplane.New(runner.run, dataplane.Options{UCI: testUCI, UBus: testUBus}).Networks(t.Context())
	if err != nil {
		t.Fatal(err)
	}
	want := []dataplane.Network{
		{Name: "alias", Device: "br-office", BaseDevice: "br-office", Aliases: []string{"office", "second_alias"}, Active: true, Role: dataplane.NetworkLocal},
		{Name: "down", Device: "br-down", BaseDevice: "br-down", Aliases: []string{}, Role: dataplane.NetworkLocal},
		{Name: "internet", Device: "pppoe-out", BaseDevice: "eth2", Aliases: []string{}, Active: true, Role: dataplane.NetworkUplink},
		{Name: "lan_trusted_name", Device: "eth3", BaseDevice: "eth3", Aliases: []string{}, Active: true, Role: dataplane.NetworkUnknown},
		{Name: "unresolved", BaseDevice: "eth1", Aliases: []string{}, Role: dataplane.NetworkLocal},
		{Name: "unresolved_other", Aliases: []string{}, Role: dataplane.NetworkLocal},
		{Name: "vlan", Device: "eth0.20", BaseDevice: "eth0", Aliases: []string{}, Active: true, Role: dataplane.NetworkLocal},
	}
	if !reflect.DeepEqual(got, want) {
		t.Errorf("networks = %#v, want %#v", got, want)
	}
	wantCalls := [][]string{{testUBus, "call", "network.interface", "dump"}, {testUCI, "-q", "show", "firewall"}}
	if !reflect.DeepEqual(runner.calls, wantCalls) {
		t.Errorf("commands = %v, want %v", runner.calls, wantCalls)
	}
}

func TestNetworksConservativeRoles(t *testing.T) {
	tests := []struct {
		name     string
		networks string
		firewall string
		want     []dataplane.NetworkRole
	}{
		{"missing metadata", `[{"interface":"office","l3_device":"eth0"}]`, "", []dataplane.NetworkRole{dataplane.NetworkUnknown}},
		{"zone names are not evidence", `[{"interface":"lan","l3_device":"eth0"}]`, "firewall.lan=zone\nfirewall.lan.name='lan'\nfirewall.lan.network='lan'\nfirewall.lan.input='ACCEPT'\n", []dataplane.NetworkRole{dataplane.NetworkUnknown}},
		{"default IPv4 route", `[{"interface":"office","l3_device":"eth0","route":[{"target":"0.0.0.0","mask":0}]}]`, "", []dataplane.NetworkRole{dataplane.NetworkUplink}},
		{"default IPv6 route", `[{"interface":"office","l3_device":"eth0","route":[{"target":"::","mask":0}]}]`, "", []dataplane.NetworkRole{dataplane.NetworkUplink}},
		{"nondefault route", `[{"interface":"office","l3_device":"eth0","route":[{"target":"0.0.0.0","mask":8}]}]`, "", []dataplane.NetworkRole{dataplane.NetworkUnknown}},
		{"missing mask is not default evidence", `[{"interface":"office","l3_device":"eth0","route":[{"target":"0.0.0.0"}]}]`, "", []dataplane.NetworkRole{dataplane.NetworkUnknown}},
		{"local with own default route remains uplink", `[{"interface":"office","l3_device":"eth0","route":[{"target":"0.0.0.0","mask":0}]}]`, networkFirewall, []dataplane.NetworkRole{dataplane.NetworkUplink}},
		{"disabled forwarding is not local", `[{"interface":"office","l3_device":"eth0"}]`, networkFirewall + "firewall.forward.enabled='0'\n", []dataplane.NetworkRole{dataplane.NetworkUnknown}},
		{"disabled local zone is not local", `[{"interface":"office","l3_device":"eth0"}]`, networkFirewall + "firewall.inside.enabled='0'\n", []dataplane.NetworkRole{dataplane.NetworkUnknown}},
		{"disabled uplink zone cannot confirm forwarding", `[{"interface":"office","l3_device":"eth0"}]`, networkFirewall + "firewall.outside.enabled='false'\n", []dataplane.NetworkRole{dataplane.NetworkUnknown}},
		{"disabled masquerading zone is not uplink evidence", `[{"interface":"internet","l3_device":"eth0"}]`, networkFirewall + "firewall.outside.enabled='off'\n", []dataplane.NetworkRole{dataplane.NetworkUnknown}},
		{"unknown alias prevents local upgrade", `[{"interface":"office","l3_device":"eth0"},{"interface":"unclassified","l3_device":"eth0"}]`, networkFirewall, []dataplane.NetworkRole{dataplane.NetworkUnknown}},
		{"uplink alias overrides local", `[{"interface":"office","l3_device":"eth0"},{"interface":"internet","l3_device":"eth0"}]`, networkFirewall, []dataplane.NetworkRole{dataplane.NetworkUplink}},
		{"conflicting memberships remain unknown", `[{"interface":"office","l3_device":"eth0"}]`, networkFirewall + "firewall.other=zone\nfirewall.other.name='other'\nfirewall.other.network='office'\n", []dataplane.NetworkRole{dataplane.NetworkUnknown}},
		{"masquerading membership dominates", `[{"interface":"office","l3_device":"eth0"}]`, networkFirewall + "firewall.other=zone\nfirewall.other.name='other'\nfirewall.other.network='office'\nfirewall.other.masq6='true'\n", []dataplane.NetworkRole{dataplane.NetworkUplink}},
		{"default route confirms nonmasquerading destination zone", `[{"interface":"office","l3_device":"eth0"},{"interface":"internet","l3_device":"eth1","route":[{"target":"0.0.0.0","mask":0}]}]`, networkFirewall + "firewall.outside.masq='0'\n", []dataplane.NetworkRole{dataplane.NetworkUplink, dataplane.NetworkLocal}},
		{"exact local device covers aliases", `[{"interface":"custom","l3_device":"br-office"},{"interface":"custom_alias","l3_device":"br-office"}]`, networkFirewall + "firewall.inside.device='br-office'\n", []dataplane.NetworkRole{dataplane.NetworkLocal}},
		{"exact masquerading device overrides local network", `[{"interface":"office","l3_device":"br-office"}]`, networkFirewall + "firewall.outside.device='br-office'\n", []dataplane.NetworkRole{dataplane.NetworkUplink}},
		{"unknown device membership prevents local upgrade", `[{"interface":"office","l3_device":"br-office"}]`, networkFirewall + "firewall.other=zone\nfirewall.other.name='other'\nfirewall.other.device='br-office'\n", []dataplane.NetworkRole{dataplane.NetworkUnknown}},
		{"exact device with default route confirms destination zone", `[{"interface":"office","l3_device":"br-office"},{"interface":"upstream","l3_device":"eth1","route":[{"target":"0.0.0.0","mask":0}]}]`, networkFirewall + "firewall.outside.masq='0'\nfirewall.outside.device='eth1'\n", []dataplane.NetworkRole{dataplane.NetworkLocal, dataplane.NetworkUplink}},
		{"default route alias confirms named zone membership", `[{"interface":"office","l3_device":"br-office"},{"interface":"internet","l3_device":"eth1"},{"interface":"upstream_alias","l3_device":"eth1","route":[{"target":"0.0.0.0","mask":0}]}]`, networkFirewall + "firewall.outside.masq='0'\n", []dataplane.NetworkRole{dataplane.NetworkUplink, dataplane.NetworkLocal}},
		{"disabled exact device membership is ignored", `[{"interface":"office","l3_device":"br-office"}]`, networkFirewall + "firewall.other=zone\nfirewall.other.name='other'\nfirewall.other.device='br-office'\nfirewall.other.masq='1'\nfirewall.other.enabled='0'\n", []dataplane.NetworkRole{dataplane.NetworkLocal}},
		{"inverted network membership cannot establish a local role", `[{"interface":"guest","l3_device":"br-guest"}]`, networkFirewall + "firewall.inside.network='! guest'\n", []dataplane.NetworkRole{dataplane.NetworkUnknown}},
		{"pattern network selectors cannot confirm otherwise local aliases", `[{"interface":"office","l3_device":"br-office"}]`, networkFirewall + "firewall.other=zone\nfirewall.other.name='other'\nfirewall.other.network='o+'\n", []dataplane.NetworkRole{dataplane.NetworkUnknown}},
		{"IPv6-only forwarding is not IPv4 local evidence", `[{"interface":"office","l3_device":"br-office"}]`, networkFirewall + "firewall.forward.family='ipv6'\n", []dataplane.NetworkRole{dataplane.NetworkUnknown}},
		{"IPv6-only source zone is not IPv4 local evidence", `[{"interface":"office","l3_device":"br-office"}]`, networkFirewall + "firewall.inside.family='ipv6'\n", []dataplane.NetworkRole{dataplane.NetworkUnknown}},
		{"IPv6-only destination zone is not IPv4 local evidence", `[{"interface":"office","l3_device":"br-office"}]`, networkFirewall + "firewall.outside.family='ipv6'\n", []dataplane.NetworkRole{dataplane.NetworkUnknown}},
		{"IPv6-only masquerading is not IPv4 local evidence", `[{"interface":"office","l3_device":"br-office"}]`, networkFirewall + "firewall.outside.masq='0'\nfirewall.outside.masq6='1'\n", []dataplane.NetworkRole{dataplane.NetworkUnknown}},
		{"empty inventory", `[]`, networkFirewall, []dataplane.NetworkRole{}},
	}
	for _, tt := range tests {
		t.Run(tt.name, func(t *testing.T) {
			runner := &fakeRunner{replies: map[string]reply{
				testUBus: {stdout: `{"interface":` + tt.networks + `}`},
				testUCI:  {stdout: tt.firewall},
			}}
			networks, err := dataplane.New(runner.run, dataplane.Options{UCI: testUCI, UBus: testUBus}).Networks(t.Context())
			if err != nil {
				t.Fatal(err)
			}
			got := make([]dataplane.NetworkRole, len(networks))
			for i, network := range networks {
				got[i] = network.Role
			}
			if !reflect.DeepEqual(got, tt.want) {
				t.Errorf("roles = %v, want %v", got, tt.want)
			}
			if networks == nil {
				t.Error("empty inventory must be an array")
			}
		})
	}
}

func TestNetworksFailures(t *testing.T) {
	readErr := errors.New("read unavailable")
	tests := []struct {
		name string
		ubus reply
		uci  reply
		want error
	}{
		{"ubus launch failure", reply{err: readErr}, reply{}, readErr},
		{"ubus exit failure", reply{code: 1}, reply{}, nil},
		{"invalid JSON", reply{stdout: `{`}, reply{}, nil},
		{"missing interfaces", reply{stdout: `{}`}, reply{}, nil},
		{"null interfaces", reply{stdout: `{"interface":null}`}, reply{}, nil},
		{"wrong interface shape", reply{stdout: `{"interface":{}}`}, reply{}, nil},
		{"unnamed interface", reply{stdout: `{"interface":[{"up":true}]}`}, reply{}, nil},
		{"firewall launch failure", reply{stdout: `{"interface":[]}`}, reply{err: readErr}, readErr},
		{"firewall exit failure", reply{stdout: `{"interface":[]}`}, reply{code: 1}, nil},
	}
	for _, tt := range tests {
		t.Run(tt.name, func(t *testing.T) {
			runner := &fakeRunner{replies: map[string]reply{testUBus: tt.ubus, testUCI: tt.uci}}
			got, err := dataplane.New(runner.run, dataplane.Options{UCI: testUCI, UBus: testUBus}).Networks(t.Context())
			if err == nil || got != nil {
				t.Fatalf("networks = %v, error = %v, want no inventory and an error", got, err)
			}
			if tt.want != nil && !errors.Is(err, tt.want) {
				t.Errorf("error = %v, want wrapped %v", err, tt.want)
			}
		})
	}
}

func TestNetworksCancellation(t *testing.T) {
	ctx, cancel := context.WithCancel(t.Context())
	cancel()
	runner := &fakeRunner{}
	_, err := dataplane.New(runner.run, dataplane.Options{UCI: testUCI, UBus: testUBus}).Networks(ctx)
	if !errors.Is(err, context.Canceled) {
		t.Errorf("error = %v, want context canceled", err)
	}
	if len(runner.calls) != 0 {
		t.Errorf("cancelled discovery ran commands: %v", runner.calls)
	}
}

func TestNetworksConflictingBaseDevices(t *testing.T) {
	runner := &fakeRunner{replies: map[string]reply{
		testUBus: {stdout: `{"interface":[{"interface":"office","device":"eth0","l3_device":"eth0.20"},{"interface":"alias","device":"eth1","l3_device":"eth0.20"}]}`},
		testUCI:  {stdout: networkFirewall},
	}}
	networks, err := dataplane.New(runner.run, dataplane.Options{UCI: testUCI, UBus: testUBus}).Networks(t.Context())
	if err != nil {
		t.Fatal(err)
	}
	if len(networks) != 1 || networks[0].BaseDevice != "" {
		t.Errorf("conflicting base devices must stay unresolved: %v", networks)
	}
}

func TestNetworksCancellationDuringRead(t *testing.T) {
	for _, command := range []string{testUBus, testUCI} {
		t.Run(command, func(t *testing.T) {
			ctx, cancel := context.WithCancel(t.Context())
			defer cancel()
			calls := 0
			run := func(_ context.Context, name string, _ ...string) (string, int, error) {
				calls++
				if name == command {
					cancel()
					return "", 1, errors.New("process interrupted")
				}
				return `{"interface":[]}`, 0, nil
			}
			_, err := dataplane.New(run, dataplane.Options{UCI: testUCI, UBus: testUBus}).Networks(ctx)
			if !errors.Is(err, context.Canceled) {
				t.Errorf("error = %v, want context canceled", err)
			}
			wantCalls := 1
			if command == testUCI {
				wantCalls = 2
			}
			if calls != wantCalls {
				t.Errorf("commands = %d, want %d before cancellation", calls, wantCalls)
			}
		})
	}
}

func TestNetworksDeviceSelectorsRemainUnknown(t *testing.T) {
	for _, selector := range []string{"br-*", "br-+", "!br-other", "! br-other", "@inside", "br-[0-9]", "br-?"} {
		t.Run(selector, func(t *testing.T) {
			for _, enabled := range []bool{true, false} {
				firewall := networkFirewall + "firewall.other=zone\nfirewall.other.name='other'\nfirewall.other.device='" + selector + "'\nfirewall.other.masq='1'\n"
				want := dataplane.NetworkUnknown
				if !enabled {
					firewall += "firewall.other.enabled='0'\n"
					want = dataplane.NetworkLocal
				}
				runner := &fakeRunner{replies: map[string]reply{
					testUBus: {stdout: `{"interface":[{"interface":"office","l3_device":"br-office"}]}`},
					testUCI:  {stdout: firewall},
				}}
				networks, err := dataplane.New(runner.run, dataplane.Options{UCI: testUCI, UBus: testUBus}).Networks(t.Context())
				if err != nil {
					t.Fatal(err)
				}
				if len(networks) != 1 || networks[0].Role != want {
					t.Errorf("enabled %v selector %q: networks = %v, want role %s", enabled, selector, networks, want)
				}
			}
		})
	}
}
