package diag

import (
	"bufio"
	"context"
	"crypto/rand"
	"encoding/binary"
	"errors"
	"fmt"
	"io"
	"net"
	"net/http"
	"net/netip"
	"slices"
	"strconv"
	"strings"
	"syscall"
	"time"

	"metabox/internal/clashapi"
	"metabox/internal/egress"
)

const (
	stunMagicCookie   = uint32(0x2112A442)
	stunHeaderLen     = 20
	stunTypeReq       = uint16(0x0001)
	stunTypeResp      = uint16(0x0101)
	stunAttrMapped    = uint16(0x0001)
	stunAttrXORMapped = uint16(0x0020)

	dnsHeaderLen = 12
	dnsClassIN   = uint16(1)
	dnsTypeA     = uint16(1)
	dnsTypeAAAA  = uint16(28)

	socksVersion5 = byte(0x05)
	socksAuthNone = byte(0x00)
	socksCmdConn  = byte(0x01)
	socksCmdUDP   = byte(0x03)
	socksAtypIPv4 = byte(0x01)
	socksAtypHost = byte(0x03)
	socksAtypIPv6 = byte(0x04)
)

type probeError struct {
	reason ProbeReason
	err    error
}

func (e probeError) Error() string {
	if e.err == nil {
		return string(e.reason)
	}

	return e.err.Error()
}

func (e probeError) Unwrap() error { return e.err }

type defaultRouteTransport struct {
	plane   DataplaneModelReader
	timeout time.Duration
}

func newDefaultRouteTransport(plane DataplaneModelReader, timeout time.Duration) defaultRouteTransport {
	if timeout <= 0 {
		timeout = defaultServiceTimeout
	}

	return defaultRouteTransport{plane: plane, timeout: timeout}
}

func (t defaultRouteTransport) DialTCP(
	ctx context.Context,
	path string,
	cfg clashapi.ServiceRouteConfig,
	network, addr string,
) (net.Conn, ProbeMethod, error) {
	if path == "direct" {
		control, err := t.directControl(ctx)
		if err != nil {
			return nil, ProbeMethodNone, err
		}

		dialer := &net.Dialer{Control: control, Timeout: t.timeout}
		conn, err := dialer.DialContext(ctx, network, addr)
		if err != nil {
			return nil, ProbeMethodDirectSocketMark, classifyDialError(err, ProbeReasonRequestFailed)
		}

		return conn, ProbeMethodDirectSocketMark, nil
	}

	in, found := findBoundProxyInbound(cfg, path)
	if !found {
		return nil, ProbeMethodNone, probeError{reason: ProbeReasonMethodUnavailable}
	}

	proxyAddr := net.JoinHostPort(loopbackHost(in.Listen), strconv.Itoa(in.ListenPort))
	if in.Type == "http" {
		conn, err := dialHTTPConnect(ctx, proxyAddr, addr, t.timeout)
		if err != nil {
			return nil, ProbeMethodBoundHTTPProxy, classifyDialError(err, ProbeReasonProxyUnavailable)
		}

		return conn, ProbeMethodBoundHTTPProxy, nil
	}

	conn, err := dialSOCKS5TCP(ctx, proxyAddr, addr, t.timeout)
	if err != nil {
		return nil, ProbeMethodBoundSOCKS5, classifyDialError(err, ProbeReasonProxyUnavailable)
	}

	return conn, ProbeMethodBoundSOCKS5, nil
}

