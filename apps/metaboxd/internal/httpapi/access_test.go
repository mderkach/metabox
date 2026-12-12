package httpapi_test

import (
	"context"
	"encoding/json"
	"errors"
	"io"
	"log/slog"
	"net/http"
	"net/http/httptest"
	"net/netip"
	"slices"
	"strings"
	"testing"
	"time"

	"metabox/internal/access"
	"metabox/internal/auth"
	"metabox/internal/cert"
	"metabox/internal/contract"
	"metabox/internal/httpapi"
)

func newAccessUCIReader(stdout string, exitCode int, err error) *access.Reader {
	return access.New(func(context.Context, string, ...string) (string, int, error) {
		return stdout, exitCode, err
	}, "/sbin/uci")
}

func TestAccessRequiresSessionWhenPasswordProtected(t *testing.T) {
	store := &memoryAuthStore{}
	guard, err := auth.New(t.Context(), store, auth.Options{Log: slog.New(slog.DiscardHandler)})
	if err != nil {
		t.Fatalf("auth.New: %v", err)
	}
	if _, err := guard.SetPassword(t.Context(), netip.MustParseAddr("192.168.1.10"), "", panelPassword, "192.168.1.10"); err != nil {
		t.Fatalf("SetPassword: %v", err)
	}

	srv := httpapi.NewServer(&fakeApplier{}, nil, slog.New(slog.DiscardHandler), httpapi.Options{
		Auth:       guard,
		BoundAddrs: []string{"192.168.1.1:8088"},
	})

	req := httptest.NewRequest(http.MethodGet, "http://192.168.1.1:8088/api/access", nil)
	rec := httptest.NewRecorder()
	srv.ServeHTTP(rec, req)

	if rec.Code != http.StatusUnauthorized {
		t.Fatalf("status = %d, want 401", rec.Code)
	}

	var apiErr contract.Error
	if err := json.Unmarshal(rec.Body.Bytes(), &apiErr); err != nil {
		t.Fatalf("decode error: %v", err)
	}
	if apiErr.Code != contract.ErrUnauthorized {
		t.Errorf("code = %q, want %q", apiErr.Code, contract.ErrUnauthorized)
	}
}

func TestAccessPlainHTTPWithDriftAndBindFailure(t *testing.T) {
	uciOut := "" +
		"metabox.main=metabox\n" +
		"metabox.main.listen_interface='lan' 'guest'\n" +
		"metabox.main.listen_port='8443'\n" +
		"metabox.main.https='1'\n"

	srv := httpapi.NewServer(&fakeApplier{}, nil, slog.New(slog.DiscardHandler), httpapi.Options{
		AllowedOrigin:  "http://Panel.Local:5173",
		RequestedAddrs: []string{"192.168.1.1:8088", "192.168.2.1:8088"},
		BoundAddrs:     []string{"192.168.1.1:8088"},
		FailedAddrs:    []string{"192.168.2.1:8088"},
		Access:         newAccessUCIReader(uciOut, 0, nil),
	})

	req := httptest.NewRequest(http.MethodGet, "http://192.168.1.1:8088/api/access", nil)
	rec := httptest.NewRecorder()
	srv.ServeHTTP(rec, req)

	if rec.Code != http.StatusOK {
		t.Fatalf("status = %d, want 200; body=%s", rec.Code, rec.Body.String())
	}
	if got := rec.Header().Get("Cache-Control"); got != "no-store" {
		t.Errorf("Cache-Control = %q, want no-store", got)
	}

	var body contract.PanelAccess
	if err := json.Unmarshal(rec.Body.Bytes(), &body); err != nil {
		t.Fatalf("decode: %v", err)
	}

	if !slices.Equal(body.Observed.Listeners.Bound, []string{"192.168.1.1:8088"}) {
		t.Errorf("bound = %v", body.Observed.Listeners.Bound)
	}
	if !slices.Equal(body.Observed.Listeners.Failed, []string{"192.168.2.1:8088"}) {
		t.Errorf("failed = %v", body.Observed.Listeners.Failed)
	}
	if body.Observed.Listeners.Wildcard {
		t.Error("wildcard = true, want false")
	}
	if body.Observed.Restrictions.HostPolicy != contract.PanelHostIPAndLocalhost {
		t.Errorf("host_policy = %q", body.Observed.Restrictions.HostPolicy)
	}
	if body.Observed.Restrictions.OriginPolicy != contract.PanelOriginSameHost {
		t.Errorf("origin_policy = %q", body.Observed.Restrictions.OriginPolicy)
	}
	if body.Observed.Restrictions.AllowedOrigin != "http://Panel.Local:5173" ||
		body.Observed.Restrictions.AllowedOriginHost != "panel.local" {
		t.Errorf("allowed origin = %+v", body.Observed.Restrictions)
	}
	if body.Observed.TLS.Enabled || body.Observed.TLS.Source != contract.PanelTLSNone || body.Observed.TLS.RedirectHTTP {
		t.Errorf("tls = %+v, want disabled none", body.Observed.TLS)
	}
	if body.Configured.Status != contract.PanelConfigAvailable {
		t.Errorf("configured.status = %q", body.Configured.Status)
	}
	if body.Configured.ListenMode != contract.PanelListenInterfaces ||
		!slices.Equal(body.Configured.ListenInterfaces, []string{"lan", "guest"}) ||
		body.Configured.ListenPort != 8443 {
		t.Errorf("configured listeners = %+v", body.Configured)
	}
	if !slices.Equal(body.Drift, []contract.PanelDriftField{contract.PanelDriftListenPort, contract.PanelDriftHTTPS}) {
		t.Errorf("drift = %v", body.Drift)
	}
}

