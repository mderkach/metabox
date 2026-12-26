package httpapi

import (
	"bytes"
	"context"
	"crypto/rand"
	"encoding/json"
	"errors"
	"io"
	"maps"
	"mime"
	"net/http"
	"os"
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
	PreflightPanelUpload(totalBytes int64) (string, error)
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
		}
		installReq = update.PanelInstallRequest{
			AllowWithoutRollback: allowWithoutRollback,
		}

	case "application/octet-stream":
		if r.ContentLength > update.MaxPanelAPKBytes {
			fail(s.log, w, r, &http.MaxBytesError{Limit: update.MaxPanelAPKBytes})

			return
		}
		installReq = update.PanelInstallRequest{
			Upload:               http.MaxBytesReader(w, r.Body, update.MaxPanelAPKBytes),
			UploadSize:           r.ContentLength,
			AllowWithoutRollback: allowWithoutRollback,
		}

	case "multipart/form-data":
		if r.ContentLength > maxMultipartUploadBytes {
			fail(s.log, w, r, &http.MaxBytesError{Limit: maxMultipartUploadBytes})

			return
		}
		spoolDir, preErr := s.updates.PreflightPanelUpload(r.ContentLength)
		if preErr != nil {
			fail(s.log, w, r, preErr)

			return
		}
		parsedReq, cleanFn, err := parseMultipartPanelUpload(w, r, spoolDir, allowWithoutRollback)
		cleanup = cleanFn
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

type spooledPart struct {
	file *os.File
	name string
}

func parseMultipartPanelUpload(w http.ResponseWriter, r *http.Request, spoolDir string, allowWithoutRollback bool) (update.PanelInstallRequest, func(), error) {
	r.Body = http.MaxBytesReader(w, r.Body, maxMultipartUploadBytes)
	mr, err := r.MultipartReader()
	if err != nil {
		return update.PanelInstallRequest{}, nil, errors.Join(errBadPanelUpdateBody, err)
	}

	root, err := os.OpenRoot(spoolDir)
	if err != nil {
		return update.PanelInstallRequest{}, nil, err
	}

	var spooled []spooledPart
	clean := func() {
		for _, p := range spooled {
			_ = p.file.Close()
			_ = root.Remove(p.name)
		}
		_ = root.Close()
	}

	var req update.PanelInstallRequest
	req.AllowWithoutRollback = allowWithoutRollback

	for {
		part, nextErr := mr.NextPart()
		if errors.Is(nextErr, io.EOF) {
			break
		}
		if nextErr != nil {
			return update.PanelInstallRequest{}, clean, nextErr
		}

		switch part.FormName() {
		case "package", "candidate":
			if req.Upload != nil {
				_ = part.Close()

				return update.PanelInstallRequest{}, clean, errBadPanelUpdateBody
			}
			tmp, size, stageErr := spoolMultipartFile(root, part, update.MaxPanelAPKBytes)
			_ = part.Close()
			if stageErr != nil {
				return update.PanelInstallRequest{}, clean, stageErr
			}
			spooled = append(spooled, tmp)
			req.Upload = tmp.file
			req.UploadSize = size

		case "previous":
			if req.PreviousUpload != nil {
				_ = part.Close()

				return update.PanelInstallRequest{}, clean, errBadPanelUpdateBody
			}
			tmp, size, stageErr := spoolMultipartFile(root, part, update.MaxPanelAPKBytes)
			_ = part.Close()
			if stageErr != nil {
				return update.PanelInstallRequest{}, clean, stageErr
			}
			spooled = append(spooled, tmp)
			req.PreviousUpload = tmp.file
			req.PreviousUploadSize = size

		case "allow_without_rollback":
			raw, readErr := io.ReadAll(io.LimitReader(part, 32))
			_ = part.Close()
			if readErr != nil {
				return update.PanelInstallRequest{}, clean, readErr
			}
			val, parseErr := strconv.ParseBool(strings.TrimSpace(string(raw)))
			if parseErr != nil {
				return update.PanelInstallRequest{}, clean, errBadPanelUpdateBody
			}
			req.AllowWithoutRollback = req.AllowWithoutRollback || val

		default:
			_ = part.Close()

			return update.PanelInstallRequest{}, clean, errBadPanelUpdateBody
		}
	}

	if req.Upload == nil {
		return update.PanelInstallRequest{}, clean, errBadPanelUpdateBody
	}

	return req, clean, nil
}

func spoolMultipartFile(root *os.Root, r io.Reader, maxBytes int64) (spooledPart, int64, error) {
	name := ".metabox-upload-" + rand.Text()
	tmp, err := root.OpenFile(name, os.O_CREATE|os.O_EXCL|os.O_RDWR, 0o600)
	if err != nil {
		return spooledPart{}, 0, err
	}
	n, err := io.Copy(tmp, io.LimitReader(r, maxBytes+1))
	if err != nil {
		_ = tmp.Close()
		_ = root.Remove(name)

		return spooledPart{}, 0, err
	}
	if n > maxBytes {
		_ = tmp.Close()
		_ = root.Remove(name)

		return spooledPart{}, 0, &http.MaxBytesError{Limit: maxBytes}
	}
	if _, err := tmp.Seek(0, io.SeekStart); err != nil {
		_ = tmp.Close()
		_ = root.Remove(name)

		return spooledPart{}, 0, err
	}

	return spooledPart{file: tmp, name: name}, n, nil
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
