package ruleset_test

import (
	"context"
	"encoding/json"
	"errors"
	"io"
	"log/slog"
	"net/http"
	"net/http/httptest"
	"sync/atomic"
	"testing"
	"time"

	"metabox/internal/config"
	"metabox/internal/egress"
	"metabox/internal/ruleset"
)

func TestGitHubAndUpdaterFollowSharedEgressRouteInOneBatch(t *testing.T) {
	var requests atomic.Int32
	srv := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, _ *http.Request) {
		requests.Add(1)
		w.Header().Set("ETag", `"v1"`)
		_ = json.NewEncoder(w).Encode(map[string]any{
			"truncated": false,
			"tree": []map[string]string{
				{"path": "geoip-ru.srs", "type": "blob"},
				{"path": "geosite-github.srs", "type": "blob"},
				{"path": "ru.srs", "type": "blob"},
				{"path": "github.srs", "type": "blob"},
			},
		})
	}))
	defer srv.Close()

	cfgDir := t.TempDir()
	stateDir := t.TempDir()
	store, err := config.NewStore(cfgDir, "config.json", stateDir)
	if err != nil {
		t.Fatal(err)
	}
	if err := store.Write(t.Context(), []byte(`{"outbounds":[{"type":"direct","tag":"direct"}]}`)); err != nil {
		t.Fatal(err)
	}

	var currentRoute atomic.Value
	currentRoute.Store(egress.DefaultRoute())

	var openedBatches atomic.Int32
	var closedBatches atomic.Int32

	router, err := egress.New(egress.Options{
		ConfigDir: cfgDir,
		Config:    store,
		Route: func() egress.Route {
			return currentRoute.Load().(egress.Route)
		},
	})
	if err != nil {
		t.Fatal(err)
	}

	opener := func(ctx context.Context) (http.RoundTripper, func() error, error) {
		openedBatches.Add(1)
		rt, closeFn, err := router.OpenRoundTripper(ctx)
		if err != nil {
			return nil, nil, err
		}

		return rt, func() error {
			closedBatches.Add(1)

			return closeFn()
		}, nil
	}

	gh := ruleset.NewGitHub(srv.URL, "metaboxd/test", 5*time.Second).WithTransport(opener)
	log := slog.New(slog.NewTextHandler(io.Discard, nil))

	updater, err := ruleset.NewUpdater(t.Context(), gh, store, log, 24*time.Hour, time.Hour)
	if err != nil {
		t.Fatal(err)
	}
	updater.Start()
	defer updater.Close()

	deadline := time.Now().Add(3 * time.Second)
	for closedBatches.Load() < 1 && time.Now().Before(deadline) {
		time.Sleep(10 * time.Millisecond)
	}

	if got := openedBatches.Load(); got != 1 {
		t.Fatalf("opened batches: got %d, want 1 across all 4 provider lists", got)
	}
	if got := requests.Load(); got != 4 {
		t.Fatalf("tree requests: got %d, want 4", got)
	}

	currentRoute.Store(egress.Route{Mode: egress.ModeOutbound, Outbound: "missing-proxy"})
	beforeReqs := requests.Load()

	_, err = gh.List(t.Context(), ruleset.Tree{Owner: "o", Repo: "r", Ref: "main"}, "")
	routeErr, ok := errors.AsType[*egress.RouteError](err)
	if !ok || routeErr.Reason != egress.ReasonOutboundMissing {
		t.Fatalf("expected outbound_missing RouteError, got %v", err)
	}
	if requests.Load() != beforeReqs {
		t.Fatal("GitHub.List fell back to direct after outbound route failure")
	}
}
