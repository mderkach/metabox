package httpapi

import (
	"context"
	"encoding/json"
	"errors"
	"io"
	"net/http"
	"strconv"
	"strings"

	"metabox/internal/contract"
	"metabox/internal/diag"
	"metabox/internal/logs"
)

const maxTraceStartBytes = 4 << 10

// DiagBundler assembles a read-only, secret-redacted diagnostic bundle.
type DiagBundler interface {
	Assemble(ctx context.Context, req diag.BundleRequest) contract.DiagnosticBundle
}

// DiagTracer manages the bounded in-memory reproduction trace.
type DiagTracer interface {
	Status() diag.TraceStatus
	Start(ctx context.Context, durationSeconds int) (diag.TraceStatus, error)
	Stop() diag.TraceStatus
	Clear()
}

func (s *Server) handleDiagBundle(w http.ResponseWriter, r *http.Request) {
	query := r.URL.Query()

	req := diag.BundleRequest{
		Proxy: strings.TrimSpace(query.Get("proxy")),
	}

	if rawLines := strings.TrimSpace(query.Get("lines")); rawLines != "" {
		lines, err := strconv.Atoi(rawLines)
		if err != nil || lines < 1 || lines > 1000 {
			fail(s.log, w, r, errBadDiagQuery)
			return
		}
		req.Lines = lines
	}

	if rawLevel := strings.TrimSpace(query.Get("level")); rawLevel != "" {
		level, ok := logs.ParseLevel(rawLevel)
		if !ok {
			fail(s.log, w, r, errBadDiagQuery)
			return
		}
		req.Level = level
	}

	if rawTrace := strings.TrimSpace(query.Get("trace")); rawTrace != "" {
		include, err := strconv.ParseBool(rawTrace)
		if err != nil {
			fail(s.log, w, r, errBadDiagQuery)
			return
		}
		req.IncludeTrace = include
	}

	bundle := s.diagBundle.Assemble(r.Context(), req)
	writeJSON(s.log, w, http.StatusOK, bundle)
}

func (s *Server) handleDiagTraceStatus(w http.ResponseWriter, _ *http.Request) {
	writeJSON(s.log, w, http.StatusOK, diag.MapTraceStatus(s.diagTrace.Status()))
}

func (s *Server) handleDiagTraceStart(w http.ResponseWriter, r *http.Request) {
	var body contract.DiagnosticTraceStart

	limited := http.MaxBytesReader(w, r.Body, maxTraceStartBytes)
	dec := json.NewDecoder(limited)
	dec.DisallowUnknownFields()

	if err := dec.Decode(&body); err != nil && !errors.Is(err, io.EOF) {
		var tooLarge *http.MaxBytesError
		if errors.As(err, &tooLarge) {
			fail(s.log, w, r, err)
			return
		}
		fail(s.log, w, r, errBadDiagQuery)
		return
	}

	status, err := s.diagTrace.Start(r.Context(), body.DurationSeconds)
	if err != nil {
		fail(s.log, w, r, err)
		return
	}

	writeJSON(s.log, w, http.StatusOK, diag.MapTraceStatus(status))
}

func (s *Server) handleDiagTraceStop(w http.ResponseWriter, _ *http.Request) {
	writeJSON(s.log, w, http.StatusOK, diag.MapTraceStatus(s.diagTrace.Stop()))
}

func (s *Server) handleDiagTraceClear(w http.ResponseWriter, _ *http.Request) {
	s.diagTrace.Clear()
	w.WriteHeader(http.StatusNoContent)
}
