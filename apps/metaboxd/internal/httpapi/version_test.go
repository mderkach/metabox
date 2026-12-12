package httpapi_test

import (
	"bytes"
	"context"
	"encoding/json"
	"errors"
	"log/slog"
	"net/http"
	"net/http/httptest"
	"slices"
	"strconv"
	"strings"
	"testing"

	"metabox/internal/apply"
	"metabox/internal/clashapi"
	"metabox/internal/config"
	"metabox/internal/contract"
	"metabox/internal/httpapi"
)

func TestConfigVersionsList(t *testing.T) {
	reader := fakeReader{versions: []config.Version{
		{ID: 3, Size: 120, Sum: "c3", SavedAt: 300},
		{ID: 2, Size: 110, Sum: "c2", SavedAt: 200},
	}}

	got := request(t, newTestServerWithReader(t, reader), http.MethodGet, "/api/config/versions", "", nil)

	if got.status != http.StatusOK {
		t.Fatalf("response code: got %d, expected %d", got.status, http.StatusOK)
	}

	var body struct {
		Versions []config.Version `json:"versions"`
	}
	got.decode(t, &body)

	if len(body.Versions) != 2 {
		t.Fatalf("versions in the response %d, expected 2", len(body.Versions))
	}

	// The storage order is preserved: newest first.
	if body.Versions[0].ID != 3 {
		t.Errorf("first version %d, expected 3", body.Versions[0].ID)
	}

	if body.Versions[0].Sum != "c3" {
		t.Errorf("fingerprint of the first version %q, expected %q", body.Versions[0].Sum, "c3")
	}
}

// A version the store could not read leaves the history without a trace for the panel, so the
// daemon log is the only place where the owner learns about it.
func TestConfigVersionsLogsSkipped(t *testing.T) {
	reader := fakeReader{
		versions: []config.Version{{ID: 3, Sum: "c3"}},
		skipped: []config.SkippedVersion{
			{ID: 2, Err: errors.New("снимок списков сломан")},
			{ID: 1, Err: errors.New("файл версии не читается")},
		},
	}

	var logs bytes.Buffer
	srv := httpapi.NewServer(&fakeApplier{}, reader, slog.New(slog.NewTextHandler(&logs, nil)), httpapi.Options{})

	rec := httptest.NewRecorder()
	srv.ServeHTTP(rec, httptest.NewRequestWithContext(t.Context(), http.MethodGet, "http://127.0.0.1/api/config/versions", nil))

	if rec.Code != http.StatusOK {
		t.Fatalf("response code: got %d, expected %d", rec.Code, http.StatusOK)
	}

	var lines []string
	for line := range strings.Lines(logs.String()) {
		if strings.Contains(line, "level=WARN") && strings.Contains(line, "version_id=") {
			lines = append(lines, line)
		}
	}

	if len(lines) != len(reader.skipped) {
		t.Fatalf("log lines about skipped versions %d, expected %d:\n%s", len(lines), len(reader.skipped), logs.String())
	}

	for i, v := range reader.skipped {
		if !strings.Contains(lines[i], "version_id="+strconv.Itoa(v.ID)) || !strings.Contains(lines[i], v.Err.Error()) {
			t.Errorf("line %q does not name version %d with its reason %q", lines[i], v.ID, v.Err)
		}
	}
}

func TestConfigVersionsEmpty(t *testing.T) {
	got := request(t, newTestServerWithReader(t, fakeReader{}), http.MethodGet, "/api/config/versions", "", nil)

	if got.status != http.StatusOK {
		t.Fatalf("response code: got %d, expected %d", got.status, http.StatusOK)
	}
}

// A version is returned with exactly the bytes it lies as: the formatting and key order
// of the owner are preserved.
func TestConfigVersionContent(t *testing.T) {
	raw := "{\n  \"log\": {\"level\": \"error\"}\n}\n"
	reader := fakeReader{byID: map[int][]byte{7: []byte(raw)}}

	got := request(t, newTestServerWithReader(t, reader), http.MethodGet, "/api/config/versions/7", "", nil)

	if got.status != http.StatusOK {
		t.Fatalf("response code: got %d, expected %d", got.status, http.StatusOK)
	}

	if got.body != raw {
		t.Errorf("version content: got %q, expected %q", got.body, raw)
	}

	if got.header.Get("Cache-Control") != "no-store" {
		t.Errorf("version caching: %q", got.header.Get("Cache-Control"))
	}
}

