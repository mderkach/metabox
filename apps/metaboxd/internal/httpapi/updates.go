package httpapi

import (
	"bytes"
	"context"
	"encoding/json"
	"errors"
	"io"
	"maps"
	"mime"
	"net/http"
	"strconv"
	"strings"
	"unicode/utf8"

	"metabox/internal/apply"
	"metabox/internal/contract"
	"metabox/internal/egress"
	"metabox/internal/update"
)

const (
	maxUpdatesSettingsBytes = 4 << 10
	maxMultipartUploadBytes = 2*update.MaxPanelAPKBytes + (1 << 20)
)

// UpdatesManager reads and updates release check settings, runs release checks, and
// stages core and panel package installations.
type UpdatesManager interface {
	Status() update.Snapshot
	UpdateSettings(ctx context.Context, next update.Settings) (update.Snapshot, error)
	Check(ctx context.Context) (update.Snapshot, error)
	StageCoreCandidate(ctx context.Context) (update.StagedCore, error)
	BeginPanelUpload(totalBytes int64) (*update.PanelUpload, error)
	InstallPanel(ctx context.Context, req update.PanelInstallRequest) (update.PanelUpdate, error)
	DismissSelfUpdate(ctx context.Context) error
}

// CoreApplier runs core package upgrades under the shared Apply lock and confirmation window.
type CoreApplier interface {
	Start(ctx context.Context, stage func(context.Context) (apply.CoreCandidate, error)) (apply.Transaction, error)
	Confirm(ctx context.Context, id string) (apply.Transaction, error)
	Current() apply.Transaction
}

type busyChecker interface {
	Busy() bool
}

func (s *Server) applyBusy() bool {
	if checker, ok := s.applier.(busyChecker); ok && checker.Busy() {
		return true
	}
	if s.applier != nil && s.applier.Current().Active() {
		return true
	}
	if s.plane != nil && s.plane.Current().Active() {
		return true
	}
	if s.coreUpdates != nil && s.coreUpdates.Current().Active() {
		return true
	}

	return false
}

func (s *Server) handleUpdates(w http.ResponseWriter, _ *http.Request) {
	writeJSON(s.log, w, http.StatusOK, s.updatesSnapshotOut(s.updates.Status()))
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

	writeJSON(s.log, w, http.StatusOK, s.updatesSnapshotOut(snap))
}

func (s *Server) handleUpdatesCheck(w http.ResponseWriter, r *http.Request) {
	snap, err := s.updates.Check(r.Context())
	if err != nil {
		fail(s.log, w, r, err)

		return
	}

	writeJSON(s.log, w, http.StatusOK, s.updatesSnapshotOut(snap))
}

func (s *Server) handleUpdatesCoreStart(w http.ResponseWriter, r *http.Request) {
	if _, err := io.ReadAll(http.MaxBytesReader(w, r.Body, maxUpdatesSettingsBytes)); err != nil {
		fail(s.log, w, r, err)

		return
	}

	tx, err := s.coreUpdates.Start(r.Context(), func(ctx context.Context) (apply.CoreCandidate, error) {
		staged, stageErr := s.updates.StageCoreCandidate(ctx)
		if stageErr != nil {
			return apply.CoreCandidate{}, stageErr
		}

		return apply.CoreCandidate{
			Version:       staged.Version,
			SHA256:        staged.SHA256,
			StageDir:      staged.StageDir,
			CandidatePath: staged.CandidatePath,
			BackupAPKPath: staged.BackupAPKPath,
		}, nil
	})
	if err != nil {
		fail(s.log, w, r, err)

		return
	}

	writeJSON(s.log, w, http.StatusAccepted, transactionOut(tx))
}

func (s *Server) handleUpdatesCoreState(w http.ResponseWriter, r *http.Request) {
	tx := s.coreUpdates.Current()
	if tx.ID != r.PathValue("id") {
		fail(s.log, w, r, apply.ErrUnknownTransaction)

		return
	}

	writeJSON(s.log, w, http.StatusOK, transactionOut(tx))
}

func (s *Server) handleUpdatesCoreConfirm(w http.ResponseWriter, r *http.Request) {
	tx, err := s.coreUpdates.Confirm(r.Context(), r.PathValue("id"))
	if err != nil {
		fail(s.log, w, r, err)

		return
	}

	writeJSON(s.log, w, http.StatusOK, transactionOut(tx))
}

