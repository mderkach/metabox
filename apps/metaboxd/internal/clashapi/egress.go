package clashapi

import (
	"encoding/json"
	"errors"
	"fmt"
	"math"
	"slices"
	"strconv"
)

// Egress projects the fields needed before launching a short-lived core helper
// to dial an outbound connection.
type Egress struct {
	CacheEnabled bool
	// CachePath is experimental.cache_file.path relative to the service working
	// directory, or "cache.db" when unset.
	CachePath   string
	DefaultMark uint32
	// Outbounds holds the dialable configured outbound and endpoint tags.
	Outbounds map[string]struct{}
}

// ReadEgress projects dialable outbound tags, cache file settings and route.default_mark
// without altering the original bytes.
func ReadEgress(data []byte) (Egress, error) {
	parsed := mask(data)
	if _, err := objectStart(parsed); err != nil {
		return Egress{}, err
	}

	type tagged struct {
		Type string `json:"type"`
		Tag  string `json:"tag"`
	}
	var cfg struct {
		Experimental struct {
			CacheFile struct {
				Enabled bool   `json:"enabled"`
				Path    string `json:"path"`
			} `json:"cache_file"`
		} `json:"experimental"`
		Route struct {
			DefaultMark int64 `json:"default_mark"`
		} `json:"route"`
		Outbounds []tagged `json:"outbounds"`
		Endpoints []tagged `json:"endpoints"`
		Providers []struct {
			Type      string   `json:"type"`
			Outbounds []tagged `json:"outbounds"`
		} `json:"providers"`
	}

	if err := json.Unmarshal(parsed, &cfg); err != nil {
		return Egress{}, fmt.Errorf("read egress options: %w", ErrNotJSON)
	}

	cachePath := cfg.Experimental.CacheFile.Path
	if cachePath == "" {
		cachePath = "cache.db"
	}

	var defaultMark uint32
	if cfg.Route.DefaultMark > 0 && cfg.Route.DefaultMark <= math.MaxUint32 {
		defaultMark = uint32(cfg.Route.DefaultMark)
	}

	outbounds := make(map[string]struct{}, len(cfg.Outbounds)+len(cfg.Endpoints))
	add := func(items []tagged, skipBlock bool) {
		for _, item := range items {
			if item.Tag == "" {
				continue
			}
			if skipBlock && item.Type == "block" {
				continue
			}
			outbounds[item.Tag] = struct{}{}
		}
	}
	add(cfg.Outbounds, true)
	add(cfg.Endpoints, false)
	for _, provider := range cfg.Providers {
		if provider.Type == "inline" {
			add(provider.Outbounds, true)
		}
	}

	return Egress{
		CacheEnabled: cfg.Experimental.CacheFile.Enabled,
		CachePath:    cachePath,
		DefaultMark:  defaultMark,
		Outbounds:    outbounds,
	}, nil
}

// StageEgress builds a private temporary config copy for `tools connect` by byte edits:
// it clears inbounds and services, directs core logs to stderr so stdout carries only
// the dialed stream, points experimental.cache_file at cachePath (or disables it when
// cachePath is empty), and sets route.default_mark when defaultMark is non-zero and the
// config defines none. The input slice is never modified.
func StageEgress(data []byte, cachePath string, defaultMark uint32) ([]byte, error) {
	proj, err := ReadEgress(data)
	if err != nil {
		return nil, err
	}

	out := slices.Clone(data)

	for _, key := range []string{"inbounds", "services"} {
		out, err = replaceExistingTopMember(out, key, "[]")
		if err != nil {
			return nil, err
		}
	}

	if hasTopObject(out, "log") {
		out, err = upsertObjectMember(out, []string{"log"}, "output", `"stderr"`)
		if err != nil {
			return nil, err
		}
	}

	if cachePath != "" {
		out, err = ensureCachePath(out, cachePath)
		if err != nil {
			return nil, err
		}
	} else if hasNestedObject(out, "experimental", "cache_file") {
		out, err = upsertObjectMember(out, []string{"experimental", "cache_file"}, "enabled", "false")
		if err != nil {
			return nil, err
		}
	}

	if defaultMark > 0 && proj.DefaultMark == 0 {
		markText := strconv.FormatUint(uint64(defaultMark), 10)
		if hasTopMember(out, "route") {
			out, err = upsertObjectMember(out, []string{"route"}, "default_mark", markText)
		} else {
			out, err = upsertObjectMember(out, nil, "route", fmt.Sprintf(`{"default_mark":%s}`, markText))
		}
		if err != nil {
			return nil, err
		}
	}

	return out, nil
}