func TestConfigVersionNotFound(t *testing.T) {
	tests := []struct {
		name string
		path string
	}{
		{"no such version", "/api/config/versions/42"},
		{"number is not a numeral", "/api/config/versions/abc"},
		{"number is zero", "/api/config/versions/0"},
	}

	reader := fakeReader{byID: map[int][]byte{1: []byte("{}")}}

	for _, tt := range tests {
		t.Run(tt.name, func(t *testing.T) {
			got := request(t, newTestServerWithReader(t, reader), http.MethodGet, tt.path, "", nil)

			if got.status != http.StatusNotFound {
				t.Errorf("response code: got %d, expected %d", got.status, http.StatusNotFound)
			}
		})
	}
}

// A rollback goes as an ordinary apply: the response carries the transaction, not "done".
func TestConfigVersionRestoreStartsApply(t *testing.T) {
	raw := []byte(`{"log":{"level":"warn"}}`)
	applier := &fakeApplier{}
	reader := fakeReader{byID: map[int][]byte{2: raw}}

	srv := newTestServerWith(t, applier, reader, "", nil)
	got := request(t, srv, http.MethodPost, "/api/config/versions/2/restore", srv.URL, nil)

	if got.status != http.StatusAccepted {
		t.Fatalf("response code: got %d, expected %d", got.status, http.StatusAccepted)
	}

	if string(applier.received) != string(raw) {
		t.Errorf("%q went to apply, expected %q", applier.received, raw)
	}
}

func TestConfigVersionRestoreUnknown(t *testing.T) {
	applier := &fakeApplier{}
	srv := newTestServerWith(t, applier, fakeReader{}, "", nil)

	got := request(t, srv, http.MethodPost, "/api/config/versions/9/restore", srv.URL, nil)

	if got.status != http.StatusNotFound {
		t.Fatalf("response code: got %d, expected %d", got.status, http.StatusNotFound)
	}

	if applier.received != nil {
		t.Errorf("apply started on an unknown version: %q", applier.received)
	}
}

func TestConfigVersionsCurrentSum(t *testing.T) {
	applied := []byte("{\"log\": {}}\n")

	t.Run("the fingerprint of the applied config comes next to the versions", func(t *testing.T) {
		got := request(t, newTestServerWithReader(t, fakeReader{data: applied}), http.MethodGet, "/api/config/versions", "", nil)

		var body struct {
			CurrentSum string `json:"current_sum"`
		}
		got.decode(t, &body)

		if want := config.Sum(applied); body.CurrentSum != want {
			t.Errorf("fingerprint %q, expected %q", body.CurrentSum, want)
		}
	})

	t.Run("without a config on the device there is no field, but the list is returned", func(t *testing.T) {
		got := request(t, newTestServerWithReader(t, fakeReader{readErr: config.ErrNoConfig}), http.MethodGet, "/api/config/versions", "", nil)

		if got.status != http.StatusOK {
			t.Fatalf("response code: got %d, expected %d", got.status, http.StatusOK)
		}

		var body map[string]any
		got.decode(t, &body)

		if _, ok := body["current_sum"]; ok {
			t.Errorf("the current_sum field is in the response: %v", body["current_sum"])
		}
	})
}

