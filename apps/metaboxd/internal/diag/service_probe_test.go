package diag_test

import (
	"context"
	"crypto/tls"
	"crypto/x509"
	"encoding/binary"
	"fmt"
	"io"
	"net"
	"net/http"
	"net/http/httptest"
	"net/netip"
	"strconv"
	"strings"
	"sync"
	"sync/atomic"
	"testing"
	"time"

	"metabox/internal/clashapi"
	"metabox/internal/config"
	"metabox/internal/dataplane"
	"metabox/internal/diag"
	"metabox/internal/locale"
)

type probeTargets struct {
	reflectorIP string
	stunIP      string
	dnsIP       string
	httpHits    atomic.Int32
	stunHits    atomic.Int32
	dohHits     atomic.Int32
	wanDNSHits  atomic.Int32
	httpURL     string
	stunAddr    string
	dohURL      string
	wanDNSAddr  string
	dnsInAddr   string
	tlsConfig   *tls.Config
	closeAll    func()
}

func startControlledTargets(t *testing.T, stunDelay time.Duration) *probeTargets {
	t.Helper()
	pt := &probeTargets{
		reflectorIP: "203.0.113.50",
		stunIP:      "203.0.113.51:43210",
		dnsIP:       "198.51.100.44",
	}

	httpsSrv := httptest.NewTLSServer(http.HandlerFunc(func(w http.ResponseWriter, _ *http.Request) {
		pt.httpHits.Add(1)
		_, _ = io.WriteString(w, pt.reflectorIP)
	}))

	dohSrv := httptest.NewTLSServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		pt.dohHits.Add(1)
		body, _ := io.ReadAll(r.Body)
		resp := buildFakeDNSAnswer(body, netip.MustParseAddr(pt.dnsIP).As4())
		w.Header().Set("Content-Type", "application/dns-message")
		_, _ = w.Write(resp)
	}))

	pool := x509.NewCertPool()
	pool.AddCert(httpsSrv.Certificate())
	pool.AddCert(dohSrv.Certificate())
	pt.tlsConfig = &tls.Config{RootCAs: pool}
	pt.httpURL = httpsSrv.URL
	pt.dohURL = dohSrv.URL + "/dns-query"

	stunPC, err := net.ListenPacket("udp", "127.0.0.1:0")
	if err != nil {
		t.Fatalf("stun listen: %v", err)
	}
	pt.stunAddr = stunPC.LocalAddr().String()

	wanDNS, err := net.ListenPacket("udp", "127.0.0.1:0")
	if err != nil {
		t.Fatalf("wan dns listen: %v", err)
	}
	pt.wanDNSAddr = wanDNS.LocalAddr().String()

	dnsIn, err := net.ListenPacket("udp", "127.0.0.1:0")
	if err != nil {
		t.Fatalf("dns-in listen: %v", err)
	}
	pt.dnsInAddr = dnsIn.LocalAddr().String()

	go func() {
		buf := make([]byte, 1500)
		for {
			n, addr, readErr := stunPC.ReadFrom(buf)
			if readErr != nil {
				return
			}
			pt.stunHits.Add(1)
			if stunDelay > 0 {
				time.Sleep(stunDelay)
			}
			if n < 20 {
				continue
			}
			resp := buildFakeSTUNResponse(buf[8:20], netip.MustParseAddrPort(pt.stunIP))
			_, _ = stunPC.WriteTo(resp, addr)
		}
	}()

	serveDNS := func(pc net.PacketConn, hits *atomic.Int32) {
		buf := make([]byte, 1500)
		for {
			n, addr, readErr := pc.ReadFrom(buf)
			if readErr != nil {
				return
			}
			hits.Add(1)
			_, _ = pc.WriteTo(buildFakeDNSAnswer(buf[:n], netip.MustParseAddr(pt.dnsIP).As4()), addr)
		}
	}
	go serveDNS(wanDNS, &pt.wanDNSHits)
	go serveDNS(dnsIn, &atomic.Int32{})

	pt.closeAll = func() {
		httpsSrv.Close()
		dohSrv.Close()
		_ = stunPC.Close()
		_ = wanDNS.Close()
		_ = dnsIn.Close()
	}
	t.Cleanup(pt.closeAll)

	return pt
}

