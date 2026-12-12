package clashapi

import (
	"bytes"
	"testing"
)

func TestIsDiagnosticBundle(t *testing.T) {
	tests := []struct {
		name string
		in   string
		want bool
	}{
		{"bundle envelope", `{"kind":"metabox.diagnostic-bundle","bundle_version":1,"restorable":false}`, true},
		{"bundle envelope with comments", "// exported\n{\"kind\": \"metabox.diagnostic-bundle\",}", true},
		{"other kind", `{"kind":"other"}`, false},
		{"normal config", `{"log":{"level":"info"},"outbounds":[]}`, false},
		{"non-object", `[1,2,3]`, false},
		{"invalid json", `{not json`, false},
	}

	for _, tt := range tests {
		t.Run(tt.name, func(t *testing.T) {
			orig := []byte(tt.in)
			buf := append([]byte(nil), orig...)

			if got := IsDiagnosticBundle(buf); got != tt.want {
				t.Errorf("IsDiagnosticBundle(%s) = %v, want %v", tt.in, got, tt.want)
			}

			if !bytes.Equal(buf, orig) {
				t.Errorf("IsDiagnosticBundle mutated input bytes")
			}
		})
	}
}