func TestConfigVersionsLastRunningSum(t *testing.T) {
	store, err := config.NewStore(t.TempDir(), "config.json", t.TempDir())
	if err != nil {
		t.Fatal(err)
	}

	ctx := t.Context()
	current := []byte(`{"log":{"level":"warn"}}`)
	if err := store.Write(ctx, current); err != nil {
		t.Fatal(err)
	}

	srv := httptest.NewServer(httpapi.NewServer(&fakeApplier{}, store, testLogger(t), httpapi.Options{Service: &fakeService{}}))
	t.Cleanup(srv.Close)
	const path = "/api/config/versions"
	got := request(t, srv, http.MethodGet, path, "", nil)
	if got.status != http.StatusOK {
		t.Fatalf("response code: %d", got.status)
	}
	var unknown map[string]json.RawMessage
	got.decode(t, &unknown)
	if _, ok := unknown["last_running_sum"]; ok {
		t.Errorf("unconfirmed sum in response: %s", got.body)
	}

	previous := []byte(`{"log":{"level":"info"}}`)
	if err := store.SaveVersion(ctx, previous); err != nil {
		t.Fatal(err)
	}
	if err := store.RecordLastRunningSum(ctx, config.Sum(previous)); err != nil {
		t.Fatal(err)
	}
	started := request(t, srv, http.MethodPost, "/api/service/start", srv.URL, nil)
	if started.status != http.StatusOK {
		t.Fatalf("start: %d %s", started.status, started.body)
	}

	got = request(t, srv, http.MethodGet, path, "", nil)
	if got.status != http.StatusOK {
		t.Fatalf("response code: %d", got.status)
	}
	var versions contract.Versions
	got.decode(t, &versions)
	if versions.CurrentSum != config.Sum(current) || versions.LastRunningSum != config.Sum(previous) {
		t.Errorf("unexpected config sums: %s", got.body)
	}
	if len(versions.Versions) != 1 || versions.Versions[0].Sum != versions.LastRunningSum {
		t.Errorf("last running config does not match history: %s", got.body)
	}
}

// A version with a snapshot is restored together with the lists: snapshot files
// are written, current ones beyond the snapshot are deleted. The list base is the set
// the deletions were computed from: a file added before Apply starts is refused,
// not left behind, even when the daemon has restarted and remembers no set.
func TestConfigVersionRestoreCarriesLists(t *testing.T) {
	raw := []byte(`{"log":{"level":"warn"}}`)
	snapshot := map[string][]byte{"my.json": []byte(`{"rules":[]}`)}
	applier := &fakeApplier{}
	reader := fakeReader{
		byID:         map[int][]byte{2: raw},
		versionLists: map[int]map[string][]byte{2: snapshot},
		listSums:     map[string]string{"my.json": "x", "late.json": "y"},
	}

	srv := newTestServerWith(t, applier, reader, "", nil)
	got := request(t, srv, http.MethodPost, "/api/config/versions/2/restore", srv.URL, nil)

	if got.status != http.StatusAccepted {
		t.Fatalf("response code: got %d, expected %d", got.status, http.StatusAccepted)
	}

	if string(applier.lists.Put["my.json"]) != string(snapshot["my.json"]) || len(applier.lists.Put) != 1 {
		t.Errorf("written %q, expected snapshot files %q", applier.lists.Put, snapshot)
	}

	if want := []string{"late.json"}; !slices.Equal(applier.lists.Remove, want) {
		t.Errorf("deleted %v, expected %v", applier.lists.Remove, want)
	}

	if applier.base != "" {
		t.Errorf("restore has config base %q, expected empty", applier.base)
	}

	if want := config.ListsEtag(reader.listSums); applier.listsBase != want {
		t.Errorf("restore has list base %q, expected %q", applier.listsBase, want)
	}
}

// A version saved before list snapshots is restored by the config alone:
// list files stay as they are.
func TestConfigVersionRestoreLegacyKeepsLists(t *testing.T) {
	raw := []byte(`{"log":{"level":"warn"}}`)
	applier := &fakeApplier{}
	reader := fakeReader{
		byID:     map[int][]byte{2: raw},
		listSums: map[string]string{"my.json": "x"},
	}

	srv := newTestServerWith(t, applier, reader, "", nil)
	got := request(t, srv, http.MethodPost, "/api/config/versions/2/restore", srv.URL, nil)

	if got.status != http.StatusAccepted {
		t.Fatalf("response code: got %d, expected %d", got.status, http.StatusAccepted)
	}

	if applier.lists.Put != nil || applier.lists.Remove != nil {
		t.Errorf("restoring an old version touched the lists: %+v", applier.lists)
	}

	if applier.base != "" || applier.listsBase != "" {
		t.Errorf("restore has check bases %q and %q, expected empty", applier.base, applier.listsBase)
	}

}

