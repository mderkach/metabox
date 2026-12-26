package diag

import (
	"context"
	"encoding/json"
	"errors"
	"log/slog"
	"strings"
	"testing"
	"time"

	"metabox/internal/config"
	"metabox/internal/contract"
	"metabox/internal/dataplane"
	"metabox/internal/locale"
	"metabox/internal/logs"
	"metabox/internal/singbox"
)

type fakeBundleService struct {
	state singbox.State
	check singbox.DataplaneCheck
	rev   singbox.RevisionIdentity
	err   error
}

func (f fakeBundleService) State(context.Context) (singbox.State, error) { return f.state, f.err }
func (f fakeBundleService) ReadDataplaneCheck(context.Context) (singbox.DataplaneCheck, error) {
	return f.check, f.err
}
func (f fakeBundleService) LoadedRevision(context.Context) (singbox.RevisionIdentity, error) {
	return f.rev, f.err
}

type fakeBundleConfig struct {
	raw        []byte
	err        error
	lastRunSum string
	stats      map[string]config.ListStat
	sums       map[string]string
}

func (f fakeBundleConfig) Read(context.Context) ([]byte, error)           { return f.raw, f.err }
func (f fakeBundleConfig) LastRunningSum(context.Context) (string, error) { return f.lastRunSum, nil }
func (f fakeBundleConfig) ListStats(context.Context) (map[string]config.ListStat, error) {
	return f.stats, nil
}
func (f fakeBundleConfig) ListSums(context.Context) (map[string]string, error) { return f.sums, nil }

type fakeBundlePlane struct {
	model   dataplane.Model
	err     error
	applied bool
	reason  dataplane.AppliedReason
	chains  []string
	nets    []dataplane.Network
}

func (f fakeBundlePlane) Model(context.Context) (dataplane.Model, error) { return f.model, f.err }
func (f fakeBundlePlane) Applied(context.Context) (bool, dataplane.AppliedReason, error) {
	return f.applied, f.reason, f.err
}
func (f fakeBundlePlane) Chains(context.Context) ([]string, dataplane.AppliedReason, error) {
	return f.chains, f.reason, f.err
}
func (f fakeBundlePlane) Networks(context.Context) ([]dataplane.Network, error) {
	return f.nets, f.err
}

type fakeObserver struct {
	report Report
	err    error
}

func (f fakeObserver) Observe(context.Context, string) (Report, error) { return f.report, f.err }

type fakeLogReader struct {
	tail logs.Snapshot
	err  error
}

func (f fakeLogReader) Tail(context.Context, int, logs.Level) (logs.Snapshot, error) {
	return f.tail, f.err
}

func TestBundlerMasksSecretsAndFiltersNFT(t *testing.T) {
	rawCfg := []byte(`{
		// commented secret "password": "comment-pass"
		"outbounds": [{"type": "vless", "tag": "proxy-1", "uuid": "secret-uuid-123"}],
		"providers": [{"type": "remote", "url": "https://sub.example/path?token=topsecret"}],
		"route": {
			"rules": [
				// Rule https://rule.example/list?key=abc
				{"domain": ["example.com"], "outbound": "proxy-1"}
			]
		}
	}`)

	nftSample := `table inet fw4 {
	chain unrelated {
		# private comment
		accept
	}
	set metabox_src_ip {
		type ipv4_addr
		elements = { 192.168.1.50 }
	}
	chain metabox_redirect {
		meta mark 0x64 return
		counter packets 42 bytes 3000 redirect to :5331
	}
	chain dstnat {
		type nat hook prerouting priority dstnat; policy accept;
		iifname "wan" accept
		counter packets 10 bytes 600 jump metabox_redirect_lanac
	}
}`

	tracer := NewTracer(nil, TracerOptions{})
	defer tracer.Close()
	logger := slog.New(tracer.LogHandler())
	if _, err := tracer.Start(context.Background(), 30); err != nil {
		t.Fatalf("tracer.Start err = %v", err)
	}
	logger.Debug("trace line https://trace.example/sub?token=xyz")
	tracer.Stop()

	bundler := NewBundler(BundlerOptions{
		DaemonVersion: "1.2.3",
		Core:          contract.Core{Type: "sing-box", Version: "1.12.0"},
		Runtime:       contract.Runtime{Sources: []contract.RuntimeSource{contract.SourceClashAPI}},
		StartedAt:     time.Date(2026, 4, 1, 10, 0, 0, 0, time.UTC),
		Now:           func() time.Time { return time.Date(2026, 4, 1, 10, 5, 0, 0, time.UTC) },
		Settings: BundleSettings{
			AuthEnabled:          func() bool { return true },
			MCPEnabled:           func() bool { return true },
			HTTPSEnabled:         true,
			CustomHTTPSCert:      true,
			Lang:                 locale.English,
			LogLevel:             "info",
			ConfirmWindowSeconds: 60,
		},
		Service: fakeBundleService{
			state: singbox.State{
				Failed:    true,
				Running:   false,
				LastError: `Get "https://sub.example/feed?token=errsecret": timeout`,
			},
			check: singbox.DataplaneOK,
			rev:   singbox.RevisionIdentity{SHA256: config.Sum(rawCfg)},
		},
		Config: fakeBundleConfig{
			raw: rawCfg,
			stats: map[string]config.ListStat{
				"work.json": {Size: 128},
			},
			sums: map[string]string{
				"work.json": "deadbeef",
			},
		},
		IsSecretKey: func(k string) bool { return k == "uuid" || k == "password" },
		Plane: fakeBundlePlane{
			model:   dataplane.Defaults(),
			applied: true,
			chains:  []string{"metabox_redirect"},
			nets:    []dataplane.Network{{Name: "lan", Device: "br-lan", Active: true, Role: dataplane.NetworkLocal}},
		},
		Observer: fakeObserver{
			report: Report{Checks: []Check{{Name: NameChains, Status: StatusOK}}},
		},
		Logs: fakeLogReader{
			tail: logs.Snapshot{
				Source: logs.SourceLogread,
				Entries: []logs.Entry{{
					Level:   logs.LevelWarn,
					Message: `download failed https://rules.example/list.srs?token=logsecret`,
				}},
			},
		},
		Tracer:    tracer,
		IPBinary:  "/sbin/ip",
		NFTBinary: "/usr/sbin/nft",
		Exec: func(_ context.Context, name string, _ ...string) ([]byte, error) {
			if name == "/usr/sbin/nft" {
				return []byte(nftSample), nil
			}
			return []byte("0: from all lookup local"), nil
		},
	})

	bundle := bundler.Assemble(context.Background(), BundleRequest{
		Lines:        50,
		IncludeTrace: true,
	})

	encoded, err := json.Marshal(bundle)
	if err != nil {
		t.Fatalf("json.Marshal(bundle) err = %v", err)
	}
	text := string(encoded)

	for _, leaked := range []string{
		"secret-uuid-123",
		"comment-pass",
		"topsecret",
		"key=abc",
		"errsecret",
		"logsecret",
		"token=xyz",
		"private comment",
		"unrelated",
	} {
		if strings.Contains(text, leaked) {
			t.Errorf("bundle leaked %q", leaked)
		}
	}

	if bundle.Kind != "metabox.diagnostic-bundle" || bundle.Restorable {
		t.Fatalf("unexpected envelope: kind=%q restorable=%v", bundle.Kind, bundle.Restorable)
	}
	if bundle.DaemonUptimeSeconds != 300 {
		t.Fatalf("uptime = %d, want 300", bundle.DaemonUptimeSeconds)
	}
	if bundle.Config.Status != contract.DiagnosticSectionOK || len(bundle.Config.Data.LocalRuleSets) != 1 {
		t.Fatalf("config section = %+v", bundle.Config)
	}
	if !strings.Contains(bundle.Network.Data.NFTMetabox, "metabox_redirect") || !strings.Contains(bundle.Network.Data.NFTMetabox, "jump metabox_redirect_lanac") {
		t.Fatalf("nft output missing expected metabox rules: %q", bundle.Network.Data.NFTMetabox)
	}
	if bundle.Trace == nil || bundle.Trace.Status != contract.DiagnosticSectionOK || len(bundle.Trace.Entries) != 1 {
		t.Fatalf("trace section = %+v", bundle.Trace)
	}
}

