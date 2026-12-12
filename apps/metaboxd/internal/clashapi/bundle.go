package clashapi

import "encoding/json"

// DiagnosticBundleKind is the top-level envelope marker of an exported diagnostic bundle.
const DiagnosticBundleKind = "metabox.diagnostic-bundle"

// IsDiagnosticBundle reports whether data is a diagnostic bundle envelope rather than a core
// configuration by decoding only the top-level kind field without modifying data.
func IsDiagnosticBundle(data []byte) bool {
	var envelope struct {
		Kind string `json:"kind"`
	}

	if err := json.Unmarshal(mask(data), &envelope); err != nil {
		return false
	}

	return envelope.Kind == DiagnosticBundleKind
}