func (t defaultRouteTransport) DialUDP(
	ctx context.Context,
	path string,
	cfg clashapi.ServiceRouteConfig,
	addr string,
) (net.PacketConn, net.Addr, ProbeMethod, error) {
	if path == "direct" {
		control, err := t.directControl(ctx)
		if err != nil {
			return nil, nil, ProbeMethodNone, err
		}

		target, err := net.ResolveUDPAddr("udp", addr)
		if err != nil {
			return nil, nil, ProbeMethodDirectSocketMark, probeError{reason: ProbeReasonRequestFailed, err: err}
		}

		lc := net.ListenConfig{Control: control}
		pc, err := lc.ListenPacket(ctx, "udp", "")
		if err != nil {
			return nil, nil, ProbeMethodDirectSocketMark, classifyDialError(err, ProbeReasonRequestFailed)
		}

		return pc, target, ProbeMethodDirectSocketMark, nil
	}

	in, found := findBoundProxyInbound(cfg, path)
	if !found || in.Type == "http" {
		return nil, nil, ProbeMethodNone, probeError{reason: ProbeReasonMethodUnavailable}
	}

	proxyAddr := net.JoinHostPort(loopbackHost(in.Listen), strconv.Itoa(in.ListenPort))
	pc, target, err := dialSOCKS5UDP(ctx, proxyAddr, addr, t.timeout)
	if err != nil {
		return nil, nil, ProbeMethodBoundSOCKS5, classifyDialError(err, ProbeReasonProxyUnavailable)
	}

	return pc, target, ProbeMethodBoundSOCKS5, nil
}

func (t defaultRouteTransport) directControl(ctx context.Context) (func(string, string, syscall.RawConn) error, error) {
	if t.plane == nil {
		return nil, probeError{reason: ProbeReasonModelUnavailable}
	}

	model, err := t.plane.Model(ctx)
	if err != nil {
		return nil, probeError{reason: ProbeReasonModelUnavailable, err: err}
	}

	control, ok := egress.MarkControl(model.SelfMark)
	if !ok {
		return nil, probeError{reason: ProbeReasonUnsupported}
	}

	return control, nil
}

// loopbackHost normalizes a listen address before dialing locally.
func loopbackHost(listen string) string {
	switch listen {
	case "", "0.0.0.0", "127.0.0.1", "localhost":
		return "127.0.0.1"
	case "::", "::1":
		return "::1"
	default:
		return listen
	}
}

func isLoopbackListen(listen string) bool {
	if listen == "" || listen == "localhost" {
		return true
	}
	ip, err := netip.ParseAddr(listen)
	return err == nil && (ip.IsLoopback() || ip.IsUnspecified())
}

// findBoundProxyInbound picks a local unauthenticated socks/mixed/http inbound only when
// the route table deterministically binds it solely to targetOutbound without ambiguity.
func findBoundProxyInbound(cfg clashapi.ServiceRouteConfig, targetOutbound string) (clashapi.ServiceInbound, bool) {
	candidates := make(map[string]clashapi.ServiceInbound)
	for _, in := range cfg.Inbounds {
		if in.Tag == "" || in.ListenPort <= 0 || in.HasUsers || !isLoopbackListen(in.Listen) {
			continue
		}
		if in.Type != "socks" && in.Type != "mixed" && in.Type != "http" {
			continue
		}
		candidates[in.Tag] = in
	}
	if len(candidates) == 0 {
		return clashapi.ServiceInbound{}, false
	}

	for _, rule := range cfg.Rules {
		// Unconditional or multi-condition rules before a matching inbound rule make path binding unproven.
		if len(rule.Inbound) == 1 && len(rule.Services) == 0 && rule.Type == "" {
			if in, ok := candidates[rule.Inbound[0]]; ok {
				if rule.Action == "route" && rule.Outbound == targetOutbound {
					return in, true
				}
				return clashapi.ServiceInbound{}, false
			}
		}

		// Any rule without inbound conditions (catch-all or broad rule) ahead of a bound rule intercepts first.
		if len(rule.Inbound) == 0 && len(rule.Services) == 0 && rule.Type == "" && rule.Action == "route" {
			return clashapi.ServiceInbound{}, false
		}
	}

	return clashapi.ServiceInbound{}, false
}

