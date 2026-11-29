package httpapi_test

import (
	"encoding/json"
	"net/http"
	"net/http/httptest"
	"testing"
	"time"

	"metabox/internal/config"
	"metabox/internal/contract"
	"metabox/internal/httpapi"
)

func TestStatusRecoverySurvivesRestartAndDismissal(t *testing.T) {
	cfgDir, stateDir := t.TempDir(), t.TempDir()
	start := func() (*httptest.Server, *config.Store) {
		store, err := config.NewStore(cfgDir, "config.json", stateDir)
		if err != nil {
			t.Fatal(err)
		}

		srv := httptest.NewServer(httpapi.NewServer(&fakeApplier{}, store, testLogger(t), httpapi.Options{Notices: store}))
		t.Cleanup(srv.Close)

		return srv, store
	}
	check := func(srv *httptest.Server, want *contract.Recovery) {
		t.Helper()
		got := request(t, srv, http.MethodGet, "/api/status", "", nil)
		if got.status != http.StatusOK || got.header.Get("Cache-Control") != "no-store" {
			t.Fatalf("status: %d, Cache-Control %q", got.status, got.header.Get("Cache-Control"))
		}

		var fields map[string]json.RawMessage
		got.decode(t, &fields)
		if want == nil {
			if _, ok := fields["recovery"]; ok {
				t.Fatalf("unexpected recovery: %s", fields["recovery"])
			}
			return
		}

		var notice contract.Recovery
		if err := json.Unmarshal(fields["recovery"], &notice); err != nil || notice != *want {
			t.Fatalf("recovery: %s, %v, want %+v", fields["recovery"], err, *want)
		}
	}

	srv, store := start()
	check(srv, nil)
	notice := config.Recovery{Tag: "office", Reason: "cannot restore saved node", At: time.Unix(123, 0).UTC()}
	if err := store.RecordRecovery(t.Context(), notice); err != nil {
		t.Fatal(err)
	}
	want := contract.Recovery(notice)
	check(srv, &want)
	srv.Close()

	restarted, _ := start()
	check(restarted, &want)
	req, err := http.NewRequestWithContext(t.Context(), http.MethodDelete, restarted.URL+"/api/status/recovery", nil)
	if err != nil {
		t.Fatal(err)
	}
	req.Header.Set("Origin", restarted.URL)
	otherClient := &http.Client{}
	resp, err := otherClient.Do(req)
	if err != nil {
		t.Fatal(err)
	}
	defer func() { _ = resp.Body.Close() }()
	if resp.StatusCode != http.StatusNoContent {
		t.Fatalf("dismiss: %s", resp.Status)
	}
	check(restarted, nil)
	restarted.Close()

	afterDismissal, _ := start()
	check(afterDismissal, nil)
}