func buildFakeSTUNResponse(tx []byte, mapped netip.AddrPort) []byte {
	const magic = uint32(0x2112A442)
	pkt := make([]byte, 20+12)
	binary.BigEndian.PutUint16(pkt[0:2], 0x0101)
	binary.BigEndian.PutUint16(pkt[2:4], 12)
	binary.BigEndian.PutUint32(pkt[4:8], magic)
	copy(pkt[8:20], tx)

	binary.BigEndian.PutUint16(pkt[20:22], 0x0020) // XOR-MAPPED-ADDRESS
	binary.BigEndian.PutUint16(pkt[22:24], 8)
	pkt[25] = 0x01
	binary.BigEndian.PutUint16(pkt[26:28], mapped.Port()^uint16(magic>>16))
	ip4 := mapped.Addr().As4()
	var cookie [4]byte
	binary.BigEndian.PutUint32(cookie[:], magic)
	for i := range ip4 {
		pkt[28+i] = ip4[i] ^ cookie[i]
	}
	return pkt
}

func buildFakeDNSAnswer(req []byte, ip [4]byte) []byte {
	if len(req) < 12 {
		return nil
	}
	out := make([]byte, 0, len(req)+16)
	out = append(out, req...)
	binary.BigEndian.PutUint16(out[2:4], 0x8180)
	binary.BigEndian.PutUint16(out[6:8], 1) // ANCOUNT=1
	// Pointer to QNAME at offset 12, Type A, Class IN, TTL 60, RDLEN 4, RDATA IPv4.
	out = append(out, 0xC0, 0x0C, 0x00, 0x01, 0x00, 0x01, 0x00, 0x00, 0x00, 0x3C, 0x00, 0x04)
	out = append(out, ip[:]...)
	return out
}

// startSOCKS5TestServer runs a loopback SOCKS5 server supporting TCP CONNECT and optionally UDP ASSOCIATE.
func startSOCKS5TestServer(t *testing.T, allowUDP bool) string {
	t.Helper()
	ln, err := net.Listen("tcp", "127.0.0.1:0")
	if err != nil {
		t.Fatalf("socks listen: %v", err)
	}
	t.Cleanup(func() { _ = ln.Close() })

	go func() {
		for {
			c, accErr := ln.Accept()
			if accErr != nil {
				return
			}
			go handleSOCKS5TestConn(c, allowUDP)
		}
	}()

	return ln.Addr().String()
}

