package mcp

import "testing"

func TestFieldMetadataSharedByVariants(t *testing.T) {
	current := fieldMetadata{
		Label:       fieldText{EN: "Server", RU: "Сервер"},
		Description: fieldText{EN: "Address of the server"},
		Platform:    "linux",
		Source:      "current",
	}
	deprecated := fieldMetadata{
		Label:       current.Label,
		Description: fieldText{EN: "Legacy server address", RU: "Старый адрес сервера"},
		Deprecated:  true,
		Replacement: "server",
		Platform:    current.Platform,
		Source:      "legacy",
	}

	if got := current.sharedWith(deprecated); got != (fieldMetadata{Label: current.Label, Platform: current.Platform}) {
		t.Errorf("shared metadata %+v, want the common label and platform only", got)
	}

	if got := deprecated.sharedWith(fieldMetadata{}); got != (fieldMetadata{}) {
		t.Errorf("shared metadata %+v, want no claims when one variant lacks metadata", got)
	}

	if got := deprecated.sharedWith(deprecated); got != deprecated {
		t.Errorf("shared metadata %+v, want identical deprecation data %+v", got, deprecated)
	}
}