func replaceExistingTopMember(data []byte, key, rawValue string) ([]byte, error) {
	parsed := mask(data)
	top, err := objectStart(parsed)
	if err != nil {
		return nil, err
	}

	member, ok, err := findMember(parsed, top, key)
	if err != nil || !ok {
		return data, err
	}

	return replaceSpan(data, member, rawValue), nil
}

func hasTopMember(data []byte, key string) bool {
	parsed := mask(data)
	top, err := objectStart(parsed)
	if err != nil {
		return false
	}

	_, ok, err := findMember(parsed, top, key)

	return err == nil && ok
}

func hasTopObject(data []byte, key string) bool {
	parsed := mask(data)
	top, err := objectStart(parsed)
	if err != nil {
		return false
	}

	member, ok, err := findMember(parsed, top, key)
	if err != nil || !ok {
		return false
	}

	_, objErr := objectStart(parsed[member.start:member.end])

	return objErr == nil
}

func hasNestedObject(data []byte, outerKey, innerKey string) bool {
	parsed := mask(data)
	top, err := objectStart(parsed)
	if err != nil {
		return false
	}

	outer, ok, err := findMember(parsed, top, outerKey)
	if err != nil || !ok {
		return false
	}

	inner, ok, err := findMember(parsed, outer.start, innerKey)
	if err != nil || !ok {
		return false
	}

	_, objErr := objectStart(parsed[inner.start:inner.end])

	return objErr == nil
}

func ensureCachePath(data []byte, cachePath string) ([]byte, error) {
	quoted := strconv.Quote(cachePath)
	if !hasTopMember(data, "experimental") {
		return upsertObjectMember(data, nil, "experimental",
			fmt.Sprintf(`{"cache_file":{"enabled":true,"path":%s}}`, quoted))
	}
	if !hasNestedObject(data, "experimental", "cache_file") {
		return upsertObjectMember(data, []string{"experimental"}, "cache_file",
			fmt.Sprintf(`{"enabled":true,"path":%s}`, quoted))
	}

	out, err := upsertObjectMember(data, []string{"experimental", "cache_file"}, "enabled", "true")
	if err != nil {
		return nil, err
	}

	return upsertObjectMember(out, []string{"experimental", "cache_file"}, "path", quoted)
}

func upsertObjectMember(data []byte, path []string, key, rawValue string) ([]byte, error) {
	parsed := mask(data)
	objStart, err := objectStart(parsed)
	if err != nil {
		return nil, err
	}

	for _, step := range path {
		member, ok, err := findMember(parsed, objStart, step)
		if errors.Is(err, errNotObject) {
			return nil, fmt.Errorf("%s: %w", step, err)
		}
		if err != nil {
			return nil, err
		}
		if !ok {
			return nil, fmt.Errorf("missing object %s", step)
		}
		if _, err := objectStart(parsed[member.start:member.end]); err != nil {
			return nil, fmt.Errorf("%s: %w", step, errNotObject)
		}
		objStart = member.start
	}

	existing, ok, err := findMember(parsed, objStart, key)
	if errors.Is(err, errNotObject) {
		return nil, fmt.Errorf("%s: %w", key, err)
	}
	if err != nil {
		return nil, err
	}
	if ok {
		return replaceSpan(data, existing, rawValue), nil
	}

	entry := fmt.Sprintf(`%q:%s`, key, rawValue)

	return insertParsedMember(data, parsed, objStart, entry), nil
}

// insertParsedMember checks emptiness on the comment-masked slice so an object
// holding only comments does not get a stray trailing comma.
func insertParsedMember(data, parsed []byte, objStart int, text string) []byte {
	at := objStart + 1
	indent := indentAfterBrace(data, objStart)

	out := make([]byte, 0, len(data)+len(indent)+len(text)+1)
	out = append(out, data[:at]...)
	out = append(out, indent...)
	out = append(out, text...)
	if !objectIsEmpty(parsed, objStart) {
		out = append(out, ',')
	}

	return append(out, data[at:]...)
}