func handleSOCKS5TestConn(c net.Conn, allowUDP bool) {
	defer func() { _ = c.Close() }()
	var greet [3]byte
	if _, err := io.ReadFull(c, greet[:]); err != nil || greet[0] != 0x05 {
		return
	}
	_, _ = c.Write([]byte{0x05, 0x00})

	var hdr [4]byte
	if _, err := io.ReadFull(c, hdr[:]); err != nil {
		return
	}
	var host string
	switch hdr[3] {
	case 0x01:
		var b [4]byte
		_, _ = io.ReadFull(c, b[:])
		host = net.IP(b[:]).String()
	case 0x03:
		var l [1]byte
		_, _ = io.ReadFull(c, l[:])
		hb := make([]byte, int(l[0]))
		_, _ = io.ReadFull(c, hb)
		host = string(hb)
	default:
		_, _ = c.Write([]byte{0x05, 0x08, 0x00, 0x01, 0, 0, 0, 0, 0, 0})
		return
	}
	var portB [2]byte
	_, _ = io.ReadFull(c, portB[:])
	targetAddr := net.JoinHostPort(host, strconv.Itoa(int(binary.BigEndian.Uint16(portB[:]))))

	switch hdr[1] {
	case 0x01: // CONNECT
		up, err := net.Dial("tcp", targetAddr)
		if err != nil {
			_, _ = c.Write([]byte{0x05, 0x05, 0x00, 0x01, 0, 0, 0, 0, 0, 0})
			return
		}
		defer func() { _ = up.Close() }()
		_, _ = c.Write([]byte{0x05, 0x00, 0x00, 0x01, 127, 0, 0, 1, 0, 0})
		var wg sync.WaitGroup
		wg.Add(2)
		go func() { defer wg.Done(); _, _ = io.Copy(up, c) }()
		go func() { defer wg.Done(); _, _ = io.Copy(c, up) }()
		wg.Wait()
	case 0x03: // UDP ASSOCIATE
		if !allowUDP {
			_, _ = c.Write([]byte{0x05, 0x07, 0x00, 0x01, 0, 0, 0, 0, 0, 0})
			return
		}
		relay, err := net.ListenPacket("udp", "127.0.0.1:0")
		if err != nil {
			_, _ = c.Write([]byte{0x05, 0x01, 0x00, 0x01, 0, 0, 0, 0, 0, 0})
			return
		}
		defer func() { _ = relay.Close() }()
		ra := relay.LocalAddr().(*net.UDPAddr)
		reply := []byte{0x05, 0x00, 0x00, 0x01, 127, 0, 0, 1, byte(ra.Port >> 8), byte(ra.Port)}
		_, _ = c.Write(reply)

		go func() {
			buf := make([]byte, 2048)
			for {
				n, clientAddr, rErr := relay.ReadFrom(buf)
				if rErr != nil || n < 10 || buf[3] != 0x01 {
					return
				}
				dest := &net.UDPAddr{
					IP:   net.IP(buf[4:8]),
					Port: int(binary.BigEndian.Uint16(buf[8:10])),
				}
				up, dErr := net.DialUDP("udp", nil, dest)
				if dErr != nil {
					continue
				}
				_, _ = up.Write(buf[10:n])
				respBuf := make([]byte, 2048)
				_ = up.SetReadDeadline(time.Now().Add(time.Second))
				rn, uErr := up.Read(respBuf)
				_ = up.Close()
				if uErr == nil {
					pkt := append([]byte{0, 0, 0, 1}, buf[4:10]...)
					pkt = append(pkt, respBuf[:rn]...)
					_, _ = relay.WriteTo(pkt, clientAddr)
				}
			}
		}()

		_, _ = io.Copy(io.Discard, c)
	default:
		_, _ = c.Write([]byte{0x05, 0x07, 0x00, 0x01, 0, 0, 0, 0, 0, 0})
	}
}

type fakeDirectCapableTransport struct {
	failPaths map[string]error
	onDial    func(path, kind string)
}

func (f fakeDirectCapableTransport) DialTCP(
	ctx context.Context,
	path string,
	_ clashapi.ServiceRouteConfig,
	network, addr string,
) (net.Conn, diag.ProbeMethod, error) {
	if f.onDial != nil {
		f.onDial(path, "tcp")
	}
	if err := f.failPaths[path]; err != nil {
		return nil, diag.ProbeMethodBoundSOCKS5, err
	}
	if path == "direct" {
		conn, err := (&net.Dialer{Timeout: time.Second}).DialContext(ctx, network, addr)
		return conn, diag.ProbeMethodDirectSocketMark, err
	}
	return nil, diag.ProbeMethodNone, diag.ErrMethodUnavailable
}

func (f fakeDirectCapableTransport) DialUDP(
	_ context.Context,
	path string,
	_ clashapi.ServiceRouteConfig,
	addr string,
) (net.PacketConn, net.Addr, diag.ProbeMethod, error) {
	if f.onDial != nil {
		f.onDial(path, "udp")
	}
	if err := f.failPaths[path]; err != nil {
		return nil, nil, diag.ProbeMethodBoundSOCKS5, err
	}
	if path == "direct" {
		ua, err := net.ResolveUDPAddr("udp", addr)
		if err != nil {
			return nil, nil, diag.ProbeMethodDirectSocketMark, err
		}
		pc, err := net.ListenPacket("udp", "127.0.0.1:0")
		return pc, ua, diag.ProbeMethodDirectSocketMark, err
	}
	return nil, nil, diag.ProbeMethodNone, diag.ErrMethodUnavailable
}

