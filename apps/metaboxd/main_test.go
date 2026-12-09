//go:build unix

package main

import (
	"os"
	"os/exec"
	"path/filepath"
	"strings"
	"testing"
)

// TestHelpFollowsUCILang builds the metaboxd binary and runs it with -h against a
// fake uci binary to verify that CLI help follows metabox.main.lang and falls back
// to English when uci is absent or overridden by -lang.
func TestHelpFollowsUCILang(t *testing.T) {
	dir := t.TempDir()
	bin := filepath.Join(dir, "metaboxd")

	build := exec.CommandContext(t.Context(), "go", "build", "-o", bin, ".")
	if out, err := build.CombinedOutput(); err != nil {
		t.Fatalf("build metaboxd: %v: %s", err, out)
	}

	writeUCI := func(name, value string) string {
		t.Helper()

		path := filepath.Join(dir, name)
		script := "#!/bin/sh\n" +
			"if [ \"$*\" = \"-q get metabox.main.lang\" ]; then\n" +
			"  printf '%s\\n' '" + value + "'\n" +
			"  exit 0\n" +
			"fi\n" +
			"exit 1\n"

		if err := os.WriteFile(path, []byte(script), 0o755); err != nil {
			t.Fatalf("write fake uci %s: %v", name, err)
		}

		return path
	}

	uciRU := writeUCI("uci-ru", "ru")
	uciEN := writeUCI("uci-en", "en")
	uciMissing := filepath.Join(dir, "uci-missing")

	tests := []struct {
		name      string
		args      []string
		wantUsage string
		wantFlag  string
	}{
		{
			name:      "uci ru prints Russian help",
			args:      []string{"-uci", uciRU, "-h"},
			wantUsage: "Использование ",
			wantFlag:  "каталог конфига ядра маршрутизации",
		},
		{
			name:      "uci en prints English help",
			args:      []string{"-uci", uciEN, "-h"},
			wantUsage: "Usage of ",
			wantFlag:  "routing core configuration directory",
		},
		{
			name:      "missing uci falls back to English help",
			args:      []string{"-uci", uciMissing, "-h"},
			wantUsage: "Usage of ",
			wantFlag:  "routing core configuration directory",
		},
		{
			name:      "explicit -lang en overrides uci ru",
			args:      []string{"-uci", uciRU, "-lang", "en", "-h"},
			wantUsage: "Usage of ",
			wantFlag:  "routing core configuration directory",
		},
		{
			name:      "explicit -lang ru overrides uci en",
			args:      []string{"-uci", uciEN, "-lang", "ru", "-h"},
			wantUsage: "Использование ",
			wantFlag:  "каталог конфига ядра маршрутизации",
		},
	}

	for _, tt := range tests {
		t.Run(tt.name, func(t *testing.T) {
			cmd := exec.CommandContext(t.Context(), bin, tt.args...)

			out, err := cmd.CombinedOutput()
			if err != nil {
				t.Fatalf("metaboxd %v: %v: %s", tt.args, err, out)
			}

			text := string(out)
			if !strings.Contains(text, tt.wantUsage) {
				t.Errorf("help output missing %q:\n%s", tt.wantUsage, text)
			}

			if !strings.Contains(text, tt.wantFlag) {
				t.Errorf("help output missing %q:\n%s", tt.wantFlag, text)
			}
		})
	}
}