// Lists that cannot be read are not guessed by the restore: the apply does not
// start and does not go with the config alone bypassing the snapshot.
func TestConfigVersionRestoreUnreadableLists(t *testing.T) {
	snapshot := map[int]map[string][]byte{2: {"my.json": []byte("{}")}}
	tests := []struct {
		name   string
		reader fakeReader
	}{
		{"снимок версии не читается", fakeReader{versionListsErr: errors.New("снимок")}},
		{"текущие списки не читаются", fakeReader{versionLists: snapshot, listSumsErr: errors.New("списки")}},
	}

	for _, tt := range tests {
		t.Run(tt.name, func(t *testing.T) {
			applier := &fakeApplier{}
			tt.reader.byID = map[int][]byte{2: []byte("{}")}

			srv := newTestServerWith(t, applier, tt.reader, "", nil)
			got := request(t, srv, http.MethodPost, "/api/config/versions/2/restore", srv.URL, nil)

			if got.status != http.StatusInternalServerError {
				t.Errorf("response code: got %d, expected %d", got.status, http.StatusInternalServerError)
			}

			if applier.received != nil {
				t.Errorf("apply started: %q", applier.received)
			}
		})
	}
}

// A restore with lists goes through the same working directory check as
// an edit from the editor, and the failure goes with the same code.
func TestConfigVersionRestoreWorkdirMismatch(t *testing.T) {
	applier := &fakeApplier{startErr: &apply.WorkdirError{Workdir: "/usr/share/sing-box", ConfigDir: "/etc/sing-box"}}
	reader := fakeReader{
		byID:         map[int][]byte{2: []byte("{}")},
		versionLists: map[int]map[string][]byte{2: {"my.json": []byte("{}")}},
	}

	srv := newTestServerWith(t, applier, reader, "", nil)
	got := request(t, srv, http.MethodPost, "/api/config/versions/2/restore", srv.URL, nil)

	if got.status != http.StatusConflict {
		t.Fatalf("response code: got %d, expected %d", got.status, http.StatusConflict)
	}

	var apiErr struct {
		Code string `json:"code"`
	}
	got.decode(t, &apiErr)

	if apiErr.Code != string(contract.ErrWorkdirMismatch) {
		t.Errorf("error code %q, expected %q", apiErr.Code, contract.ErrWorkdirMismatch)
	}
}

func TestConfigVersionRestoreCacheTagConflict(t *testing.T) {
	applier := &fakeApplier{startErr: &clashapi.CacheTagConflictError{
		Tag:    "edge",
		First:  clashapi.CacheWriterWARPEndpoint,
		Second: clashapi.CacheWriterMASQUEOutbound,
	}}
	reader := fakeReader{
		byID: map[int][]byte{2: []byte(`{"endpoints":[{"type":"warp","tag":"edge"}],"outbounds":[{"type":"masque","tag":"edge"}]}`)},
	}

	srv := newTestServerWith(t, applier, reader, "", nil)
	got := request(t, srv, http.MethodPost, "/api/config/versions/2/restore", srv.URL, nil)

	if got.status != http.StatusUnprocessableEntity {
		t.Fatalf("response code: got %d, expected %d", got.status, http.StatusUnprocessableEntity)
	}

	var apiErr struct {
		Code    contract.ErrorCode               `json:"code"`
		Message string                           `json:"message"`
		Details contract.CacheTagConflictDetails `json:"details"`
	}
	got.decode(t, &apiErr)

	if apiErr.Code != contract.ErrCacheTagConflict {
		t.Errorf("error code %q, expected %q", apiErr.Code, contract.ErrCacheTagConflict)
	}
	wantDetails := contract.CacheTagConflictDetails{
		Tag:    "edge",
		First:  contract.CacheWriterWARPEndpoint,
		Second: contract.CacheWriterMASQUEOutbound,
	}
	if apiErr.Details != wantDetails {
		t.Errorf("details %+v, expected %+v", apiErr.Details, wantDetails)
	}
	if apiErr.Message != `shared cache tag "edge" conflicts between WARP endpoint and MASQUE outbound` {
		t.Errorf("unexpected error message %q", apiErr.Message)
	}
}

