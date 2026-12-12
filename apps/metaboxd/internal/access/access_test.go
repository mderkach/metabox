package access_test

import (
	"context"
	"errors"
	"io/fs"
	"os/exec"
	"slices"
	"testing"

	"metabox/internal/access"
)

func boolPtr(v bool) *bool { return &v }

func TestReaderRead(t *testing.T) {
	tests := []struct {
		name           string
		uciPath        string
		stdout         string
		exitCode       int
		runErr         error
		wantStatus     access.ConfigStatus
		wantMode       access.ListenMode
		wantInterfaces []string
		wantAddr       string
		wantPort       int
		wantHTTPS      *bool
		wantTLSSource  access.TLSSource
		wantInvalid    []string
	}{
		{
			name:           "defaults when metabox config is absent",
			uciPath:        "/sbin/uci",
			exitCode:       1,
			wantStatus:     access.StatusAvailable,
			wantMode:       access.ModeInterfaces,
			wantInterfaces: []string{"lan"},
			wantPort:       8088,
			wantHTTPS:      boolPtr(false),
			wantTLSSource:  access.TLSNone,
		},
		{
			name:           "defaults when main section is absent",
			uciPath:        "/sbin/uci",
			stdout:         "metabox.dataplane=dataplane\nmetabox.dataplane.enabled='1'\n",
			wantStatus:     access.StatusAvailable,
			wantMode:       access.ModeInterfaces,
			wantInterfaces: []string{"lan"},
			wantPort:       8088,
			wantHTTPS:      boolPtr(false),
			wantTLSSource:  access.TLSNone,
		},
		{
			name:    "interfaces mode with multiple networks and daemon CA",
			uciPath: "/sbin/uci",
			stdout: "" +
				"metabox.main=metabox\n" +
				"metabox.main.listen_interface='lan' 'guest wifi'\n" +
				"metabox.main.listen_port='8443'\n" +
				"metabox.main.https='1'\n",
			wantStatus:     access.StatusAvailable,
			wantMode:       access.ModeInterfaces,
			wantInterfaces: []string{"lan", "guest", "wifi"},
			wantPort:       8443,
			wantHTTPS:      boolPtr(true),
			wantTLSSource:  access.TLSDaemonCA,
		},
		{
			name:    "explicit listen address and custom certificate pair",
			uciPath: "/sbin/uci",
			stdout: "" +
				"metabox.main=metabox\n" +
				"metabox.main.listen_addr='fd00::1'\n" +
				"metabox.main.listen_port='9443'\n" +
				"metabox.main.https='yes'\n" +
				"metabox.main.https_cert='/etc/ssl/panel.crt'\n" +
				"metabox.main.https_key='/etc/ssl/panel.key'\n",
			wantStatus:    access.StatusAvailable,
			wantMode:      access.ModeAddress,
			wantAddr:      "fd00::1",
			wantPort:      9443,
			wantHTTPS:     boolPtr(true),
			wantTLSSource: access.TLSCustom,
		},
		{
			name:    "invalid port, boolean, and half certificate pair keep valid sibling fields",
			uciPath: "/sbin/uci",
			stdout: "" +
				"metabox.main=metabox\n" +
				"metabox.main.listen_interface='lan'\n" +
				"metabox.main.listen_port='70000'\n" +
				"metabox.main.https='maybe'\n" +
				"metabox.main.https_cert='/etc/ssl/panel.crt'\n",
			wantStatus:     access.StatusInvalid,
			wantMode:       access.ModeInterfaces,
			wantInterfaces: []string{"lan"},
			wantPort:       0,
			wantHTTPS:      nil,
			wantTLSSource:  "",
			wantInvalid:    []string{"https", "https_key", "listen_port"},
		},
		{
			name:    "key without certificate marks https_cert invalid",
			uciPath: "/sbin/uci",
			stdout: "" +
				"metabox.main=metabox\n" +
				"metabox.main.https='1'\n" +
				"metabox.main.https_key='/etc/ssl/panel.key'\n",
			wantStatus:     access.StatusInvalid,
			wantMode:       access.ModeInterfaces,
			wantInterfaces: []string{"lan"},
			wantPort:       8088,
			wantHTTPS:      boolPtr(true),
			wantTLSSource:  "",
			wantInvalid:    []string{"https_cert"},
		},
		{
			name:       "empty uci flag reports unavailable",
			uciPath:    "",
			wantStatus: access.StatusUnavailable,
		},
		{
			name:       "missing uci executable reports unavailable",
			uciPath:    "/sbin/uci",
			runErr:     exec.ErrNotFound,
			wantStatus: access.StatusUnavailable,
		},
		{
			name:       "not exist error reports unavailable",
			uciPath:    "/sbin/uci",
			runErr:     fs.ErrNotExist,
			wantStatus: access.StatusUnavailable,
		},
		{
			name:       "command error reports read_failed without defaults",
			uciPath:    "/sbin/uci",
			runErr:     errors.New("permission denied"),
			wantStatus: access.StatusReadFailed,
		},
		{
			name:       "unexpected exit code reports read_failed without defaults",
			uciPath:    "/sbin/uci",
			exitCode:   2,
			wantStatus: access.StatusReadFailed,
		},
	}

	for _, tt := range tests {
		t.Run(tt.name, func(t *testing.T) {
			reader := access.New(func(context.Context, string, ...string) (string, int, error) {
				return tt.stdout, tt.exitCode, tt.runErr
			}, tt.uciPath)

			got, err := reader.Read(t.Context())
			if err != nil {
				t.Fatalf("Read: %v", err)
			}

			if got.Status != tt.wantStatus {
				t.Errorf("Status = %q, want %q", got.Status, tt.wantStatus)
			}
			if got.ListenMode != tt.wantMode {
				t.Errorf("ListenMode = %q, want %q", got.ListenMode, tt.wantMode)
			}
			if !slices.Equal(got.ListenInterfaces, tt.wantInterfaces) {
				t.Errorf("ListenInterfaces = %v, want %v", got.ListenInterfaces, tt.wantInterfaces)
			}
			if got.ListenAddress != tt.wantAddr {
				t.Errorf("ListenAddress = %q, want %q", got.ListenAddress, tt.wantAddr)
			}
			if got.ListenPort != tt.wantPort {
				t.Errorf("ListenPort = %d, want %d", got.ListenPort, tt.wantPort)
			}
			if (got.HTTPSEnabled == nil) != (tt.wantHTTPS == nil) ||
				(got.HTTPSEnabled != nil && *got.HTTPSEnabled != *tt.wantHTTPS) {
				t.Errorf("HTTPSEnabled = %v, want %v", got.HTTPSEnabled, tt.wantHTTPS)
			}
			if got.TLSSource != tt.wantTLSSource {
				t.Errorf("TLSSource = %q, want %q", got.TLSSource, tt.wantTLSSource)
			}
			if !slices.Equal(got.InvalidFields, tt.wantInvalid) {
				t.Errorf("InvalidFields = %v, want %v", got.InvalidFields, tt.wantInvalid)
			}
		})
	}
}

