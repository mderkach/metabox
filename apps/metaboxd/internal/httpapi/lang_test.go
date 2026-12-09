package httpapi_test

import (
	"bytes"
	"context"
	"encoding/json"
	"log/slog"
	"net/http"
	"net/http/httptest"
	"strings"
	"testing"

	"metabox/internal/contract"
	"metabox/internal/dataplane"
	"metabox/internal/diag"
	"metabox/internal/httpapi"
	"metabox/internal/locale"
	"metabox/internal/logs"
	"metabox/internal/route"
)

func TestErrorMessageFollowsLang(t *testing.T) {
	tests := []struct {
		lang        locale.Lang
		wantMissing string
		wantOrigin  string
	}{
		{locale.English, "endpoint not found", "request origin does not match the panel address"},
		{locale.Russian, "адрес API не найден", "источник запроса не совпадает с адресом панели"},
	}

	for _, tt := range tests {
		t.Run(string(tt.lang), func(t *testing.T) {
			srv := httptest.NewServer(httpapi.NewServer(&fakeApplier{}, fakeReader{}, testLogger(t), httpapi.Options{
				Version: "test",
				Lang:    tt.lang,
			}))
			t.Cleanup(srv.Close)

			// Refused by a handler and by the middleware: both reach the same error writer.
			for _, c := range []struct {
				method, origin, want string
				code                 contract.ErrorCode
			}{
				{http.MethodGet, "", tt.wantMissing, contract.ErrNotFound},
				{http.MethodPost, "http://evil.example", tt.wantOrigin, contract.ErrOriginMismatch},
			} {
				var got contract.Error

				request(t, srv, c.method, "/api/nope", c.origin, nil).decode(t, &got)

				if got.Code != c.code || got.Message != c.want {
					t.Errorf("%s: got %q %q, want %q %q", c.method, got.Code, got.Message, c.code, c.want)
				}
			}
		})
	}
}

type langRouteSource struct{}

func (langRouteSource) Snapshot(_ context.Context, path string) (json.RawMessage, error) {
	switch path {
	case "/connections":
		return json.RawMessage(`{"connections":[{"id":"c-1","rule":"domain=example.com","chains":["direct"]}]}`), nil
	case "/rules":
		return json.RawMessage(`{"rules":[{"payload":"port=53","proxy":"hijack-dns"}]}`), nil
	default:
		return nil, route.ErrRuntimeUnavailable
	}
}

type unavailablePlane struct{}

func (unavailablePlane) Model(context.Context) (dataplane.Model, error) {
	return dataplane.Model{}, dataplane.ErrUnavailable
}

func (unavailablePlane) Chains(context.Context) ([]string, dataplane.AppliedReason, error) {
	return nil, "", dataplane.ErrUnavailable
}

func TestReasonAndDetailFollowLang(t *testing.T) {
	tests := []struct {
		lang       locale.Lang
		wantReason string
		wantDetail string
	}{
		{
			lang:       locale.English,
			wantReason: "the connection rule is not in the rule list of the running process",
			wantDetail: locale.Message(locale.English, dataplane.ErrUnavailable),
		},
		{
			lang:       locale.Russian,
			wantReason: "правила соединения нет в списке правил работающего процесса",
			wantDetail: locale.Message(locale.Russian, dataplane.ErrUnavailable),
		},
	}

	for _, tt := range tests {
		t.Run(string(tt.lang), func(t *testing.T) {
			if tt.lang == locale.Russian && tt.wantDetail == locale.Message(locale.English, dataplane.ErrUnavailable) {
				t.Fatal("dataplane.ErrUnavailable has no Russian translation")
			}

			explainer := route.NewExplainer(langRouteSource{}, tt.lang)
			diagnoser := diag.New(unavailablePlane{}, fakeReader{}, nil, nil, diag.Options{Lang: tt.lang})

			srv := httptest.NewServer(httpapi.NewServer(&fakeApplier{}, fakeReader{}, testLogger(t), httpapi.Options{
				Version: "test",
				Lang:    tt.lang,
				Explain: explainer,
				Diag:    diagnoser,
			}))
			t.Cleanup(srv.Close)

			var explained route.Explanation
			res := request(t, srv, http.MethodGet, "/api/connections/c-1/route", "", nil)
			if res.status != http.StatusOK {
				t.Fatalf("route explain status %d, body %s", res.status, res.body)
			}

			res.decode(t, &explained)

			if explained.Match.ReasonCode != route.ReasonNotInProcessList {
				t.Errorf("reason_code: got %q, want %q", explained.Match.ReasonCode, route.ReasonNotInProcessList)
			}

			if explained.Match.Reason != tt.wantReason {
				t.Errorf("reason: got %q, want %q", explained.Match.Reason, tt.wantReason)
			}

			var report diag.Report
			res = request(t, srv, http.MethodGet, "/api/diag", "", nil)
			if res.status != http.StatusOK {
				t.Fatalf("diag status %d, body %s", res.status, res.body)
			}

			res.decode(t, &report)

			found := false
			for _, check := range report.Checks {
				if check.Name != diag.NameRedirectPort {
					continue
				}

				found = true

				if check.Reason != diag.ReasonModelUnavailable {
					t.Errorf("diag reason: got %q, want %q", check.Reason, diag.ReasonModelUnavailable)
				}

				if check.Detail != tt.wantDetail {
					t.Errorf("diag detail: got %q, want %q", check.Detail, tt.wantDetail)
				}
			}

			if !found {
				t.Fatalf("diag report missing %q check: %+v", diag.NameRedirectPort, report.Checks)
			}
		})
	}
}

func TestErrorLogsStayEnglish(t *testing.T) {
	tests := []struct {
		lang        locale.Lang
		wantMessage string
	}{
		{locale.English, locale.Message(locale.English, logs.ErrUnavailable)},
		{locale.Russian, locale.Message(locale.Russian, logs.ErrUnavailable)},
	}

	for _, tt := range tests {
		t.Run(string(tt.lang), func(t *testing.T) {
			var logBuf bytes.Buffer
			log := slog.New(slog.NewTextHandler(&logBuf, &slog.HandlerOptions{Level: slog.LevelDebug}))

			srv := httptest.NewServer(httpapi.NewServer(&fakeApplier{}, fakeReader{}, log, httpapi.Options{
				Version: "test",
				Lang:    tt.lang,
				Logs:    &fakeLogs{err: logs.ErrUnavailable},
			}))
			t.Cleanup(srv.Close)

			var got contract.Error
			res := request(t, srv, http.MethodGet, "/api/logs", "", nil)
			if res.status != http.StatusServiceUnavailable {
				t.Fatalf("logs status %d, body %s", res.status, res.body)
			}

			res.decode(t, &got)

			if got.Code != contract.ErrLogUnavailable {
				t.Errorf("code: got %q, want %q", got.Code, contract.ErrLogUnavailable)
			}

			if got.Message != tt.wantMessage {
				t.Errorf("message: got %q, want %q", got.Message, tt.wantMessage)
			}

			logged := logBuf.String()
			if !strings.Contains(logged, "sing-box log not read") {
				t.Errorf("expected English log message, got: %s", logged)
			}

			if !strings.Contains(logged, logs.ErrUnavailable.Error()) {
				t.Errorf("expected English error text %q in log, got: %s", logs.ErrUnavailable.Error(), logged)
			}

			if tt.lang == locale.Russian && strings.Contains(logged, tt.wantMessage) {
				t.Errorf("Russian text leaked into daemon log: %s", logged)
			}
		})
	}
}