func findProbe(list []diag.ServiceProbeResult, proto diag.ProbeProtocol) diag.ServiceProbeResult {
	for _, item := range list {
		if item.Protocol == proto {
			return item
		}
	}
	return diag.ServiceProbeResult{}
}

func TestServiceProbeScopedPathsAndSOCKS5(t *testing.T) {
	pt := startControlledTargets(t, 0)
	socksAddr := startSOCKS5TestServer(t, true)
	_, portStr, _ := net.SplitHostPort(socksAddr)
	socksPort, _ := strconv.Atoi(portStr)
	_, dnsInPortStr, _ := net.SplitHostPort(pt.dnsInAddr)
	dnsInPort, _ := strconv.Atoi(dnsInPortStr)

	cfgJSON := fmt.Sprintf(`{
		"inbounds": [
			{"tag": "dns-in", "type": "direct", "listen": "127.0.0.1", "listen_port": %d, "network": "udp"},
			{"tag": "probe-proxy", "type": "socks", "listen": "127.0.0.1", "listen_port": %d}
		],
		"outbounds": [
			{"tag": "proxy", "type": "selector", "outbounds": ["hk-01"]},
			{"tag": "direct", "type": "direct"}
		],
		"dns": {
			"servers": [{"tag": "dns-remote", "type": "https", "server": %q, "detour": "proxy"}],
			"rules": [{"rule_set": "youtube", "server": "dns-remote"}]
		},
		"route": {
			"rules": [
				{"inbound": "probe-proxy", "outbound": "proxy"},
				{"rule_set": "youtube", "outbound": "proxy"}
			]
		}
	}`, dnsInPort, socksPort, pt.dohURL)

	etag := strconv.Quote(config.Sum([]byte(cfgJSON)))
	checker := diag.NewServiceChecker(
		fakeConfig{data: []byte(cfgJSON)},
		fakeVerifier{
			verified: true,
			source: fakeRuntime{bodies: map[string]string{
				"/proxies":     `{"proxies":{"proxy":{"type":"Selector","now":"hk-01"}}}`,
				"/connections": `{"connections":[]}`,
			}},
		},
		fakeDevices{},
		diag.ServiceOptions{
			Lang:         locale.English,
			Plane:        fakePlane{model: dataplane.Model{DNSPort: dnsInPort, SelfMark: 1}},
			HTTPURL:      pt.httpURL,
			STUNAddr:     pt.stunAddr,
			DNSDomain:    "youtube.example",
			WANResolver:  pt.wanDNSAddr,
			Timeout:      2 * time.Second,
			TLSConfig:    pt.tlsConfig,
			RuntimeAlive: func(context.Context) bool { return true },
		},
	)

	report, err := checker.ProbeService(t.Context(), diag.ServiceProbeRequest{
		Target: diag.ServiceTarget{ETag: etag, Service: "youtube"},
		Direct: false,
	})
	if err != nil {
		t.Fatalf("ProbeService: %v", err)
	}
	if len(report.DirectProbes) != 0 {
		t.Fatalf("DirectProbes should be empty unless Direct=true, got %+v", report.DirectProbes)
	}

	tcp := findProbe(report.Probes, diag.ProbeProtocolTCPHTTPS)
	if tcp.Status != diag.ProbeStatusObserved || tcp.Method != diag.ProbeMethodBoundSOCKS5 || tcp.Observed != pt.reflectorIP {
		t.Errorf("tcp probe: %+v", tcp)
	}
	if tcp.Source != "router" || tcp.Attribution != diag.AttributionIPReflectorOnly {
		t.Errorf("tcp attribution/source: %+v", tcp)
	}

	udp := findProbe(report.Probes, diag.ProbeProtocolUDPSTUN)
	if udp.Status != diag.ProbeStatusObserved || udp.Method != diag.ProbeMethodBoundSOCKS5 || udp.Observed != pt.stunIP {
		t.Errorf("udp stun probe: %+v", udp)
	}

	dnsRes := findProbe(report.Probes, diag.ProbeProtocolDNS)
	if dnsRes.Status != diag.ProbeStatusObserved || dnsRes.Method != diag.ProbeMethodIndependentDoH || dnsRes.Observed != pt.dnsIP {
		t.Errorf("dns probe: %+v", dnsRes)
	}
}

