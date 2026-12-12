package redaction

import "testing"

func TestMaskConfig(t *testing.T) {
	isSecret := func(key string) bool {
		switch key {
		case "password", "private_key", "secret", "token", "psk", "uuid", "key":
			return true
		default:
			return false
		}
	}

	tests := []struct {
		name string
		in   string
		want string
	}{
		{"whole secret", `{"password": "p1"}`, `{"password": "••••••"}`},
		{"nested secret", `{"a": [{"private_key": "k"}]}`, `{"a": [{"private_key": "••••••"}]}`},
		{"empty secret stays", `{"secret": ""}`, `{"secret": ""}`},
		{"non-string secret stays", `{"token": 5}`, `{"token": 5}`},
		{"array under secret key", `{"private_key": ["-----BEGIN-----", "k"], "tag": "t"}`, `{"private_key": ["••••••", "••••••"], "tag": "t"}`},
		{"object under secret key", `{"password": {"a": ["x"], "b": "y"}, "c": "z"}`, `{"password": {"a": ["••••••"], "b": "••••••"}, "c": "z"}`},
		{"secret key in another case", `{"Password": "p1", "PSK": "k"}`, `{"Password": "••••••", "PSK": "••••••"}`},
		{"url list hidden after host", `{"url": ["https://h.example/sub?k=1"]}`, `{"url": ["https://h.example/••••••"]}`},
		{"download url credentials hidden", `{"download_url": "https://u:p@h.example/list.srs?token=1"}`, `{"download_url": "https://h.example/••••••"}`},
		{"bare host url stays", `{"download_url": "https://h.example/"}`, `{"download_url": "https://h.example/"}`},
		{"line comment dropped", "{\"a\": 1 // \"password\": \"x\"\n}", "{\"a\": 1 \n}"},
		{"block comment dropped", `{/* secret */"a": 1}`, `{ "a": 1}`},
		{"comment between key and value", `{"secret" /* c */ : "s"}`, `{"secret"   : "••••••"}`},
		{"escaped quote in value", `{"password": "a\"b", "x": "y"}`, `{"password": "••••••", "x": "y"}`},
	}

	for _, tt := range tests {
		t.Run(tt.name, func(t *testing.T) {
			if got := string(MaskConfig([]byte(tt.in), isSecret)); got != tt.want {
				t.Errorf("MaskConfig(%s) = %s, want %s", tt.in, got, tt.want)
			}
		})
	}
}

func TestMaskRuleName(t *testing.T) {
	tests := []struct {
		name string
		in   string
		want string
	}{
		{"plain", "Work sites", "Work sites"},
		{"url in rule name", "List https://sub.example/secret?token=abc", "List https://sub.example/••••••"},
		{"control and bidi stripped", "Rule\u202e\n\x00name", "Rulename"},
	}

	for _, tt := range tests {
		t.Run(tt.name, func(t *testing.T) {
			if got := MaskRuleName(tt.in); got != tt.want {
				t.Errorf("MaskRuleName(%q) = %q, want %q", tt.in, got, tt.want)
			}
		})
	}
}