func classifyDialError(err error, fallback ProbeReason) probeError {
	var pe probeError
	if errors.As(err, &pe) {
		return pe
	}
	if errors.Is(err, context.DeadlineExceeded) {
		return probeError{reason: ProbeReasonTimeout, err: err}
	}
	var netErr net.Error
	if errors.As(err, &netErr) && netErr.Timeout() {
		return probeError{reason: ProbeReasonTimeout, err: err}
	}
	return probeError{reason: fallback, err: err}
}

func dialHTTPConnect(ctx context.Context, proxyAddr, targetAddr string, timeout time.Duration) (net.Conn, error) {
	dialer := &net.Dialer{Timeout: timeout}
	conn, err := dialer.DialContext(ctx, "tcp", proxyAddr)
	if err != nil {
		return nil, err
	}

	if deadline, ok := ctx.Deadline(); ok {
		_ = conn.SetDeadline(deadline)
	}
	defer func() { _ = conn.SetDeadline(time.Time{}) }()

	reqText := fmt.Sprintf("CONNECT %s HTTP/1.1\r\nHost: %s\r\n\r\n", targetAddr, targetAddr)
	if _, err := io.WriteString(conn, reqText); err != nil {
		_ = conn.Close()
		return nil, err
	}

	br := bufio.NewReader(conn)
	resp, err := http.ReadResponse(br, &http.Request{Method: http.MethodConnect})
	if err != nil {
		_ = conn.Close()
		return nil, err
	}
	_ = resp.Body.Close()
	if resp.StatusCode != http.StatusOK {
		_ = conn.Close()
		return nil, fmt.Errorf("HTTP proxy status %d", resp.StatusCode)
	}

	return &bufferedConn{Conn: conn, reader: br}, nil
}

type bufferedConn struct {
	net.Conn
	reader *bufio.Reader
}

func (b *bufferedConn) Read(p []byte) (int, error) {
	return b.reader.Read(p)
}

func socks5Handshake(ctx context.Context, proxyAddr string, timeout time.Duration) (net.Conn, error) {
	dialer := &net.Dialer{Timeout: timeout}
	conn, err := dialer.DialContext(ctx, "tcp", proxyAddr)
	if err != nil {
		return nil, err
	}

	if deadline, ok := ctx.Deadline(); ok {
		_ = conn.SetDeadline(deadline)
	}

	if _, err := conn.Write([]byte{socksVersion5, 1, socksAuthNone}); err != nil {
		_ = conn.Close()
		return nil, err
	}

	var auth [2]byte
	if _, err := io.ReadFull(conn, auth[:]); err != nil {
		_ = conn.Close()
		return nil, err
	}
	if auth[0] != socksVersion5 || auth[1] != socksAuthNone {
		_ = conn.Close()
		return nil, errors.New("SOCKS5 auth method rejected")
	}

	return conn, nil
}

func appendSOCKSAddr(buf []byte, host string, port uint16) ([]byte, error) {
	if ip, err := netip.ParseAddr(host); err == nil {
		if ip.Is4() {
			buf = append(buf, socksAtypIPv4)
			b := ip.As4()
			buf = append(buf, b[:]...)
		} else {
			buf = append(buf, socksAtypIPv6)
			b := ip.As16()
			buf = append(buf, b[:]...)
		}
	} else {
		if len(host) == 0 || len(host) > 255 {
			return nil, errors.New("invalid SOCKS5 host length")
		}
		buf = append(buf, socksAtypHost, byte(len(host)&0xff))
		buf = append(buf, host...)
	}

	return binary.BigEndian.AppendUint16(buf, port), nil
}