func TestServiceProbeNoDirectFallbackWhenRoutedProxyUnavailable(t *testing.T) {
	pt := startControlledTargets(t, 0)
	deadLn, err := net.Listen("tcp", "127.0.0.1:0")
	if err != nil {
		t.Fatalf("listen: %v", err)
	}
	_, deadPortStr, _ := net.SplitHostPort(deadLn.Addr().String())
	deadPort, _ := strconv.Atoi(deadPortStr)
	_ = deadLn.Close() // Closed immediately so bound proxy fails with connection refused.

	_, dnsInPortStr, _ := net.SplitHostPort(pt.dnsInAddr)
	dnsInPort, _ := strconv.Atoi(dnsInPortStr)

	cfgJSON := fmt.Sprintf(`{
		"inbounds": [
			{"tag": "probe-proxy", "type": "socks", "listen": "127.0.0.1", "listen_port": %d}
		],
		"outbounds": [
			{"tag": "proxy", "type": "selector", "outbounds": ["hk-01"]},
			{"tag": "direct", "type": "direct"}
		],
		"dns": {
			"servers": [{"tag": "dns-remote", "type": "https", "server": %q, "detour": "proxy"}],
			"rules": [{"rule_set": "youtube", "server": "dns-remote"}]
		},
		"route": {
			"rules": [
				{"inbound": "probe-proxy", "outbound": "proxy"},
				{"rule_set": "youtube", "outbound": "proxy"}
			]
		}
	}`, deadPort, pt.dohURL)

	checker := diag.NewServiceChecker(
		fakeConfig{data: []byte(cfgJSON)},
		fakeVerifier{
			verified: true,
			source: fakeRuntime{bodies: map[string]string{
				"/proxies":     `{"proxies":{"proxy":{"type":"Selector","now":"hk-01"}}}`,
				"/connections": `{"connections":[]}`,
			}},
		},
		fakeDevices{},
		diag.ServiceOptions{
			Lang:        locale.English,
			Plane:       fakePlane{model: dataplane.Model{DNSPort: dnsInPort, SelfMark: 1}},
			HTTPURL:     pt.httpURL,
			STUNAddr:    pt.stunAddr,
			DNSDomain:   "youtube.example",
			WANResolver: pt.wanDNSAddr,
			Timeout:     time.Second,
			TLSConfig:   pt.tlsConfig,
		},
	)

	// Run routed probe WITHOUT direct comparison -> controlled targets MUST NOT receive direct hits.
	res, err := checker.ProbeService(t.Context(), diag.ServiceProbeRequest{
		Target: diag.ServiceTarget{Service: "youtube"},
		Direct: false,
	})
	if err != nil {
		t.Fatalf("ProbeService: %v", err)
	}
	for _, proto := range []diag.ProbeProtocol{diag.ProbeProtocolTCPHTTPS, diag.ProbeProtocolUDPSTUN, diag.ProbeProtocolDNS} {
		p := findProbe(res.Probes, proto)
		if p.Status != diag.ProbeStatusUnavailable || p.Reason != diag.ProbeReasonProxyUnavailable {
			t.Errorf("%s expected unavailable/proxy_unavailable, got %+v", proto, p)
		}
	}
	if pt.httpHits.Load() != 0 || pt.stunHits.Load() != 0 || pt.dohHits.Load() != 0 || pt.wanDNSHits.Load() != 0 {
		t.Fatalf("routed proxy failure leaked to controlled targets directly: http=%d stun=%d doh=%d dns=%d",
			pt.httpHits.Load(), pt.stunHits.Load(), pt.dohHits.Load(), pt.wanDNSHits.Load())
	}

	// Explicit direct comparison uses a direct-capable transport and reaches WAN separately.
	directChecker := diag.NewServiceChecker(
		fakeConfig{data: []byte(cfgJSON)},
		nil,
		fakeDevices{},
		diag.ServiceOptions{
			Lang:        locale.English,
			Plane:       fakePlane{model: dataplane.Model{DNSPort: dnsInPort, SelfMark: 1}},
			Transport:   fakeDirectCapableTransport{},
			HTTPURL:     pt.httpURL,
			STUNAddr:    pt.stunAddr,
			DNSDomain:   "youtube.example",
			WANResolver: pt.wanDNSAddr,
			Timeout:     time.Second,
			TLSConfig:   pt.tlsConfig,
		},
	)
	withDirect, err := directChecker.ProbeService(t.Context(), diag.ServiceProbeRequest{
		Target: diag.ServiceTarget{Service: "youtube"},
		Direct: true,
	})
	if err != nil {
		t.Fatalf("ProbeService direct: %v", err)
	}
	if len(withDirect.DirectProbes) != 3 {
		t.Fatalf("expected 3 DirectProbes, got %d", len(withDirect.DirectProbes))
	}
	if got := findProbe(withDirect.DirectProbes, diag.ProbeProtocolDNS); got.Method != diag.ProbeMethodWANObservation || got.Observed != pt.dnsIP {
		t.Errorf("direct DNS expected wan_observation=%s, got %+v", pt.dnsIP, got)
	}
	if got := findProbe(withDirect.Probes, diag.ProbeProtocolTCPHTTPS); got.Status != diag.ProbeStatusUnknown || got.Reason != diag.ProbeReasonMethodUnavailable {
		t.Errorf("routed probe without proxy method should remain unknown/method_unavailable: %+v", got)
	}
}