// The fingerprint of the current list set goes next to the versions in the same notation
// as the version snapshot fingerprint.
func TestConfigVersionsCurrentListsSum(t *testing.T) {
	sums := map[string]string{"my.json": config.Sum([]byte("{}"))}
	reader := fakeReader{data: []byte("{}"), listSums: sums}

	got := request(t, newTestServerWithReader(t, reader), http.MethodGet, "/api/config/versions", "", nil)

	if got.status != http.StatusOK {
		t.Fatalf("response code: got %d, expected %d", got.status, http.StatusOK)
	}

	var body contract.Versions
	got.decode(t, &body)

	if want := config.ListsEtag(sums); body.CurrentListsSum != want {
		t.Errorf("lists fingerprint %q, expected %q", body.CurrentListsSum, want)
	}

	var fields map[string]json.RawMessage
	got.decode(t, &fields)

	if _, ok := fields["current_lists_unavailable"]; ok {
		t.Error("readable current lists are marked unavailable")
	}
}

func TestConfigVersionsUnreadableCurrentLists(t *testing.T) {
	for _, versions := range [][]config.Version{{{ID: 3, Sum: "saved", ListsSum: "lists"}}, {}} {
		t.Run(strconv.Itoa(len(versions))+" versions", func(t *testing.T) {
			applied := []byte("{}")
			reader := fakeReader{
				data: applied, versions: versions,
				listSumsErr: errors.New("read private rule-set path: permission denied"),
			}
			var logs bytes.Buffer
			srv := httpapi.NewServer(&fakeApplier{}, reader, slog.New(slog.NewTextHandler(&logs, nil)), httpapi.Options{})
			rec := httptest.NewRecorder()
			srv.ServeHTTP(rec, httptest.NewRequestWithContext(t.Context(), http.MethodGet, "http://127.0.0.1/api/config/versions", nil))

			if rec.Code != http.StatusOK {
				t.Fatalf("response code: got %d, expected %d", rec.Code, http.StatusOK)
			}

			var body struct {
				Versions                []config.Version `json:"versions"`
				CurrentSum              string           `json:"current_sum"`
				CurrentListsUnavailable bool             `json:"current_lists_unavailable"`
				CurrentListsSum         *string          `json:"current_lists_sum"`
			}
			if err := json.Unmarshal(rec.Body.Bytes(), &body); err != nil {
				t.Fatal(err)
			}
			if !slices.Equal(body.Versions, versions) {
				t.Errorf("versions: got %+v, expected %+v", body.Versions, versions)
			}
			if body.CurrentSum != config.Sum(applied) || !body.CurrentListsUnavailable || body.CurrentListsSum != nil {
				t.Errorf("degraded response: %+v", body)
			}
			if strings.Contains(rec.Body.String(), "private rule-set path") {
				t.Error("response exposes the read failure detail")
			}
			if strings.Count(logs.String(), "level=WARN") != 1 || !strings.Contains(logs.String(), reader.listSumsErr.Error()) {
				t.Errorf("expected one warning with the original error, got %s", logs.String())
			}
		})
	}
}

func TestConfigVersionsFailureIsNotDegradedHistory(t *testing.T) {
	for _, tt := range []struct {
		name   string
		reader fakeReader
	}{
		{"history unreadable", fakeReader{err: errors.New("history unreadable")}},
		{"config unreadable", fakeReader{readErr: errors.New("config unreadable")}},
		{"list read deadline", fakeReader{listSumsErr: context.DeadlineExceeded}},
	} {
		t.Run(tt.name, func(t *testing.T) {
			got := request(t, newTestServerWithReader(t, tt.reader), http.MethodGet, "/api/config/versions", "", nil)
			if got.status == http.StatusOK {
				t.Fatalf("failure returned successful history: %s", got.body)
			}
			if strings.Contains(got.body, "current_lists_unavailable") {
				t.Error("failure is marked as degraded history")
			}
		})
	}
}

func TestConfigVersionsCancelledListReadStaysQuiet(t *testing.T) {
	var logs bytes.Buffer
	srv := httpapi.NewServer(&fakeApplier{}, fakeReader{listSumsErr: context.Canceled}, slog.New(slog.NewTextHandler(&logs, nil)), httpapi.Options{})
	rec := httptest.NewRecorder()
	srv.ServeHTTP(rec, httptest.NewRequestWithContext(t.Context(), http.MethodGet, "http://127.0.0.1/api/config/versions", nil))

	if rec.Body.Len() != 0 || strings.Contains(logs.String(), "level=WARN") {
		t.Errorf("cancelled request returned %q, logs %s", rec.Body.String(), logs.String())
	}
}