func readSOCKSReply(r io.Reader) (string, error) {
	var head [4]byte
	if _, err := io.ReadFull(r, head[:]); err != nil {
		return "", err
	}
	if head[0] != socksVersion5 {
		return "", errors.New("unexpected SOCKS5 reply version")
	}

	var addrStr string
	switch head[3] {
	case socksAtypIPv4:
		var b [4]byte
		if _, err := io.ReadFull(r, b[:]); err != nil {
			return "", err
		}
		addrStr = net.IP(b[:]).String()
	case socksAtypIPv6:
		var b [16]byte
		if _, err := io.ReadFull(r, b[:]); err != nil {
			return "", err
		}
		addrStr = net.IP(b[:]).String()
	case socksAtypHost:
		var n [1]byte
		if _, err := io.ReadFull(r, n[:]); err != nil {
			return "", err
		}
		host := make([]byte, int(n[0]))
		if _, err := io.ReadFull(r, host); err != nil {
			return "", err
		}
		addrStr = string(host)
	default:
		return "", errors.New("unsupported SOCKS5 address type")
	}

	var portBytes [2]byte
	if _, err := io.ReadFull(r, portBytes[:]); err != nil {
		return "", err
	}
	port := binary.BigEndian.Uint16(portBytes[:])

	if head[1] != 0x00 {
		if head[1] == 0x07 {
			return "", probeError{reason: ProbeReasonMethodUnavailable, err: fmt.Errorf("SOCKS5 command unsupported (code %d)", head[1])}
		}
		return "", probeError{reason: ProbeReasonProxyUnavailable, err: fmt.Errorf("SOCKS5 failed (code %d)", head[1])}
	}

	return net.JoinHostPort(addrStr, strconv.Itoa(int(port))), nil
}

func dialSOCKS5TCP(ctx context.Context, proxyAddr, targetAddr string, timeout time.Duration) (net.Conn, error) {
	host, portStr, err := net.SplitHostPort(targetAddr)
	if err != nil {
		return nil, err
	}
	portNum, err := strconv.Atoi(portStr)
	if err != nil || portNum < 1 || portNum > 65535 {
		return nil, errors.New("invalid target port")
	}

	conn, err := socks5Handshake(ctx, proxyAddr, timeout)
	if err != nil {
		return nil, err
	}

	req := []byte{socksVersion5, socksCmdConn, 0x00}
	req, err = appendSOCKSAddr(req, host, uint16(portNum))
	if err != nil {
		_ = conn.Close()
		return nil, err
	}

	if _, err := conn.Write(req); err != nil {
		_ = conn.Close()
		return nil, err
	}
	if _, err := readSOCKSReply(conn); err != nil {
		_ = conn.Close()
		return nil, err
	}

	_ = conn.SetDeadline(time.Time{})
	return conn, nil
}

func dialSOCKS5UDP(ctx context.Context, proxyAddr, targetAddr string, timeout time.Duration) (net.PacketConn, net.Addr, error) {
	host, portStr, err := net.SplitHostPort(targetAddr)
	if err != nil {
		return nil, nil, err
	}
	portNum, err := strconv.Atoi(portStr)
	if err != nil || portNum < 1 || portNum > 65535 {
		return nil, nil, errors.New("invalid target port")
	}

	ctrl, err := socks5Handshake(ctx, proxyAddr, timeout)
	if err != nil {
		return nil, nil, err
	}

	req := []byte{socksVersion5, socksCmdUDP, 0x00, socksAtypIPv4, 0, 0, 0, 0, 0, 0}
	if _, err := ctrl.Write(req); err != nil {
		_ = ctrl.Close()
		return nil, nil, err
	}

	relayAddrStr, err := readSOCKSReply(ctrl)
	if err != nil {
		_ = ctrl.Close()
		return nil, nil, err
	}
	_ = ctrl.SetDeadline(time.Time{})

	relayHost, relayPort, err := net.SplitHostPort(relayAddrStr)
	if err != nil {
		_ = ctrl.Close()
		return nil, nil, err
	}
	if ip, parseErr := netip.ParseAddr(relayHost); parseErr == nil && ip.IsUnspecified() {
		proxyHost, _, _ := net.SplitHostPort(proxyAddr)
		relayAddrStr = net.JoinHostPort(proxyHost, relayPort)
	}

	relayUDP, err := net.ResolveUDPAddr("udp", relayAddrStr)
	if err != nil {
		_ = ctrl.Close()
		return nil, nil, err
	}

	udpConn, err := net.ListenPacket("udp", "")
	if err != nil {
		_ = ctrl.Close()
		return nil, nil, err
	}

	return &socks5UDPPacketConn{
		PacketConn: udpConn,
		ctrl:       ctrl,
		relay:      relayUDP,
	}, socks5UDPAddr{host: host, port: uint16(portNum)}, nil
}