func TestServiceProbeUnknownMethodsTimeoutsAndDraft(t *testing.T) {
	t.Run("timeout and unsupported UDP return explicit reasons", func(t *testing.T) {
		pt := startControlledTargets(t, 300*time.Millisecond)
		socksTCPOnly := startSOCKS5TestServer(t, false) // rejects UDP ASSOCIATE
		_, portStr, _ := net.SplitHostPort(socksTCPOnly)
		socksPort, _ := strconv.Atoi(portStr)
		_, dnsInPortStr, _ := net.SplitHostPort(pt.dnsInAddr)
		dnsInPort, _ := strconv.Atoi(dnsInPortStr)

		cfgJSON := fmt.Sprintf(`{
			"inbounds": [
				{"tag": "dns-in", "type": "direct", "listen": "127.0.0.1", "listen_port": %d, "network": "udp"},
				{"tag": "probe-proxy", "type": "socks", "listen": "127.0.0.1", "listen_port": %d}
			],
			"outbounds": [{"tag": "proxy", "type": "selector", "outbounds": ["hk-01"]}],
			"route": {
				"rules": [
					{"inbound": "probe-proxy", "outbound": "proxy"},
					{"rule_set": "youtube", "outbound": "proxy"}
				]
			}
		}`, dnsInPort, socksPort)

		checker := diag.NewServiceChecker(
			fakeConfig{data: []byte(cfgJSON)},
			nil,
			fakeDevices{},
			diag.ServiceOptions{
				Lang:      locale.English,
				Plane:     fakePlane{model: dataplane.Model{DNSPort: dnsInPort}},
				HTTPURL:   pt.httpURL,
				STUNAddr:  pt.stunAddr,
				DNSDomain: "youtube.example",
				Timeout:   2 * time.Second,
				TLSConfig: pt.tlsConfig,
			},
		)

		res, err := checker.ProbeService(t.Context(), diag.ServiceProbeRequest{
			Target: diag.ServiceTarget{Service: "youtube"},
		})
		if err != nil {
			t.Fatalf("ProbeService: %v", err)
		}
		if tcp := findProbe(res.Probes, diag.ProbeProtocolTCPHTTPS); tcp.Status != diag.ProbeStatusObserved || tcp.Observed != pt.reflectorIP {
			t.Errorf("tcp expected observed, got %+v", tcp)
		}
		if udp := findProbe(res.Probes, diag.ProbeProtocolUDPSTUN); udp.Status != diag.ProbeStatusUnknown || udp.Reason != diag.ProbeReasonMethodUnavailable {
			t.Errorf("udp expected unknown/method_unavailable, got %+v", udp)
		}
		if dnsRes := findProbe(res.Probes, diag.ProbeProtocolDNS); dnsRes.Status != diag.ProbeStatusObserved || dnsRes.Method != diag.ProbeMethodRouterResolver {
			t.Errorf("dns expected observed router_resolver, got %+v", dnsRes)
		}

		// Timeout test on slow STUN server via direct transport.
		slowChecker := diag.NewServiceChecker(
			fakeConfig{data: []byte(`{"outbounds":[{"tag":"direct","type":"direct"}],"route":{"rules":[{"rule_set":"youtube","outbound":"direct"}]}}`)},
			nil,
			fakeDevices{},
			diag.ServiceOptions{
				Lang:      locale.English,
				Transport: fakeDirectCapableTransport{},
				HTTPURL:   "",
				STUNAddr:  pt.stunAddr,
				DNSDomain: "",
				Timeout:   50 * time.Millisecond,
			},
		)
		slowRes, err := slowChecker.ProbeService(t.Context(), diag.ServiceProbeRequest{
			Target: diag.ServiceTarget{Service: "youtube"},
		})
		if err != nil {
			t.Fatalf("slow ProbeService: %v", err)
		}
		if udp := findProbe(slowRes.Probes, diag.ProbeProtocolUDPSTUN); udp.Status != diag.ProbeStatusUnknown || udp.Reason != diag.ProbeReasonTimeout {
			t.Errorf("slow stun expected unknown/timeout, got %+v", udp)
		}
		if tcp := findProbe(slowRes.Probes, diag.ProbeProtocolTCPHTTPS); tcp.Status != diag.ProbeStatusUnknown || tcp.Reason != diag.ProbeReasonTargetUnset {
			t.Errorf("unset http expected unknown/target_unset, got %+v", tcp)
		}
	})

	t.Run("draft-only target sends no probes", func(t *testing.T) {
		pt := startControlledTargets(t, 0)
		checker := diag.NewServiceChecker(
			fakeConfig{data: []byte(`{"route":{"rules":[{"rule_set":"youtube","outbound":"direct"}]}}`)},
			nil,
			fakeDevices{},
			diag.ServiceOptions{
				HTTPURL:     pt.httpURL,
				STUNAddr:    pt.stunAddr,
				DNSDomain:   "youtube.example",
				WANResolver: pt.wanDNSAddr,
				TLSConfig:   pt.tlsConfig,
			},
		)
		res, err := checker.ProbeService(t.Context(), diag.ServiceProbeRequest{
			Target: diag.ServiceTarget{Service: "youtube", Draft: true},
			Direct: true,
		})
		if err != nil {
			t.Fatalf("ProbeService: %v", err)
		}
		if res.Target.Status != diag.TargetDraftOnly || len(res.Probes) != 0 || len(res.DirectProbes) != 0 {
			t.Errorf("expected no probes for draft_only, got %+v", res)
		}
		if pt.httpHits.Load() != 0 || pt.stunHits.Load() != 0 {
			t.Errorf("draft_only triggered hits: http=%d stun=%d", pt.httpHits.Load(), pt.stunHits.Load())
		}
	})

	t.Run("blocked route reports blocked_route unavailable", func(t *testing.T) {
		checker := diag.NewServiceChecker(
			fakeConfig{data: []byte(`{"route":{"rules":[{"rule_set":"ads","action":"reject"}]}}`)},
			nil,
			fakeDevices{},
			diag.ServiceOptions{HTTPURL: "https://example.invalid", STUNAddr: "127.0.0.1:3478"},
		)
		res, err := checker.ProbeService(t.Context(), diag.ServiceProbeRequest{
			Target: diag.ServiceTarget{Service: "ads"},
		})
		if err != nil {
			t.Fatalf("ProbeService: %v", err)
		}
		if tcp := findProbe(res.Probes, diag.ProbeProtocolTCPHTTPS); tcp.Status != diag.ProbeStatusUnknown || tcp.Reason != diag.ProbeReasonUnsupported {
			t.Errorf("reject action expected unsupported, got %+v", tcp)
		}
		if strings.TrimSpace(res.CheckedAt) == "" {
			t.Errorf("expected CheckedAt populated")
		}
	})
}
