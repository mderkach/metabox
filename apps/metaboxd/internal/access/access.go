// Package access reads panel listener and HTTPS settings from OpenWrt UCI
// and evaluates pending drift against the running daemon's startup flags.
package access

import (
	"context"
	"errors"
	"io/fs"
	"net"
	"net/netip"
	"os/exec"
	"slices"
	"strconv"
	"strings"

	"metabox/internal/uci"
)

const (
	uciPackage     = "metabox"
	uciSectionName = "main"
	uciSectionType = "metabox"

	defaultListenPort      = 8088
	defaultListenInterface = "lan"
)

// Runner runs an external command and returns its stdout and exit code.
type Runner func(ctx context.Context, name string, args ...string) (stdout string, exitCode int, err error)

// ConfigStatus describes whether saved OpenWrt UCI settings were read and validated.
type ConfigStatus string

// UCI configuration read and validation outcomes.
const (
	StatusAvailable   ConfigStatus = "available"
	StatusInvalid     ConfigStatus = "invalid"
	StatusUnavailable ConfigStatus = "unavailable"
	StatusReadFailed  ConfigStatus = "read_failed"
)

// ListenMode describes how metabox.main selects listener addresses.
type ListenMode string

// Listener address selection modes in metabox.main.
const (
	ModeInterfaces ListenMode = "interfaces"
	ModeAddress    ListenMode = "address"
)

// TLSSource describes how the panel obtains its HTTPS certificate.
type TLSSource string

// Panel HTTPS certificate sources.
const (
	TLSNone     TLSSource = "none"
	TLSDaemonCA TLSSource = "daemon_ca"
	TLSCustom   TLSSource = "custom"
)

// DriftField identifies a saved UCI setting that differs from the running daemon.
type DriftField string

// Deterministic drift flags comparing saved UCI options against startup flags.
const (
	DriftHTTPS          DriftField = "https"
	DriftTLSCertificate DriftField = "tls_certificate"
	DriftListenPort     DriftField = "listen_port"
	DriftListenAddress  DriftField = "listen_address"
)

// Configured is the read-only projection of metabox.main in UCI.
type Configured struct {
	Status           ConfigStatus
	ListenMode       ListenMode
	ListenInterfaces []string
	ListenAddress    string
	ListenPort       int
	HTTPSEnabled     *bool
	TLSSource        TLSSource
	InvalidFields    []string

	// Kept unexported so drift detection can compare configured certificate paths
	// without exposing filesystem paths to API clients.
	httpsCert string
	httpsKey  string
}

// Runtime holds the daemon's startup listener and TLS flags used for drift checks.
type Runtime struct {
	RequestedAddrs []string
	HTTPS          bool
	TLSSource      TLSSource
	HTTPSCert      string
	HTTPSKey       string
}

// Reader reads metabox.main on demand without caching.
type Reader struct {
	run Runner
	uci string
}

// New creates a read-only metabox.main UCI reader.
func New(run Runner, uciPath string) *Reader {
	return &Reader{run: run, uci: uciPath}
}

// Read inspects metabox.main via UCI without substituting defaults on read failures.
func (r *Reader) Read(ctx context.Context) (Configured, error) {
	if err := ctx.Err(); err != nil {
		return Configured{}, err
	}
	if r.uci == "" || r.run == nil {
		return Configured{Status: StatusUnavailable}, nil
	}

	out, code, err := r.run(ctx, r.uci, "-q", "show", uciPackage)
	if err := ctx.Err(); err != nil {
		return Configured{}, err
	}
	if err != nil {
		if errors.Is(err, fs.ErrNotExist) || errors.Is(err, exec.ErrNotFound) {
			return Configured{Status: StatusUnavailable}, nil
		}

		return Configured{Status: StatusReadFailed}, nil
	}

	if code != 0 && code != 1 {
		return Configured{Status: StatusReadFailed}, nil
	}
	if code == 1 {
		return defaults(), nil
	}

	for _, section := range uci.Parse(out, uciPackage) {
		if section.Name == uciSectionName && section.Type == uciSectionType {
			return decode(section), nil
		}
	}

	return defaults(), nil
}

// Drift reports deterministic mismatches between valid saved UCI options and startup flags.
func Drift(configured Configured, rt Runtime) []DriftField {
	drift := []DriftField{}
	if configured.Status != StatusAvailable && configured.Status != StatusInvalid {
		return drift
	}

	if configured.ListenMode == ModeAddress && configured.ListenPort > 0 {
		if !matchesSingleAddress(rt.RequestedAddrs, configured.ListenAddress, configured.ListenPort) {
			drift = append(drift, DriftListenAddress)
		}
	}

	if configured.ListenMode == ModeInterfaces && configured.ListenPort > 0 {
		if anyPortDiffers(rt.RequestedAddrs, configured.ListenPort) {
			drift = append(drift, DriftListenPort)
		}
	}

	if configured.HTTPSEnabled != nil && *configured.HTTPSEnabled != rt.HTTPS {
		drift = append(drift, DriftHTTPS)
	}

	if configured.HTTPSEnabled != nil && *configured.HTTPSEnabled && rt.HTTPS && configured.TLSSource != "" {
		if configured.TLSSource != rt.TLSSource || configured.httpsCert != rt.HTTPSCert || configured.httpsKey != rt.HTTPSKey {
			drift = append(drift, DriftTLSCertificate)
		}
	}

	return drift
}