type socks5UDPAddr struct {
	host string
	port uint16
}

func (a socks5UDPAddr) Network() string { return "udp" }
func (a socks5UDPAddr) String() string  { return net.JoinHostPort(a.host, strconv.Itoa(int(a.port))) }

type socks5UDPPacketConn struct {
	net.PacketConn
	ctrl  net.Conn
	relay *net.UDPAddr
}

func (c *socks5UDPPacketConn) WriteTo(p []byte, addr net.Addr) (int, error) {
	host, portStr, err := net.SplitHostPort(addr.String())
	if err != nil {
		return 0, err
	}
	portNum, err := strconv.Atoi(portStr)
	if err != nil || portNum < 0 || portNum > 65535 {
		return 0, errors.New("invalid SOCKS5 UDP port")
	}

	pkt := []byte{0x00, 0x00, 0x00}
	pkt, err = appendSOCKSAddr(pkt, host, uint16(portNum))
	if err != nil {
		return 0, err
	}
	pkt = append(pkt, p...)

	if _, err := c.PacketConn.WriteTo(pkt, c.relay); err != nil {
		return 0, err
	}
	return len(p), nil
}

func (c *socks5UDPPacketConn) ReadFrom(p []byte) (int, net.Addr, error) {
	buf := make([]byte, len(p)+300)
	n, _, err := c.PacketConn.ReadFrom(buf)
	if err != nil {
		return 0, nil, err
	}
	if n < 10 || buf[2] != 0x00 {
		return 0, nil, errors.New("invalid SOCKS5 UDP datagram")
	}

	offset := 4
	var host string
	switch buf[3] {
	case socksAtypIPv4:
		if n < offset+4+2 {
			return 0, nil, errors.New("short SOCKS5 IPv4 UDP datagram")
		}
		host = net.IP(buf[offset : offset+4]).String()
		offset += 4
	case socksAtypIPv6:
		if n < offset+16+2 {
			return 0, nil, errors.New("short SOCKS5 IPv6 UDP datagram")
		}
		host = net.IP(buf[offset : offset+16]).String()
		offset += 16
	case socksAtypHost:
		if n <= offset {
			return 0, nil, errors.New("short SOCKS5 host UDP datagram")
		}
		l := int(buf[offset])
		offset++
		if n < offset+l+2 {
			return 0, nil, errors.New("truncated SOCKS5 host UDP datagram")
		}
		host = string(buf[offset : offset+l])
		offset += l
	default:
		return 0, nil, errors.New("unsupported SOCKS5 UDP address type")
	}

	port := binary.BigEndian.Uint16(buf[offset : offset+2])
	offset += 2

	copied := copy(p, buf[offset:n])
	return copied, socks5UDPAddr{host: host, port: port}, nil
}

func (c *socks5UDPPacketConn) Close() error {
	err1 := c.PacketConn.Close()
	err2 := c.ctrl.Close()
	if err1 != nil {
		return err1
	}
	return err2
}

