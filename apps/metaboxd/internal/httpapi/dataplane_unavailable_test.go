package httpapi_test

import (
	"context"
	"net/http"
	"os"
	"os/exec"
	"strings"
	"testing"

	"metabox/internal/contract"
	"metabox/internal/dataplane"
)

func TestDataplaneReadAvailability(t *testing.T) {
	for _, tt := range []struct {
		name   string
		err    error
		status int
		code   contract.ErrorCode
	}{
		{"absent UCI", &os.PathError{Op: "fork/exec", Path: "/private/uci", Err: os.ErrNotExist}, http.StatusNotImplemented, contract.ErrDataplaneUnavailable},
		{"UCI not in path", &exec.Error{Name: "uci", Err: exec.ErrNotFound}, http.StatusNotImplemented, contract.ErrDataplaneUnavailable},
		{"permission failure", &os.PathError{Op: "fork/exec", Path: "/private/uci", Err: os.ErrPermission}, http.StatusInternalServerError, contract.ErrInternal},
		{"read timeout", context.DeadlineExceeded, http.StatusInternalServerError, contract.ErrInternal},
	} {
		t.Run(tt.name, func(t *testing.T) {
			reader := dataplane.New(func(context.Context, string, ...string) (string, int, error) {
				return "", 0, tt.err
			}, dataplane.Options{UCI: "/private/uci"})
			srv := newDataplaneServer(t, reader)
			got := request(t, srv, http.MethodGet, "/api/dataplane", "", nil)
			var body contract.Error
			got.decode(t, &body)
			if got.status != tt.status || body.Code != tt.code {
				t.Errorf("response %d %+v, want %d %s", got.status, body, tt.status, tt.code)
			}
			if strings.Contains(body.Message, "/private") || got.header.Get("ETag") != "" {
				t.Errorf("failure exposed command path or model ETag: %+v %v", body, got.header)
			}
		})
	}
}
