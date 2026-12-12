package clashapi

import (
	"encoding/json"
	"fmt"
	"strconv"
)

// CacheWriterKind identifies a configuration registry that reads and writes the
// shared rule_set cache bucket under a bare tag key.
type CacheWriterKind string

// Shared cache writer kinds stored in the rule_set cache bucket.
const (
	CacheWriterProvider       CacheWriterKind = "provider"
	CacheWriterRuleSet        CacheWriterKind = "rule_set"
	CacheWriterWARPEndpoint   CacheWriterKind = "warp_endpoint"
	CacheWriterMASQUEOutbound CacheWriterKind = "masque_outbound"
)

// CacheTagConflictError reports two shared cache writers resolving to the same effective tag.
type CacheTagConflictError struct {
	Tag    string
	First  CacheWriterKind
	Second CacheWriterKind
}

func (e *CacheTagConflictError) Error() string {
	return fmt.Sprintf("shared cache tag %q conflicts between %s and %s", e.Tag, e.First, e.Second)
}

type typedEntry struct {
	Type string `json:"type"`
	Tag  string `json:"tag"`
}

func (e typedEntry) effectiveTag(index int) string {
	if e.Tag == "" {
		return strconv.Itoa(index)
	}

	return e.Tag
}

type ruleSetEntry struct {
	Type string          `json:"type"`
	Tag  json.RawMessage `json:"tag"`
}

// CheckCacheTags checks only the shared rule_set cache bucket keys across remote
// providers, remote rule sets, WARP endpoints, and MASQUE outbounds. Malformed
// sections and elements are skipped for the core's normal config check.
func CheckCacheTags(data []byte) error {
	var top struct {
		Providers json.RawMessage `json:"providers"`
		Endpoints json.RawMessage `json:"endpoints"`
		Outbounds json.RawMessage `json:"outbounds"`
		Route     json.RawMessage `json:"route"`
	}

	if err := json.Unmarshal(mask(data), &top); err != nil {
		return nil
	}

	occupied := make(map[string]CacheWriterKind)
	claim := func(tag string, kind CacheWriterKind) error {
		if first, exists := occupied[tag]; exists {
			return &CacheTagConflictError{
				Tag:    tag,
				First:  first,
				Second: kind,
			}
		}
		occupied[tag] = kind

		return nil
	}

	if err := scanIndexedWriters(top.Providers, "remote", CacheWriterProvider, claim); err != nil {
		return err
	}
	if err := scanRemoteRuleSets(top.Route, claim); err != nil {
		return err
	}
	if err := scanIndexedWriters(top.Endpoints, "warp", CacheWriterWARPEndpoint, claim); err != nil {
		return err
	}
	if err := scanIndexedWriters(top.Outbounds, "masque", CacheWriterMASQUEOutbound, claim); err != nil {
		return err
	}

	return nil
}

func scanIndexedWriters(raw json.RawMessage, wantType string, kind CacheWriterKind, claim func(string, CacheWriterKind) error) error {
	if len(raw) == 0 {
		return nil
	}

	var items []json.RawMessage
	if err := json.Unmarshal(raw, &items); err != nil {
		return nil
	}

	for index, item := range items {
		var entry typedEntry
		if err := json.Unmarshal(item, &entry); err != nil || entry.Type != wantType {
			continue
		}
		if err := claim(entry.effectiveTag(index), kind); err != nil {
			return err
		}
	}

	return nil
}

func scanRemoteRuleSets(rawRoute json.RawMessage, claim func(string, CacheWriterKind) error) error {
	if len(rawRoute) == 0 {
		return nil
	}

	var route struct {
		RuleSets json.RawMessage `json:"rule_set"`
	}
	if err := json.Unmarshal(rawRoute, &route); err != nil || len(route.RuleSets) == 0 {
		return nil
	}

	var items []json.RawMessage
	if err := json.Unmarshal(route.RuleSets, &items); err != nil {
		return nil
	}

	for _, item := range items {
		var entry ruleSetEntry
		if err := json.Unmarshal(item, &entry); err != nil || entry.Type != "remote" {
			continue
		}
		for _, tag := range decodeListableTags(entry.Tag) {
			if err := claim(tag, CacheWriterRuleSet); err != nil {
				return err
			}
		}
	}

	return nil
}

func decodeListableTags(raw json.RawMessage) []string {
	if len(raw) == 0 {
		return nil
	}

	var single string
	if err := json.Unmarshal(raw, &single); err == nil {
		if single == "" {
			return nil
		}

		return []string{single}
	}

	var list []json.RawMessage
	if err := json.Unmarshal(raw, &list); err != nil {
		return nil
	}

	tags := make([]string, 0, len(list))
	for _, elem := range list {
		var tag string
		if err := json.Unmarshal(elem, &tag); err == nil && tag != "" {
			tags = append(tags, tag)
		}
	}

	return tags
}
