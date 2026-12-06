package uci

import (
	"context"
	"fmt"
	"strings"
)

// PackageReadRunner preserves the absent-package result of uci show.
// UCI uses exit 1 for both absence and parsing or I/O failures.
func PackageReadRunner(
	run func(context.Context, string, ...string) (string, string, int, error),
	path string,
) func(context.Context, string, ...string) (string, int, error) {
	return func(ctx context.Context, name string, args ...string) (string, int, error) {
		readPackage := name == path && len(args) == 3 && args[0] == "-q" && args[1] == "show"
		if readPackage {
			args = args[1:]
		}

		out, diagnostic, code, err := run(ctx, name, args...)
		if err == nil && readPackage && code == 1 && strings.TrimSpace(diagnostic) != "uci: Entry not found" {
			err = fmt.Errorf("could not read UCI package %s", args[1])
		}

		return out, code, err
	}
}
