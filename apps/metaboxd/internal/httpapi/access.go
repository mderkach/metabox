package httpapi

import (
	"context"
	"net"
	"net/http"
	"net/netip"
	"net/url"
	"slices"
	"strings"
	"time"

	"metabox/internal/access"
	"metabox/internal/contract"
)

// AccessReader reads saved panel listener and HTTPS settings from OpenWrt UCI.
type AccessReader interface {
	Read(ctx context.Context) (access.Configured, error)
}

func (s *Server) handleAccess(w http.ResponseWriter, r *http.Request) {
	observed := s.observedAccess()

	cfg := access.Configured{Status: access.StatusUnavailable}
	if s.access != nil {
		var err error
		cfg, err = s.access.Read(r.Context())
		if err != nil {
			fail(s.log, w, r, err)

			return
		}
	}

	rawDrift := access.Drift(cfg, access.Runtime{
		RequestedAddrs: s.requestedAddrs,
		HTTPS:          s.https,
		TLSSource:      access.TLSSource(observed.TLS.Source),
		HTTPSCert:      s.httpsCert,
		HTTPSKey:       s.httpsKey,
	})

	drift := make([]contract.PanelDriftField, 0, len(rawDrift))
	for _, field := range rawDrift {
		drift = append(drift, contract.PanelDriftField(field))
	}

	writeJSON(s.log, w, http.StatusOK, contract.PanelAccess{
		Observed:   observed,
		Configured: configuredAccessOut(cfg),
		Drift:      drift,
	})
}

func (s *Server) observedAccess() contract.PanelAccessObserved {
	bound := nonNilStrings(s.boundAddrs)
	failed := nonNilStrings(s.failedAddrs)

	restrictions := contract.PanelRestrictionsObserved{
		HostPolicy:    contract.PanelHostIPAndLocalhost,
		OriginPolicy:  contract.PanelOriginSameHost,
		AllowedOrigin: s.allowedOrigin,
	}
	if s.allowedOrigin != "" {
		if u, err := url.Parse(s.allowedOrigin); err == nil && u.Host != "" && u.Hostname() != "" {
			restrictions.AllowedOriginHost = strings.ToLower(u.Hostname())
		}
	}

	return contract.PanelAccessObserved{
		Listeners: contract.PanelListenersObserved{
			Bound:    bound,
			Failed:   failed,
			Wildcard: hasWildcardAddr(bound),
		},
		Restrictions: restrictions,
		TLS:          s.observedTLS(),
	}
}

func (s *Server) observedTLS() contract.PanelTLSObserved {
	if !s.https {
		return contract.PanelTLSObserved{
			Enabled:      false,
			Source:       contract.PanelTLSNone,
			RedirectHTTP: false,
		}
	}

	out := contract.PanelTLSObserved{
		Enabled:      true,
		RedirectHTTP: true,
	}

	if s.tlsMeta != nil {
		meta := s.tlsMeta()
		if len(meta.Hosts) > 0 {
			out.Hosts = slices.Clone(meta.Hosts)
		}
		if !meta.ExpiresAt.IsZero() {
			out.ExpiresAt = meta.ExpiresAt.UTC().Format(time.RFC3339)
		}
		if meta.DaemonCA {
			out.Source = contract.PanelTLSDaemonCA
			if meta.CAAvailable {
				out.CAURL = caPath
			}
			out.CASHA256 = meta.CASHA256
			if !meta.CAExpiresAt.IsZero() {
				out.CAExpiresAt = meta.CAExpiresAt.UTC().Format(time.RFC3339)
			}

			return out
		}

		out.Source = contract.PanelTLSCustom

		return out
	}

	if s.ca != nil {
		out.Source = contract.PanelTLSDaemonCA
		out.CAURL = caPath
	} else {
		out.Source = contract.PanelTLSCustom
	}

	return out
}

func configuredAccessOut(cfg access.Configured) contract.PanelAccessConfigured {
	out := contract.PanelAccessConfigured{
		Status:        contract.PanelConfigStatus(cfg.Status),
		ListenMode:    contract.PanelListenMode(cfg.ListenMode),
		ListenAddress: cfg.ListenAddress,
		ListenPort:    cfg.ListenPort,
		HTTPSEnabled:  cfg.HTTPSEnabled,
		TLSSource:     contract.PanelTLSSource(cfg.TLSSource),
	}
	if len(cfg.ListenInterfaces) > 0 {
		out.ListenInterfaces = slices.Clone(cfg.ListenInterfaces)
	}
	if len(cfg.InvalidFields) > 0 {
		out.InvalidFields = slices.Clone(cfg.InvalidFields)
	}

	return out
}

func nonNilStrings(values []string) []string {
	if len(values) == 0 {
		return []string{}
	}

	return slices.Clone(values)
}

func hasWildcardAddr(addrs []string) bool {
	for _, addr := range addrs {
		host := addr
		if h, _, err := net.SplitHostPort(addr); err == nil {
			host = h
		}
		host = strings.TrimSuffix(strings.TrimPrefix(host, "["), "]")
		if ip, err := netip.ParseAddr(host); err == nil && ip.IsUnspecified() {
			return true
		}
	}

	return false
}