func TestReaderReadPropagatesContextCancellation(t *testing.T) {
	ctx, cancel := context.WithCancel(t.Context())
	cancel()

	reader := access.New(func(context.Context, string, ...string) (string, int, error) {
		return "", 0, nil
	}, "/sbin/uci")

	if _, err := reader.Read(ctx); !errors.Is(err, context.Canceled) {
		t.Fatalf("err = %v, want context.Canceled", err)
	}
}

func TestDrift(t *testing.T) {
	readCfg := func(t *testing.T, stdout string) access.Configured {
		t.Helper()
		r := access.New(func(context.Context, string, ...string) (string, int, error) {
			return stdout, 0, nil
		}, "/sbin/uci")
		cfg, err := r.Read(t.Context())
		if err != nil {
			t.Fatalf("Read: %v", err)
		}

		return cfg
	}

	tests := []struct {
		name string
		cfg  access.Configured
		rt   access.Runtime
		want []access.DriftField
	}{
		{
			name: "no drift when interfaces mode port and https match",
			cfg: readCfg(t, ""+
				"metabox.main=metabox\n"+
				"metabox.main.listen_interface='lan' 'guest'\n"+
				"metabox.main.listen_port='8088'\n"+
				"metabox.main.https='0'\n"),
			rt: access.Runtime{
				RequestedAddrs: []string{"192.168.1.1:8088", "192.168.2.1:8088"},
				HTTPS:          false,
				TLSSource:      access.TLSNone,
			},
			want: []access.DriftField{},
		},
		{
			name: "listen_port drift when startup address uses another port",
			cfg: readCfg(t, ""+
				"metabox.main=metabox\n"+
				"metabox.main.listen_interface='lan'\n"+
				"metabox.main.listen_port='8443'\n"+
				"metabox.main.https='0'\n"),
			rt: access.Runtime{
				RequestedAddrs: []string{"192.168.1.1:8088"},
				HTTPS:          false,
				TLSSource:      access.TLSNone,
			},
			want: []access.DriftField{access.DriftListenPort},
		},
		{
			name: "listen_address matches bracketed and unbracketed IPv6 identically",
			cfg: readCfg(t, ""+
				"metabox.main=metabox\n"+
				"metabox.main.listen_addr='[fd00:0::1]'\n"+
				"metabox.main.listen_port='8088'\n"+
				"metabox.main.https='0'\n"),
			rt: access.Runtime{
				RequestedAddrs: []string{"[fd00::1]:8088"},
				HTTPS:          false,
				TLSSource:      access.TLSNone,
			},
			want: []access.DriftField{},
		},
		{
			name: "listen_address drift when startup address or count differs",
			cfg: readCfg(t, ""+
				"metabox.main=metabox\n"+
				"metabox.main.listen_addr='192.168.1.1'\n"+
				"metabox.main.listen_port='8088'\n"+
				"metabox.main.https='0'\n"),
			rt: access.Runtime{
				RequestedAddrs: []string{"192.168.1.1:8088", "192.168.2.1:8088"},
				HTTPS:          false,
				TLSSource:      access.TLSNone,
			},
			want: []access.DriftField{access.DriftListenAddress},
		},
		{
			name: "https drift when enabled in UCI while running plain HTTP",
			cfg: readCfg(t, ""+
				"metabox.main=metabox\n"+
				"metabox.main.listen_port='8088'\n"+
				"metabox.main.https='1'\n"),
			rt: access.Runtime{
				RequestedAddrs: []string{"192.168.1.1:8088"},
				HTTPS:          false,
				TLSSource:      access.TLSNone,
			},
			want: []access.DriftField{access.DriftHTTPS},
		},
		{
			name: "tls_certificate drift when custom certificate path changed",
			cfg: readCfg(t, ""+
				"metabox.main=metabox\n"+
				"metabox.main.listen_port='8088'\n"+
				"metabox.main.https='1'\n"+
				"metabox.main.https_cert='/etc/ssl/new.crt'\n"+
				"metabox.main.https_key='/etc/ssl/new.key'\n"),
			rt: access.Runtime{
				RequestedAddrs: []string{"192.168.1.1:8088"},
				HTTPS:          true,
				TLSSource:      access.TLSCustom,
				HTTPSCert:      "/etc/ssl/old.crt",
				HTTPSKey:       "/etc/ssl/old.key",
			},
			want: []access.DriftField{access.DriftTLSCertificate},
		},
		{
			name: "tls_certificate drift when switching between daemon_ca and custom",
			cfg: readCfg(t, ""+
				"metabox.main=metabox\n"+
				"metabox.main.listen_port='8088'\n"+
				"metabox.main.https='1'\n"+
				"metabox.main.https_cert='/etc/ssl/panel.crt'\n"+
				"metabox.main.https_key='/etc/ssl/panel.key'\n"),
			rt: access.Runtime{
				RequestedAddrs: []string{"192.168.1.1:8088"},
				HTTPS:          true,
				TLSSource:      access.TLSDaemonCA,
			},
			want: []access.DriftField{access.DriftTLSCertificate},
		},
		{
			name: "no drift when UCI is unavailable or read_failed",
			cfg:  access.Configured{Status: access.StatusReadFailed},
			rt: access.Runtime{
				RequestedAddrs: []string{"192.168.1.1:8088"},
				HTTPS:          true,
				TLSSource:      access.TLSDaemonCA,
			},
			want: []access.DriftField{},
		},
	}

	for _, tt := range tests {
		t.Run(tt.name, func(t *testing.T) {
			got := access.Drift(tt.cfg, tt.rt)
			if !slices.Equal(got, tt.want) {
				t.Errorf("Drift = %v, want %v", got, tt.want)
			}
		})
	}
}
