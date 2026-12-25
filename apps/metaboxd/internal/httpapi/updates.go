package httpapi

import (
	"bytes"
	"context"
	"encoding/json"
	"errors"
	"io"
	"maps"
	"net/http"
	"unicode/utf8"

	"metabox/internal/contract"
	"metabox/internal/egress"
	"metabox/internal/update"
)

const maxUpdatesSettingsBytes = 4 << 10

// UpdatesManager reads and updates release check settings and runs manual release checks.
type UpdatesManager interface {
	Status() update.Snapshot
	UpdateSettings(ctx context.Context, next update.Settings) (update.Snapshot, error)
	Check(ctx context.Context) (update.Snapshot, error)
}

func (s *Server) handleUpdates(w http.ResponseWriter, _ *http.Request) {
	writeJSON(s.log, w, http.StatusOK, updatesOut(s.updates.Status()))
}

func (s *Server) handleUpdatesSettings(w http.ResponseWriter, r *http.Request) {
	body, err := io.ReadAll(http.MaxBytesReader(w, r.Body, maxUpdatesSettingsBytes))
	if err != nil {
		fail(s.log, w, r, err)

		return
	}

	if !utf8.Valid(body) || !json.Valid(body) {
		fail(s.log, w, r, errBadUpdateSettingsBody)

		return
	}

	var req *contract.UpdatesSettings
	decoder := json.NewDecoder(bytes.NewReader(body))
	decoder.DisallowUnknownFields()
	if err := decoder.Decode(&req); err != nil || req == nil {
		fail(s.log, w, r, errors.Join(errBadUpdateSettingsBody, err))

		return
	}
	if err := decoder.Decode(&struct{}{}); !errors.Is(err, io.EOF) {
		fail(s.log, w, r, errBadUpdateSettingsBody)

		return
	}

	snap, err := s.updates.UpdateSettings(r.Context(), update.Settings{
		Enabled: req.Enabled,
		Route: egress.Route{
			Mode:     egress.Mode(req.Route.Mode),
			Outbound: req.Route.Outbound,
		},
	})
	if err != nil {
		fail(s.log, w, r, err)

		return
	}

	writeJSON(s.log, w, http.StatusOK, updatesOut(snap))
}

func (s *Server) handleUpdatesCheck(w http.ResponseWriter, r *http.Request) {
	snap, err := s.updates.Check(r.Context())
	if err != nil {
		fail(s.log, w, r, err)

		return
	}

	writeJSON(s.log, w, http.StatusOK, updatesOut(snap))
}

func updatesOut(in update.Snapshot) contract.Updates {
	out := contract.Updates{
		Enabled: in.Enabled,
		Route: contract.UpdateRoute{
			Mode:     contract.UpdateRouteMode(in.Route.Mode),
			Outbound: in.Route.Outbound,
		},
		Channel:                 contract.UpdateChannel(in.Channel),
		FeedConfigured:          in.FeedConfigured,
		PackageManagerAvailable: in.PackageManagerAvailable,
		InstalledMetabox:        in.InstalledMetabox,
		InstalledCore:           in.InstalledCore,
		PinnedCore:              in.PinnedCore,
		CheckedAt:               in.CheckedAt,
		LastErrorAt:             in.LastErrorAt,
		LastErrorCode:           contract.UpdateErrorCode(in.LastErrorCode),
		LastError:               in.LastError,
	}

	if in.Metabox != nil {
		out.Metabox = &contract.MetaboxRelease{
			Latest: in.Metabox.Latest,
			Source: contract.UpdateSource(in.Metabox.Source),
			Notes:  in.Metabox.Notes,
		}
	}
	if in.Core != nil {
		out.Core = &contract.CoreRelease{
			Latest: in.Core.Latest,
			SHA256: maps.Clone(in.Core.SHA256),
		}
	}

	return out
}
