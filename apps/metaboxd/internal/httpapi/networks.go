package httpapi

import (
	"context"
	"net/http"

	"metabox/internal/contract"
	"metabox/internal/dataplane"
)

// NetworkReader does not read or change the saved interception model.
type NetworkReader interface {
	Networks(ctx context.Context) ([]dataplane.Network, error)
}

func (s *Server) handleDataplaneNetworks(w http.ResponseWriter, r *http.Request) {
	networks, err := s.networks.Networks(r.Context())
	if err != nil {
		fail(s.log, w, r, err)

		return
	}

	out := make([]contract.Network, 0, len(networks))
	for _, network := range networks {
		aliases := append([]string{}, network.Aliases...)
		out = append(out, contract.Network{
			Name:       network.Name,
			Device:     network.Device,
			BaseDevice: network.BaseDevice,
			Aliases:    aliases,
			Active:     network.Active,
			Role:       contract.NetworkRole(network.Role),
		})
	}

	writeJSON(s.log, w, http.StatusOK, contract.DataplaneNetworks{Networks: out})
}