// buildSTUNBindingRequest constructs an RFC 5389 Binding Request and returns the 12-byte transaction ID.
func buildSTUNBindingRequest() ([]byte, [12]byte, error) {
	var tx [12]byte
	if _, err := rand.Read(tx[:]); err != nil {
		return nil, tx, err
	}

	pkt := make([]byte, stunHeaderLen)
	binary.BigEndian.PutUint16(pkt[0:2], stunTypeReq)
	binary.BigEndian.PutUint16(pkt[2:4], 0)
	binary.BigEndian.PutUint32(pkt[4:8], stunMagicCookie)
	copy(pkt[8:20], tx[:])

	return pkt, tx, nil
}

// parseSTUNBindingResponse validates an RFC 5389 Binding Success Response and extracts the reflected IP:port.
func parseSTUNBindingResponse(pkt []byte, tx [12]byte) (string, error) {
	if len(pkt) < stunHeaderLen {
		return "", errors.New("short STUN response")
	}
	if binary.BigEndian.Uint16(pkt[0:2]) != stunTypeResp {
		return "", fmt.Errorf("unexpected STUN message type 0x%04x", binary.BigEndian.Uint16(pkt[0:2]))
	}
	if binary.BigEndian.Uint32(pkt[4:8]) != stunMagicCookie {
		return "", errors.New("invalid STUN magic cookie")
	}
	if string(pkt[8:20]) != string(tx[:]) {
		return "", errors.New("mismatched STUN transaction ID")
	}

	msgLen := int(binary.BigEndian.Uint16(pkt[2:4]))
	if stunHeaderLen+msgLen > len(pkt) {
		return "", errors.New("truncated STUN body")
	}

	var fallback string
	attrs := pkt[stunHeaderLen : stunHeaderLen+msgLen]
	for len(attrs) >= 4 {
		attrType := binary.BigEndian.Uint16(attrs[0:2])
		attrLen := int(binary.BigEndian.Uint16(attrs[2:4]))
		if 4+attrLen > len(attrs) {
			break
		}
		val := attrs[4 : 4+attrLen]
		switch attrType {
		case stunAttrXORMapped:
			if addr, ok := decodeSTUNAddr(val, tx, true); ok {
				return addr, nil
			}
		case stunAttrMapped:
			if fallback == "" {
				if addr, ok := decodeSTUNAddr(val, tx, false); ok {
					fallback = addr
				}
			}
		}

		padded := (attrLen + 3) &^ 3
		if 4+padded > len(attrs) {
			break
		}
		attrs = attrs[4+padded:]
	}

	if fallback != "" {
		return fallback, nil
	}

	return "", errors.New("STUN response contained no mapped address")
}

func decodeSTUNAddr(val []byte, tx [12]byte, xor bool) (string, bool) {
	if len(val) < 4 {
		return "", false
	}
	family := val[1]
	port := binary.BigEndian.Uint16(val[2:4])
	if xor {
		port ^= uint16(stunMagicCookie >> 16)
	}

	switch family {
	case 0x01:
		if len(val) < 8 {
			return "", false
		}
		var ip [4]byte
		copy(ip[:], val[4:8])
		if xor {
			var cookie [4]byte
			binary.BigEndian.PutUint32(cookie[:], stunMagicCookie)
			for i := range ip {
				ip[i] ^= cookie[i]
			}
		}
		return net.JoinHostPort(net.IP(ip[:]).String(), strconv.Itoa(int(port))), true
	case 0x02:
		if len(val) < 20 {
			return "", false
		}
		var ip [16]byte
		copy(ip[:], val[4:20])
		if xor {
			var mask [16]byte
			binary.BigEndian.PutUint32(mask[0:4], stunMagicCookie)
			copy(mask[4:16], tx[:])
			for i := range ip {
				ip[i] ^= mask[i]
			}
		}
		return net.JoinHostPort(net.IP(ip[:]).String(), strconv.Itoa(int(port))), true
	default:
		return "", false
	}
}