func defaults() Configured {
	httpsEnabled := false

	return Configured{
		Status:           StatusAvailable,
		ListenMode:       ModeInterfaces,
		ListenInterfaces: []string{defaultListenInterface},
		ListenPort:       defaultListenPort,
		HTTPSEnabled:     &httpsEnabled,
		TLSSource:        TLSNone,
	}
}

func decode(section uci.Section) Configured {
	cfg := Configured{Status: StatusAvailable}
	var invalid []string

	listenAddr := strings.TrimSpace(section.Option("listen_addr"))
	if listenAddr != "" {
		cfg.ListenMode = ModeAddress
		cfg.ListenAddress = listenAddr
	} else {
		cfg.ListenMode = ModeInterfaces
		cfg.ListenInterfaces = parseInterfaces(section.Options["listen_interface"])
	}

	if rawPort, ok := optionValue(section, "listen_port"); !ok || rawPort == "" {
		cfg.ListenPort = defaultListenPort
	} else if port, err := strconv.Atoi(rawPort); err != nil || port < 1 || port > 65535 {
		invalid = append(invalid, "listen_port")
	} else {
		cfg.ListenPort = port
	}

	if rawHTTPS, ok := optionValue(section, "https"); !ok || rawHTTPS == "" {
		v := false
		cfg.HTTPSEnabled = &v
	} else if v, ok := parseBool(rawHTTPS); ok {
		cfg.HTTPSEnabled = &v
	} else {
		invalid = append(invalid, "https")
	}

	certPath := strings.TrimSpace(section.Option("https_cert"))
	keyPath := strings.TrimSpace(section.Option("https_key"))
	switch {
	case certPath != "" && keyPath == "":
		invalid = append(invalid, "https_key")
	case certPath == "" && keyPath != "":
		invalid = append(invalid, "https_cert")
	default:
		cfg.httpsCert = certPath
		cfg.httpsKey = keyPath
	}

	if cfg.HTTPSEnabled != nil {
		switch {
		case !*cfg.HTTPSEnabled:
			cfg.TLSSource = TLSNone
		case certPath != "" && keyPath != "":
			cfg.TLSSource = TLSCustom
		case certPath == "" && keyPath == "":
			cfg.TLSSource = TLSDaemonCA
		}
	}

	if len(invalid) > 0 {
		slices.Sort(invalid)
		cfg.Status = StatusInvalid
		cfg.InvalidFields = invalid
	}

	return cfg
}

func optionValue(section uci.Section, name string) (string, bool) {
	values, ok := section.Options[name]
	if !ok || len(values) == 0 {
		return "", false
	}

	return values[0], true
}

func parseInterfaces(values []string) []string {
	var out []string
	for _, value := range values {
		out = append(out, strings.Fields(value)...)
	}

	if len(out) == 0 {
		return []string{defaultListenInterface}
	}

	return out
}

func parseBool(raw string) (bool, bool) {
	switch raw {
	case "1", "on", "true", "yes", "enabled":
		return true, true
	case "0", "off", "false", "no", "disabled":
		return false, true
	default:
		return false, false
	}
}

func matchesSingleAddress(addrs []string, wantAddr string, wantPort int) bool {
	if len(addrs) != 1 {
		return false
	}

	gotHost, gotPortStr, err := net.SplitHostPort(addrs[0])
	if err != nil {
		return false
	}

	gotPort, err := strconv.Atoi(gotPortStr)
	if err != nil || gotPort != wantPort {
		return false
	}

	return normalizeHost(gotHost) == normalizeHost(wantAddr)
}

func anyPortDiffers(addrs []string, wantPort int) bool {
	for _, addr := range addrs {
		_, gotPortStr, err := net.SplitHostPort(addr)
		if err != nil {
			return true
		}

		gotPort, err := strconv.Atoi(gotPortStr)
		if err != nil || gotPort != wantPort {
			return true
		}
	}

	return false
}

func normalizeHost(host string) string {
	host = strings.TrimSpace(host)
	host = strings.TrimSuffix(strings.TrimPrefix(host, "["), "]")
	if addr, err := netip.ParseAddr(host); err == nil {
		return addr.Unmap().String()
	}

	return strings.ToLower(host)
}