func TestAccessWildcardDetection(t *testing.T) {
	for _, bound := range []string{"0.0.0.0:8088", "[::]:8088"} {
		t.Run(bound, func(t *testing.T) {
			srv := httpapi.NewServer(&fakeApplier{}, nil, slog.New(slog.DiscardHandler), httpapi.Options{
				BoundAddrs: []string{bound},
			})

			req := httptest.NewRequest(http.MethodGet, "http://127.0.0.1:8088/api/access", nil)
			rec := httptest.NewRecorder()
			srv.ServeHTTP(rec, req)

			var body contract.PanelAccess
			if err := json.Unmarshal(rec.Body.Bytes(), &body); err != nil {
				t.Fatalf("decode: %v", err)
			}
			if !body.Observed.Listeners.Wildcard {
				t.Errorf("bound %q: wildcard = false, want true", bound)
			}
			if body.Configured.Status != contract.PanelConfigUnavailable {
				t.Errorf("configured.status = %q, want unavailable", body.Configured.Status)
			}
		})
	}
}

func TestAccessTLSModesAndPrivacy(t *testing.T) {
	leafExpiry := time.Date(2028, time.June, 15, 12, 0, 0, 0, time.UTC)
	caExpiry := time.Date(2036, time.June, 15, 12, 0, 0, 0, time.UTC)

	t.Run("daemon_ca exposes CA download and fingerprint", func(t *testing.T) {
		srv := httpapi.NewServer(&fakeApplier{}, nil, slog.New(slog.DiscardHandler), httpapi.Options{
			HTTPS:      true,
			BoundAddrs: []string{"192.168.1.1:8088"},
			TLSMetadata: func() cert.Metadata {
				return cert.Metadata{
					DaemonCA:    true,
					CAAvailable: true,
					Hosts:       []string{"127.0.0.1", "192.168.1.1", "localhost"},
					ExpiresAt:   leafExpiry,
					CASHA256:    "AA:BB:CC",
					CAExpiresAt: caExpiry,
				}
			},
		})

		req := httptest.NewRequest(http.MethodGet, "https://192.168.1.1:8088/api/access", nil)
		rec := httptest.NewRecorder()
		srv.ServeHTTP(rec, req)

		if rec.Code != http.StatusOK {
			t.Fatalf("status = %d, want 200", rec.Code)
		}

		var body contract.PanelAccess
		if err := json.Unmarshal(rec.Body.Bytes(), &body); err != nil {
			t.Fatalf("decode: %v", err)
		}

		if !body.Observed.TLS.Enabled || body.Observed.TLS.Source != contract.PanelTLSDaemonCA || !body.Observed.TLS.RedirectHTTP {
			t.Errorf("tls = %+v", body.Observed.TLS)
		}
		if body.Observed.TLS.CAURL != "/metabox-ca.crt" || body.Observed.TLS.CASHA256 != "AA:BB:CC" {
			t.Errorf("ca fields = %+v", body.Observed.TLS)
		}
		if body.Observed.TLS.ExpiresAt != "2028-06-15T12:00:00Z" || body.Observed.TLS.CAExpiresAt != "2036-06-15T12:00:00Z" {
			t.Errorf("expiries = %+v", body.Observed.TLS)
		}
	})

	t.Run("custom certificate omits CA fields and private key paths while detecting path drift", func(t *testing.T) {
		uciOut := "" +
			"metabox.main=metabox\n" +
			"metabox.main.listen_port='8088'\n" +
			"metabox.main.https='1'\n" +
			"metabox.main.https_cert='/etc/ssl/new-panel.crt'\n" +
			"metabox.main.https_key='/etc/ssl/secret-panel.key'\n"

		srv := httpapi.NewServer(&fakeApplier{}, nil, slog.New(slog.DiscardHandler), httpapi.Options{
			HTTPS:          true,
			HTTPSCert:      "/etc/ssl/old-panel.crt",
			HTTPSKey:       "/etc/ssl/old-secret.key",
			RequestedAddrs: []string{"192.168.1.1:8088"},
			BoundAddrs:     []string{"192.168.1.1:8088"},
			Access:         newAccessUCIReader(uciOut, 0, nil),
			TLSMetadata: func() cert.Metadata {
				return cert.Metadata{
					Hosts:     []string{"192.168.1.1", "router.local"},
					ExpiresAt: leafExpiry,
				}
			},
		})

		req := httptest.NewRequest(http.MethodGet, "https://192.168.1.1:8088/api/access", nil)
		rec := httptest.NewRecorder()
		srv.ServeHTTP(rec, req)

		raw, err := io.ReadAll(rec.Result().Body)
		if err != nil {
			t.Fatalf("read body: %v", err)
		}
		text := string(raw)
		for _, forbidden := range []string{"/metabox-ca.crt", "secret-panel.key", "old-secret.key", "new-panel.crt", "old-panel.crt"} {
			if strings.Contains(text, forbidden) {
				t.Errorf("response leaked %q: %s", forbidden, text)
			}
		}

		var body contract.PanelAccess
		if err := json.Unmarshal(raw, &body); err != nil {
			t.Fatalf("decode: %v", err)
		}
		if body.Observed.TLS.Source != contract.PanelTLSCustom || body.Observed.TLS.CAURL != "" || body.Observed.TLS.CASHA256 != "" {
			t.Errorf("custom tls = %+v", body.Observed.TLS)
		}
		if !slices.Equal(body.Drift, []contract.PanelDriftField{contract.PanelDriftTLSCertificate}) {
			t.Errorf("drift = %v, want [tls_certificate]", body.Drift)
		}
	})
}

