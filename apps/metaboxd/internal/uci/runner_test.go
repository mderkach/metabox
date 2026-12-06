package uci_test

import (
	"context"
	"slices"
	"testing"

	"metabox/internal/uci"
)

func TestPackageReadRunnerDistinguishesMissingAndUnreadable(t *testing.T) {
	for _, test := range []struct {
		name       string
		diagnostic string
		wantError  bool
	}{
		{"missing package", "uci: Entry not found\n", false},
		{"bad package", "uci: Parse error\n", true},
		{"I/O failure", "uci: I/O error\n", true},
		{"absent diagnostic", "", true},
	} {
		t.Run(test.name, func(t *testing.T) {
			runner := uci.PackageReadRunner(func(_ context.Context, binary string, args ...string) (string, string, int, error) {
				if binary != "/sbin/uci" || !slices.Equal(args, []string{"show", "metabox"}) {
					t.Fatalf("unexpected command: %s %v", binary, args)
				}
				return "", test.diagnostic, 1, nil
			}, "/sbin/uci")
			_, code, err := runner(t.Context(), "/sbin/uci", "-q", "show", "metabox")
			if code != 1 || (err != nil) != test.wantError {
				t.Fatalf("exit %d, error %v, want exit 1 and error = %v", code, err, test.wantError)
			}
		})
	}
}
