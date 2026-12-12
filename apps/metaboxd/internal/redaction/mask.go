package redaction

import (
	"bytes"
	"encoding/json"
	"strings"
	"unicode"
)

type maskRule int

const (
	maskWhole maskRule = iota + 1
	maskAfterHost
)

// urlKeys are hidden after the host: the scheme and host show whose subscription or rule
// set it is, while tokens sit in the path or query.
var urlKeys = map[string]bool{
	"url":          true,
	"download_url": true,
}

// IsURLKey reports whether key is masked after scheme://host rather than whole.
func IsURLKey(key string) bool {
	return urlKeys[strings.ToLower(key)]
}

func secretRuleOf(key string, isSecretKey func(string) bool) (maskRule, bool) {
	lower := strings.ToLower(key)
	if isSecretKey != nil && isSecretKey(lower) {
		return maskWhole, true
	}
	if urlKeys[lower] {
		return maskAfterHost, true
	}
	return 0, false
}

// MaskConfig hides secret values in JSON/JSONC text and strips comments by scanning tokens
// without decoding into a generic map. Every string inside a secret key value (including nested
// arrays and objects) is masked; empty strings stay empty.
func MaskConfig(data []byte, isSecretKey func(string) bool) []byte {
	out := make([]byte, 0, len(data))

	var (
		key         string
		expectValue bool
		depth       int
		secretDepth int
		secretRule  maskRule
	)

	for i := 0; i < len(data); {
		switch c := data[i]; {
		case c == '"':
			end := stringEnd(data, i)
			literal := data[i:end]
			i = end

			if next := skipBlank(data, end); next < len(data) && data[next] == ':' {
				key = decodeString(literal)
				expectValue = false
				out = append(out, literal...)

				continue
			}

			if rule, secret := secretRuleOf(key, isSecretKey); secret && expectValue {
				literal = maskLiteral(literal, rule)
			} else if secretDepth != 0 {
				literal = maskLiteral(literal, secretRule)
			}

			expectValue = false
			out = append(out, literal...)
		case bytes.HasPrefix(data[i:], []byte("//")):
			i = commentEnd(data, i)
		case bytes.HasPrefix(data[i:], []byte("/*")):
			i = commentEnd(data, i)
			out = append(out, ' ')
		case c == ':':
			expectValue = true
			out = append(out, c)
			i++
		case c == '[' || c == '{':
			if rule, secret := secretRuleOf(key, isSecretKey); secret && expectValue && secretDepth == 0 {
				secretDepth, secretRule = depth+1, rule
			}

			depth++
			expectValue = false
			out = append(out, c)
			i++
		case c == ']' || c == '}':
			if depth == secretDepth {
				secretDepth = 0
			}

			depth--
			expectValue = false
			out = append(out, c)
			i++
		case isBlank(c):
			out = append(out, c)
			i++
		default:
			expectValue = false
			out = append(out, c)
			i++
		}
	}

	return out
}

// MaskRuleName strips control and invisible formatting runes from a rule comment name and
// masks any embedded URLs after scheme://host.
func MaskRuleName(name string) string {
	clean := strings.Map(func(r rune) rune {
		if unicode.IsControl(r) || unicode.Is(unicode.Cf, r) ||
			unicode.Is(unicode.Other_Default_Ignorable_Code_Point, r) ||
			unicode.Is(unicode.Variation_Selector, r) {
			return -1
		}

		return r
	}, name)

	return URLs(clean)
}

func maskLiteral(literal []byte, rule maskRule) []byte {
	var value string
	if err := json.Unmarshal(literal, &value); err != nil {
		return encodeString(Placeholder)
	}

	if value == "" {
		return literal
	}

	if rule == maskWhole {
		return encodeString(Placeholder)
	}

	masked, ok := URL(value)
	if !ok {
		return literal
	}

	return encodeString(masked)
}

func encodeString(value string) []byte {
	var buf bytes.Buffer

	enc := json.NewEncoder(&buf)
	enc.SetEscapeHTML(false)
	_ = enc.Encode(value)

	return bytes.TrimSuffix(buf.Bytes(), []byte("\n"))
}

func decodeString(literal []byte) string {
	var value string
	if err := json.Unmarshal(literal, &value); err != nil {
		return ""
	}

	return value
}

func stringEnd(data []byte, start int) int {
	for i := start + 1; i < len(data); i++ {
		switch data[i] {
		case '\\':
			i++
		case '"':
			return i + 1
		}
	}

	return len(data)
}

func commentEnd(data []byte, start int) int {
	if data[start+1] == '/' {
		if end := bytes.IndexByte(data[start:], '\n'); end >= 0 {
			return start + end
		}

		return len(data)
	}

	if end := bytes.Index(data[start+2:], []byte("*/")); end >= 0 {
		return start + 2 + end + 2
	}

	return len(data)
}

func skipBlank(data []byte, from int) int {
	for i := from; i < len(data); {
		switch {
		case isBlank(data[i]):
			i++
		case bytes.HasPrefix(data[i:], []byte("//")), bytes.HasPrefix(data[i:], []byte("/*")):
			i = commentEnd(data, i)
		default:
			return i
		}
	}

	return len(data)
}

func isBlank(c byte) bool {
	return c == ' ' || c == '\t' || c == '\n' || c == '\r'
}