func TestBundlerDegradedSubsystemsReturnPartialBundle(t *testing.T) {
	bundler := NewBundler(BundlerOptions{
		DaemonVersion: "1.2.3",
		Config:        fakeBundleConfig{err: config.ErrNoConfig},
		Plane:         fakeBundlePlane{err: dataplane.ErrUnavailable},
		Logs:          fakeLogReader{err: errors.New("logread missing")},
	})

	bundle := bundler.Assemble(context.Background(), BundleRequest{IncludeTrace: true})

	if bundle.System.Status != contract.DiagnosticSectionOK {
		t.Errorf("system status = %s, want ok", bundle.System.Status)
	}
	if bundle.Config.Status != contract.DiagnosticSectionUnavailable || bundle.Config.Reason != "config_missing" {
		t.Errorf("config section = %+v", bundle.Config)
	}
	if bundle.Diagnostics.Status != contract.DiagnosticSectionUnavailable {
		t.Errorf("diagnostics status = %s, want unavailable", bundle.Diagnostics.Status)
	}
	if bundle.Network.Status != contract.DiagnosticSectionUnavailable {
		t.Errorf("network status = %s, want unavailable", bundle.Network.Status)
	}
	if bundle.Logs.Status != contract.DiagnosticSectionUnavailable {
		t.Errorf("logs status = %s, want unavailable", bundle.Logs.Status)
	}
	if bundle.Trace == nil || bundle.Trace.Status != contract.DiagnosticSectionUnavailable {
		t.Errorf("trace section = %+v", bundle.Trace)
	}
}

func TestBundlerReflectsLiveCoreBuild(t *testing.T) {
	liveVersion := "1.14.3-extended-2.7.3"
	liveTags := []string{"with_quic"}

	bundler := NewBundler(BundlerOptions{
		DaemonVersion: "0.2.0",
		Core:          contract.Core{Type: "sing-box", Version: "1.14.3-extended-2.7.3"},
		LiveCoreBuild: func() (string, []string) {
			return liveVersion, liveTags
		},
		Service: fakeBundleService{state: singbox.State{Running: true, Uptime: 30 * time.Second}},
		Config:  fakeBundleConfig{err: config.ErrNoConfig},
	})

	liveVersion = "1.14.10-extended-2.7.6"
	liveTags = []string{"with_quic", "with_utls"}

	bundle := bundler.Assemble(context.Background(), BundleRequest{})
	sys := bundle.System.Data
	if sys == nil || sys.Core.Version != "1.14.10-extended-2.7.6" || sys.Core.Variant != "extended" {
		t.Fatalf("bundle core = %+v", sys)
	}
	if sys.Core.Build == nil || len(sys.Core.Build.Tags) != 2 {
		t.Fatalf("bundle core build = %+v", sys.Core.Build)
	}
	if sys.Service == nil || sys.Service.Binary != "1.14.10-extended-2.7.6" {
		t.Fatalf("bundle service = %+v", sys.Service)
	}
}
