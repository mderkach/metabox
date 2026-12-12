package clashapi_test

import (
	"errors"
	"strings"
	"testing"

	"metabox/internal/clashapi"
)

func TestCheckCacheTags(t *testing.T) {
	for _, tt := range []struct {
		name   string
		config string
		want   *clashapi.CacheTagConflictError
	}{
		{
			name: "remote provider and remote rule set in JSONC",
			config: `{
				// Shared cache key
				"providers": [{"type":"remote","tag":"shared","url":"https://secret.example/sub?token=abc"},],
				"route":{"rule_set":[{"type":"remote","tag":"shared","url":"https://secret.example/rs.srs"},],},
			}`,
			want: &clashapi.CacheTagConflictError{
				Tag:    "shared",
				First:  clashapi.CacheWriterProvider,
				Second: clashapi.CacheWriterRuleSet,
			},
		},
		{
			name:   "remote provider and warp endpoint",
			config: `{"providers":[{"type":"remote","tag":"shared"}],"endpoints":[{"type":"warp","tag":"shared"}]}`,
			want: &clashapi.CacheTagConflictError{
				Tag:    "shared",
				First:  clashapi.CacheWriterProvider,
				Second: clashapi.CacheWriterWARPEndpoint,
			},
		},
		{
			name:   "remote provider and masque outbound",
			config: `{"providers":[{"type":"remote","tag":"shared"}],"outbounds":[{"type":"masque","tag":"shared","private_key":"secret-key"}]}`,
			want: &clashapi.CacheTagConflictError{
				Tag:    "shared",
				First:  clashapi.CacheWriterProvider,
				Second: clashapi.CacheWriterMASQUEOutbound,
			},
		},
		{
			name:   "remote rule set and warp endpoint without providers",
			config: `{"route":{"rule_set":[{"type":"remote","tag":"cf"}]},"endpoints":[{"type":"warp","tag":"cf"}]}`,
			want: &clashapi.CacheTagConflictError{
				Tag:    "cf",
				First:  clashapi.CacheWriterRuleSet,
				Second: clashapi.CacheWriterWARPEndpoint,
			},
		},
		{
			name:   "remote rule set listable tag array and masque outbound",
			config: `{"route":{"rule_set":[{"type":"remote","tag":["geo","cf"]}]},"outbounds":[{"type":"masque","tag":"cf"}]}`,
			want: &clashapi.CacheTagConflictError{
				Tag:    "cf",
				First:  clashapi.CacheWriterRuleSet,
				Second: clashapi.CacheWriterMASQUEOutbound,
			},
		},
		{
			name:   "warp endpoint and masque outbound",
			config: `{"endpoints":[{"type":"warp","tag":"cf"}],"outbounds":[{"type":"masque","tag":"cf"}]}`,
			want: &clashapi.CacheTagConflictError{
				Tag:    "cf",
				First:  clashapi.CacheWriterWARPEndpoint,
				Second: clashapi.CacheWriterMASQUEOutbound,
			},
		},
		{
			name:   "implicit provider position tag collides with remote rule set",
			config: `{"providers":[{"type":"local","tag":"first"},{"type":"remote"}],"route":{"rule_set":[{"type":"remote","tag":"1"}]}}`,
			want: &clashapi.CacheTagConflictError{
				Tag:    "1",
				First:  clashapi.CacheWriterProvider,
				Second: clashapi.CacheWriterRuleSet,
			},
		},
		{
			name:   "implicit warp endpoint position tag collides with remote provider",
			config: `{"providers":[{"type":"remote","tag":"1"}],"endpoints":[{"type":"wireguard","tag":"wg"},{"type":"warp","tag":""}]}`,
			want: &clashapi.CacheTagConflictError{
				Tag:    "1",
				First:  clashapi.CacheWriterProvider,
				Second: clashapi.CacheWriterWARPEndpoint,
			},
		},
		{
			name:   "implicit masque outbound position tag collides with remote rule set",
			config: `{"route":{"rule_set":[{"type":"remote","tag":"1"}]},"outbounds":[{"type":"direct","tag":"direct"},{"type":"masque"}]}`,
			want: &clashapi.CacheTagConflictError{
				Tag:    "1",
				First:  clashapi.CacheWriterRuleSet,
				Second: clashapi.CacheWriterMASQUEOutbound,
			},
		},
		{
			name:   "collision still rejected when cache_file is disabled",
			config: `{"experimental":{"cache_file":{"enabled":false}},"route":{"rule_set":[{"type":"remote","tag":"cf"}]},"endpoints":[{"type":"warp","tag":"cf"}]}`,
			want: &clashapi.CacheTagConflictError{
				Tag:    "cf",
				First:  clashapi.CacheWriterRuleSet,
				Second: clashapi.CacheWriterWARPEndpoint,
			},
		},
		{
			name:   "malformed sibling element does not hide valid collision",
			config: `{"providers":[123,{"type":"remote","tag":"shared"}],"route":{"rule_set":["bad",{"type":"remote","tag":"shared"}]}}`,
			want: &clashapi.CacheTagConflictError{
				Tag:    "shared",
				First:  clashapi.CacheWriterProvider,
				Second: clashapi.CacheWriterRuleSet,
			},
		},
		{
			name:   "malformed sibling section does not hide valid collision",
			config: `{"providers":{},"route":{"rule_set":[{"type":"remote","tag":"cf"}]},"endpoints":[{"type":"warp","tag":"cf"}]}`,
			want: &clashapi.CacheTagConflictError{
				Tag:    "cf",
				First:  clashapi.CacheWriterRuleSet,
				Second: clashapi.CacheWriterWARPEndpoint,
			},
		},
		{
			name:   "same URL with distinct tags is allowed",
			config: `{"providers":[{"type":"remote","tag":"first","url":"https://example.test/sub"},{"type":"remote","tag":"second","url":"https://example.test/sub"}]}`,
		},
		{
			name: "non-remote rule sets, non-remote providers, non-warp endpoints, non-masque outbounds and case-distinct tags are allowed",
			config: `{
				"providers": [
					{"type":"remote","tag":"shared"},
					{"type":"local","tag":"shared"},
					{"type":"inline","tag":"shared"}
				],
				"route": {
					"rule_set": [
						{"type":"local","tag":"shared"},
						{"type":"inline","tag":"shared"},
						{"tag":"shared"}
					]
				},
				"endpoints": [
					{"type":"wireguard","tag":"shared"},
					{"type":"warp","tag":"Shared"}
				],
				"outbounds": [
					{"type":"vless","tag":"shared"},
					{"type":"masque","tag":"SHARED"}
				]
			}`,
		},
		{
			name:   "malformed section without other conflicts is left to the core",
			config: `{"providers":{},"route":{"rule_set":[{"type":"remote","tag":"1"}]}}`,
		},
	} {
		t.Run(tt.name, func(t *testing.T) {
			err := clashapi.CheckCacheTags([]byte(tt.config))
			if tt.want == nil {
				if err != nil {
					t.Fatalf("got %v, want no conflict", err)
				}

				return
			}

			got, ok := errors.AsType[*clashapi.CacheTagConflictError](err)
			if !ok {
				t.Fatalf("got %v, want *CacheTagConflictError", err)
			}
			if *got != *tt.want {
				t.Fatalf("got %+v, want %+v", *got, *tt.want)
			}
			if strings.Contains(got.Error(), "secret") || strings.Contains(got.Error(), "https://") {
				t.Errorf("conflict error exposed credential or URL: %q", got.Error())
			}
		})
	}
}