func (s *Server) handleDismissPanelUpdate(w http.ResponseWriter, r *http.Request) {
	if err := s.updates.DismissSelfUpdate(r.Context()); err != nil {
		fail(s.log, w, r, err)

		return
	}

	w.WriteHeader(http.StatusNoContent)
}

func (s *Server) handleUpdatesPanel(w http.ResponseWriter, r *http.Request) {
	if s.applyBusy() {
		fail(s.log, w, r, apply.ErrBusy)

		return
	}

	allowWithoutRollback := false
	if rawAllow := strings.TrimSpace(r.URL.Query().Get("allow_without_rollback")); rawAllow != "" {
		parsed, err := strconv.ParseBool(rawAllow)
		if err != nil {
			fail(s.log, w, r, errBadPanelUpdateBody)

			return
		}
		allowWithoutRollback = parsed
	}
	targetVersion := strings.TrimSpace(r.URL.Query().Get("target_version"))

	rawCT := strings.TrimSpace(r.Header.Get("Content-Type"))
	mediaType := ""
	if rawCT != "" {
		parsedMT, _, err := mime.ParseMediaType(rawCT)
		if err != nil {
			fail(s.log, w, r, errBadPanelUpdateBody)

			return
		}
		mediaType = parsedMT
	}

	var installReq update.PanelInstallRequest
	var cleanup func()
	defer func() {
		if cleanup != nil {
			cleanup()
		}
	}()

	switch mediaType {
	case "", "application/json":
		body, err := io.ReadAll(http.MaxBytesReader(w, r.Body, maxUpdatesSettingsBytes))
		if err != nil {
			fail(s.log, w, r, err)

			return
		}
		if len(bytes.TrimSpace(body)) > 0 {
			if !utf8.Valid(body) || !json.Valid(body) {
				fail(s.log, w, r, errBadPanelUpdateBody)

				return
			}
			var req contract.PanelUpdateRequest
			decoder := json.NewDecoder(bytes.NewReader(body))
			decoder.DisallowUnknownFields()
			if err := decoder.Decode(&req); err != nil {
				fail(s.log, w, r, errors.Join(errBadPanelUpdateBody, err))

				return
			}
			if err := decoder.Decode(&struct{}{}); !errors.Is(err, io.EOF) {
				fail(s.log, w, r, errBadPanelUpdateBody)

				return
			}
			allowWithoutRollback = allowWithoutRollback || req.AllowWithoutRollback
			if trimmedTarget := strings.TrimSpace(req.TargetVersion); trimmedTarget != "" {
				if targetVersion != "" && targetVersion != trimmedTarget {
					fail(s.log, w, r, errBadPanelUpdateBody)

					return
				}
				targetVersion = trimmedTarget
			}
		}
		installReq = update.PanelInstallRequest{
			TargetVersion:        targetVersion,
			AllowWithoutRollback: allowWithoutRollback,
		}

	case "application/octet-stream":
		if r.ContentLength > update.MaxPanelAPKBytes {
			fail(s.log, w, r, &http.MaxBytesError{Limit: update.MaxPanelAPKBytes})

			return
		}
		installReq = update.PanelInstallRequest{
			TargetVersion:        targetVersion,
			Upload:               http.MaxBytesReader(w, r.Body, update.MaxPanelAPKBytes),
			UploadSize:           r.ContentLength,
			AllowWithoutRollback: allowWithoutRollback,
		}

	case "multipart/form-data":
		if r.ContentLength > maxMultipartUploadBytes {
			fail(s.log, w, r, &http.MaxBytesError{Limit: maxMultipartUploadBytes})

			return
		}
		uploadSession, preErr := s.updates.BeginPanelUpload(r.ContentLength)
		if preErr != nil {
			fail(s.log, w, r, preErr)

			return
		}
		cleanup = uploadSession.Cleanup
		parsedReq, err := parseMultipartPanelUpload(w, r, uploadSession, targetVersion, allowWithoutRollback)
		if err != nil {
			fail(s.log, w, r, err)

			return
		}
		installReq = parsedReq

	default:
		fail(s.log, w, r, errBadPanelUpdateBody)

		return
	}

	outcome, err := s.updates.InstallPanel(r.Context(), installReq)
	if err != nil {
		fail(s.log, w, r, err)

		return
	}

	writeJSON(s.log, w, http.StatusAccepted, panelUpdateOut(outcome))
}