// buildDNSQuery encodes an RFC 1035 standard A query for domain.
func buildDNSQuery(domain string) ([]byte, uint16, error) {
	clean := strings.TrimSuffix(strings.TrimSpace(domain), ".")
	if clean == "" {
		return nil, 0, errors.New("empty DNS query name")
	}

	var idBytes [2]byte
	if _, err := rand.Read(idBytes[:]); err != nil {
		return nil, 0, err
	}
	id := binary.BigEndian.Uint16(idBytes[:])

	buf := make([]byte, dnsHeaderLen)
	binary.BigEndian.PutUint16(buf[0:2], id)
	binary.BigEndian.PutUint16(buf[2:4], 0x0100) // Standard query, recursion desired.
	binary.BigEndian.PutUint16(buf[4:6], 1)      // QDCOUNT = 1

	for label := range strings.SplitSeq(clean, ".") {
		if len(label) == 0 || len(label) > 63 {
			return nil, 0, errors.New("invalid DNS label")
		}
		buf = append(buf, byte(len(label)&0xff))
		buf = append(buf, label...)
	}
	buf = append(buf, 0) // Root label.
	buf = binary.BigEndian.AppendUint16(buf, dnsTypeA)
	buf = binary.BigEndian.AppendUint16(buf, dnsClassIN)

	return buf, id, nil
}

// parseDNSResponse validates an RFC 1035 DNS response and returns resolved IP strings.
func parseDNSResponse(pkt []byte, queryID uint16) ([]string, error) {
	if len(pkt) < dnsHeaderLen {
		return nil, errors.New("short DNS response")
	}
	if binary.BigEndian.Uint16(pkt[0:2]) != queryID {
		return nil, errors.New("mismatched DNS transaction ID")
	}
	flags := binary.BigEndian.Uint16(pkt[2:4])
	if flags&0x8000 == 0 {
		return nil, errors.New("DNS packet is not a response")
	}
	if rcode := flags & 0x000F; rcode != 0 {
		return nil, fmt.Errorf("DNS response code %d", rcode)
	}

	qdCount := int(binary.BigEndian.Uint16(pkt[4:6]))
	anCount := int(binary.BigEndian.Uint16(pkt[6:8]))
	off := dnsHeaderLen

	for range qdCount {
		next, err := skipDNSName(pkt, off)
		if err != nil || next+4 > len(pkt) {
			return nil, errors.New("invalid DNS question section")
		}
		off = next + 4
	}

	var ips []string
	for range anCount {
		next, err := skipDNSName(pkt, off)
		if err != nil || next+10 > len(pkt) {
			break
		}
		rrType := binary.BigEndian.Uint16(pkt[next : next+2])
		rdLen := int(binary.BigEndian.Uint16(pkt[next+8 : next+10]))
		rdataStart := next + 10
		if rdataStart+rdLen > len(pkt) {
			break
		}
		rdata := pkt[rdataStart : rdataStart+rdLen]
		switch {
		case rrType == dnsTypeA && rdLen == 4:
			ip := net.IP(rdata).String()
			if !slices.Contains(ips, ip) {
				ips = append(ips, ip)
			}
		case rrType == dnsTypeAAAA && rdLen == 16:
			ip := net.IP(rdata).String()
			if !slices.Contains(ips, ip) {
				ips = append(ips, ip)
			}
		}
		off = rdataStart + rdLen
	}

	if len(ips) == 0 {
		return nil, errors.New("DNS response had no address records")
	}

	return ips, nil
}

func skipDNSName(pkt []byte, off int) (int, error) {
	for steps := 0; off < len(pkt) && steps < 128; steps++ {
		b := pkt[off]
		if b == 0 {
			return off + 1, nil
		}
		if b&0xC0 == 0xC0 {
			if off+2 > len(pkt) {
				return 0, errors.New("truncated DNS name pointer")
			}
			return off + 2, nil
		}
		if b > 63 {
			return 0, errors.New("invalid DNS label length")
		}
		off += 1 + int(b)
	}
	return 0, errors.New("unterminated DNS name")
}
