package httpapi

import (
	"context"
	"encoding/json"
	"errors"
	"io"
	"net"
	"net/http"
	"net/netip"
	"strings"

	"metabox/internal/apply"
	"metabox/internal/contract"
	"metabox/internal/dataplane"
)

// maxDataplaneBytes is the ceiling of the model change body: it holds address and MAC lists.
const maxDataplaneBytes = 256 << 10

// PlaneApplier is a dataplane model change by the apply protocol. The interface
// is declared here, at the consumer.
type PlaneApplier interface {
	Preview(ctx context.Context, model dataplane.Model, base string, client apply.PlaneClient) (apply.InterceptionImpact, error)
	Start(ctx context.Context, model dataplane.Model, base string, client apply.PlaneClient) (apply.PlaneStart, error)
	Confirm(ctx context.Context, id string) (apply.Transaction, error)
	Current() apply.Transaction
}

func (s *Server) handleDataplanePreview(w http.ResponseWriter, r *http.Request) {
	model, base, err := readDataplaneChange(w, r)
	if err != nil {
		fail(s.log, w, r, err)

		return
	}

	if base == "" {
		fail(s.log, w, r, errDataplaneBaseMissing)

		return
	}

	impact, err := s.plane.Preview(r.Context(), model, base, dataplaneClient(r))
	if err != nil {
		fail(s.log, w, r, err)

		return
	}

	writeJSON(s.log, w, http.StatusOK, contract.DataplanePreview{Impact: impactOut(impact)})
}

func (s *Server) handleDataplaneChange(w http.ResponseWriter, r *http.Request) {
	model, base, err := readDataplaneChange(w, r)
	if err != nil {
		fail(s.log, w, r, err)

		return
	}

	result, err := s.plane.Start(r.Context(), model, base, dataplaneClient(r))
	if err != nil {
		fail(s.log, w, r, err)

		return
	}

	writeJSON(s.log, w, http.StatusAccepted, contract.DataplaneApply{
		Transaction: *transactionOut(result.Transaction),
		Impact:      impactOut(result.Impact),
	})
}

func readDataplaneChange(w http.ResponseWriter, r *http.Request) (dataplane.Model, string, error) {
	match := r.Header.Get("If-Match")
	if match == "" {
		return dataplane.Model{}, "", errDataplaneBaseMissing
	}

	body, err := io.ReadAll(http.MaxBytesReader(w, r.Body, maxDataplaneBytes))
	if err != nil {
		return dataplane.Model{}, "", err
	}

	var req contract.DataplaneChange
	if err := json.Unmarshal(body, &req); err != nil {
		return dataplane.Model{}, "", errors.Join(errBadDataplaneBody, err)
	}

	return modelIn(req.Model), baseSum(match), nil
}

// Forwarding headers may show that the peer is an intermediary. Their values
// never supply a device address, even if they name a local IP.
func dataplaneClient(r *http.Request) apply.PlaneClient {
	peer, err := netip.ParseAddrPort(r.RemoteAddr)
	if err != nil {
		return apply.PlaneClient{}
	}

	addr := peer.Addr().Unmap()
	for name := range r.Header {
		name = strings.ToLower(name)
		if name == "forwarded" || name == "x-real-ip" || name == "via" || strings.HasPrefix(name, "x-forwarded-") {
			return apply.PlaneClient{Peer: peer.Addr(), Indirect: true}
		}
	}

	return apply.PlaneClient{Peer: peer.Addr(), Indirect: addr.Is4() && addr.IsGlobalUnicast() && routerAddress(r, addr)}
}

func routerAddress(r *http.Request, peer netip.Addr) bool {
	if local, ok := r.Context().Value(http.LocalAddrContextKey).(*net.TCPAddr); ok && local.AddrPort().Addr().Unmap() == peer {
		return true
	}

	addresses, err := net.InterfaceAddrs()
	if err != nil {
		return true
	}

	for _, local := range addresses {
		if ip, ok := local.(*net.IPNet); ok {
			if addr, ok := netip.AddrFromSlice(ip.IP); ok && addr.Unmap() == peer {
				return true
			}
		}
	}

	return false
}

func impactOut(impact apply.InterceptionImpact) contract.InterceptionImpact {
	return contract.InterceptionImpact{
		Status:  contract.InterceptionImpactStatus(impact.Status),
		Reason:  contract.InterceptionImpactReason(impact.Reason),
		Address: impact.Address,
		Subnet:  impact.Subnet,
	}
}

func (s *Server) handleDataplaneState(w http.ResponseWriter, r *http.Request) {
	tx := s.plane.Current()
	if tx.ID != r.PathValue("id") {
		fail(s.log, w, r, apply.ErrUnknownTransaction)

		return
	}

	writeJSON(s.log, w, http.StatusOK, transactionOut(tx))
}

func (s *Server) handleDataplaneConfirm(w http.ResponseWriter, r *http.Request) {
	tx, err := s.plane.Confirm(r.Context(), r.PathValue("id"))
	if err != nil {
		fail(s.log, w, r, err)

		return
	}

	writeJSON(s.log, w, http.StatusOK, transactionOut(tx))
}