func parseMultipartPanelUpload(
	w http.ResponseWriter,
	r *http.Request,
	upload *update.PanelUpload,
	targetVersion string,
	allowWithoutRollback bool,
) (update.PanelInstallRequest, error) {
	r.Body = http.MaxBytesReader(w, r.Body, maxMultipartUploadBytes)
	mr, err := r.MultipartReader()
	if err != nil {
		return update.PanelInstallRequest{}, errors.Join(errBadPanelUpdateBody, err)
	}

	req := update.PanelInstallRequest{
		TargetVersion:        targetVersion,
		AllowWithoutRollback: allowWithoutRollback,
	}

	for {
		part, nextErr := mr.NextPart()
		if errors.Is(nextErr, io.EOF) {
			break
		}
		if nextErr != nil {
			return update.PanelInstallRequest{}, nextErr
		}

		switch part.FormName() {
		case "package", "candidate":
			if req.StagedUploadPath != "" {
				_ = part.Close()

				return update.PanelInstallRequest{}, errBadPanelUpdateBody
			}
			stagedPath, size, stageErr := upload.StagePart(part, ".upload-candidate")
			_ = part.Close()
			if stageErr != nil {
				return update.PanelInstallRequest{}, stageErr
			}
			req.StagedUploadPath = stagedPath
			req.UploadSize = size

		case "previous":
			if req.StagedPreviousPath != "" {
				_ = part.Close()

				return update.PanelInstallRequest{}, errBadPanelUpdateBody
			}
			stagedPath, size, stageErr := upload.StagePart(part, ".upload-previous")
			_ = part.Close()
			if stageErr != nil {
				return update.PanelInstallRequest{}, stageErr
			}
			req.StagedPreviousPath = stagedPath
			req.PreviousUploadSize = size

		case "allow_without_rollback":
			raw, readErr := io.ReadAll(io.LimitReader(part, 32))
			_ = part.Close()
			if readErr != nil {
				return update.PanelInstallRequest{}, readErr
			}
			val, parseErr := strconv.ParseBool(strings.TrimSpace(string(raw)))
			if parseErr != nil {
				return update.PanelInstallRequest{}, errBadPanelUpdateBody
			}
			req.AllowWithoutRollback = req.AllowWithoutRollback || val

		case "target_version":
			raw, readErr := io.ReadAll(io.LimitReader(part, 129))
			_ = part.Close()
			if readErr != nil {
				return update.PanelInstallRequest{}, readErr
			}
			if len(raw) > 128 || !utf8.Valid(raw) {
				return update.PanelInstallRequest{}, errBadPanelUpdateBody
			}
			trimmed := strings.TrimSpace(string(raw))
			if trimmed != "" {
				if req.TargetVersion != "" && req.TargetVersion != trimmed {
					return update.PanelInstallRequest{}, errBadPanelUpdateBody
				}
				req.TargetVersion = trimmed
			}

		default:
			_ = part.Close()

			return update.PanelInstallRequest{}, errBadPanelUpdateBody
		}
	}

	if req.StagedUploadPath == "" {
		return update.PanelInstallRequest{}, errBadPanelUpdateBody
	}

	return req, nil
}

func panelUpdateOut(in update.PanelUpdate) contract.PanelUpdate {
	return contract.PanelUpdate{
		Phase:           contract.PanelUpdatePhase(in.Phase),
		TargetVersion:   in.TargetVersion,
		PreviousVersion: in.PreviousVersion,
		StartedAt:       in.StartedAt,
		FinishedAt:      in.FinishedAt,
		Reason:          in.Reason,
	}
}

func (s *Server) updatesSnapshotOut(in update.Snapshot) contract.Updates {
	out := updatesOut(in)
	if s.coreUpdates != nil {
		if tx := s.coreUpdates.Current(); tx.ID != "" {
			out.CoreTransaction = transactionOut(tx)
			out.CoreTransactionHref = "/api/updates/core/" + tx.ID
		}
	}

	return out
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
	if in.SelfUpdate != nil {
		self := panelUpdateOut(*in.SelfUpdate)
		out.SelfUpdate = &self
	}

	return out
}