func TestAccessKeepsObservedWhenUCIReadFails(t *testing.T) {
	srv := httpapi.NewServer(&fakeApplier{}, nil, slog.New(slog.DiscardHandler), httpapi.Options{
		BoundAddrs: []string{"192.168.1.1:8088"},
		Access:     newAccessUCIReader("", 0, errors.New("uci timed out")),
	})

	req := httptest.NewRequest(http.MethodGet, "http://192.168.1.1:8088/api/access", nil)
	rec := httptest.NewRecorder()
	srv.ServeHTTP(rec, req)

	if rec.Code != http.StatusOK {
		t.Fatalf("status = %d, want 200", rec.Code)
	}
	if strings.Contains(rec.Body.String(), "uci timed out") {
		t.Errorf("response leaked raw command error: %s", rec.Body.String())
	}

	var body contract.PanelAccess
	if err := json.Unmarshal(rec.Body.Bytes(), &body); err != nil {
		t.Fatalf("decode: %v", err)
	}
	if !slices.Equal(body.Observed.Listeners.Bound, []string{"192.168.1.1:8088"}) {
		t.Errorf("bound = %v", body.Observed.Listeners.Bound)
	}
	if body.Configured.Status != contract.PanelConfigReadFailed {
		t.Errorf("configured.status = %q, want read_failed", body.Configured.Status)
	}
	if body.Configured.ListenPort != 0 || len(body.Configured.ListenInterfaces) != 0 {
		t.Errorf("read_failed substituted defaults: %+v", body.Configured)
	}
}
