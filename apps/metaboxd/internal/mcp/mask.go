package mcp

import (
	"strings"

	"metabox/internal/redaction"
)

// IsSecretKey reports whether key names a credential field in the generated schema catalogue,
// matched case-insensitively.
func IsSecretKey(key string) bool {
	return secretFieldKeys[strings.ToLower(key)]
}

func maskConfig(data []byte) []byte {
	return redaction.MaskConfig(data, IsSecretKey)
}

func maskRuleName(name string) string {
	return redaction.MaskRuleName(name)
}
