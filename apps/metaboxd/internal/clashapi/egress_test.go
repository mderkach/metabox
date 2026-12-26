package clashapi_test

import (
	"bytes"
	"encoding/json"
	"errors"
	"testing"

	"metabox/internal/clashapi"
)

func TestReadEgress(t *testing.T) {
	original := []byte(`{
		// Router config with JSONC comments and trailing commas
		"experimental": {
			"cache_file": {
				"enabled": true,
				"path": "state/cache.db",
			},
		},
		"route": {
			"default_mark": 100,
		},
		"outbounds": [
			{"type": "selector", "tag": "proxy"},
			{"type": "direct", "tag": "direct"},
			{"type": "block", "tag": "block"},
			{"type": "vless"},
		],
		"endpoints": [
			{"type": "wireguard", "tag": "wg-ep"},
		],
		"providers": [
			{
				"type": "inline",
				"tag": "inline-sub",
				"outbounds": [
					{"type": "trojan", "tag": "inline-node"},
					{"type": "trojan", "tag": "inline-node"},
					{"type": "trojan"},
					{"type": "block", "tag": "inline-block"},
				],
			},
			{
				"type": "inline",
				"outbounds": [
					{"type": "vless", "tag": "unnamed-provider-node"},
				],
			},
			{
				"type": "inline",
				"tag": "emoji-sub",
				"remove_emojis": true,
				"outbounds": [
					{"type": "trojan", "tag": "🇺🇸 US"},
				],
			},
			{
				"type": "remote",
				"tag": "remote-sub",
				"outbounds": [
					{"type": "trojan", "tag": "ignored-remote-inline"},
				],
			},
			{
				"type": "local",
				"tag": "local-sub",
			},
		],
	}`)
	before := bytes.Clone(original)

	got, err := clashapi.ReadEgress(original)
	if err != nil {
		t.Fatalf("ReadEgress: %v", err)
	}
	if !bytes.Equal(original, before) {
		t.Fatal("ReadEgress mutated input bytes")
	}

	if !got.CacheEnabled || got.CachePath != "state/cache.db" {
		t.Errorf("cache: got enabled=%v path=%q", got.CacheEnabled, got.CachePath)
	}
	if got.DefaultMark != 100 {
		t.Errorf("default_mark: got %d, want 100", got.DefaultMark)
	}

	for _, want := range []string{
		"proxy",
		"direct",
		"wg-ep",
		"inline-sub/inline-node",
		"inline-sub/inline-node #2",
		"inline-sub/2",
		"1/unnamed-provider-node",
		"emoji-sub/US",
		"remote-sub/hk-1",
		"local-sub/de-1",
	} {
		if !got.HasOutbound(want) {
			t.Errorf("HasOutbound(%q) = false, want true", want)
		}
	}
	for _, unwanted := range []string{
		"block",
		"inline-node",
		"inline-block",
		"inline-sub/inline-block",
		"inline-sub/missing",
		"ignored-remote-inline",
		"remote-sub",
		"remote-sub/",
		"local-sub",
		"unknown-sub/hk-1",
		"",
	} {
		if got.HasOutbound(unwanted) {
			t.Errorf("HasOutbound(%q) = true, want false", unwanted)
		}
	}
}

func TestReadEgressRejectsInvalidInputs(t *testing.T) {
	if _, err := clashapi.ReadEgress([]byte(`[]`)); !errors.Is(err, clashapi.ErrNotObject) {
		t.Errorf("array input: got %v, want ErrNotObject", err)
	}
	if _, err := clashapi.ReadEgress([]byte(`{"outbounds":`)); !errors.Is(err, clashapi.ErrNotJSON) {
		t.Errorf("broken JSON: got %v, want ErrNotJSON", err)
	}
}

func TestStageEgressRewritesStagedCopyWithoutMutatingOriginal(t *testing.T) {
	original := []byte(`{
		// Keep user comment in source
		"log": {
			"level": "info",
			"output": "stdout",
		},
		"inbounds": [
			{"type": "redirect", "tag": "redir-in", "listen_port": 5331},
		],
		"services": [
			{"type": "derp", "tag": "derp-svc"},
		],
		"experimental": {
			"clash_api": {"external_controller": "127.0.0.1:9090"},
			"cache_file": {
				"enabled": true,
				"store_subscriptions": true,
			},
		},
		"outbounds": [
			{"type": "selector", "tag": "proxy", "outbounds": ["node-a"]},
			{"type": "vless", "tag": "node-a", "server": "example.test", "server_port": 443},
		],
		"route": {
			/* comment-only mark check */
			"final": "proxy",
		},
	}`)
	before := bytes.Clone(original)

	staged, err := clashapi.StageEgress(original, "/tmp/stage-1/cache.db", 100)
	if err != nil {
		t.Fatalf("StageEgress with cache: %v", err)
	}
	if !bytes.Equal(original, before) {
		t.Fatal("StageEgress mutated original config bytes")
	}

	var parsed struct {
		Log struct {
			Level  string `json:"level"`
			Output string `json:"output"`
		} `json:"log"`
		Inbounds     []any `json:"inbounds"`
		Services     []any `json:"services"`
		Experimental struct {
			ClashAPI struct {
				ExternalController string `json:"external_controller"`
			} `json:"clash_api"`
			CacheFile struct {
				Enabled            bool   `json:"enabled"`
				Path               string `json:"path"`
				StoreSubscriptions bool   `json:"store_subscriptions"`
			} `json:"cache_file"`
		} `json:"experimental"`
		Route struct {
			DefaultMark uint32 `json:"default_mark"`
			Final       string `json:"final"`
		} `json:"route"`
	}

	proj, err := clashapi.ReadEgress(staged)
	if err != nil {
		t.Fatalf("ReadEgress on staged bytes: %v", err)
	}
	if proj.CachePath != "/tmp/stage-1/cache.db" || !proj.CacheEnabled || proj.DefaultMark != 100 {
		t.Fatalf("staged projection mismatch: %+v", proj)
	}

	clean := []byte(`{
		"log": {"level": "info", "output": "stdout"},
		"inbounds": [{"type": "redirect", "listen_port": 5331}],
		"services": [{"type": "derp"}],
		"experimental": {
			"clash_api": {"external_controller": "127.0.0.1:9090"},
			"cache_file": {"enabled": true, "store_subscriptions": true}
		},
		"outbounds": [{"type": "direct", "tag": "direct"}]
	}`)
	stagedClean, err := clashapi.StageEgress(clean, "/tmp/stage-2/cache.db", 105)
	if err != nil {
		t.Fatalf("StageEgress clean: %v", err)
	}
	if err := json.Unmarshal(stagedClean, &parsed); err != nil {
		t.Fatalf("staged clean JSON invalid: %v\n%s", err, stagedClean)
	}
	if len(parsed.Inbounds) != 0 || len(parsed.Services) != 0 {
		t.Errorf("inbounds=%d services=%d, want 0 and 0", len(parsed.Inbounds), len(parsed.Services))
	}
	if parsed.Log.Output != "stderr" || parsed.Log.Level != "info" {
		t.Errorf("log: %+v", parsed.Log)
	}
	if !parsed.Experimental.CacheFile.Enabled || parsed.Experimental.CacheFile.Path != "/tmp/stage-2/cache.db" || !parsed.Experimental.CacheFile.StoreSubscriptions {
		t.Errorf("cache_file: %+v", parsed.Experimental.CacheFile)
	}
	if parsed.Experimental.ClashAPI.ExternalController != "127.0.0.1:9090" {
		t.Errorf("clash_api lost: %+v", parsed.Experimental.ClashAPI)
	}
	if parsed.Route.DefaultMark != 105 {
		t.Errorf("route.default_mark: got %d, want 105", parsed.Route.DefaultMark)
	}

	withExistingMark := []byte(`{
		"experimental": {"cache_file": {"enabled": true, "path": "cache.db"}},
		"route": {"default_mark": 42},
		"outbounds": [{"type": "direct", "tag": "direct"}]
	}`)
	noCacheStaged, err := clashapi.StageEgress(withExistingMark, "", 100)
	if err != nil {
		t.Fatalf("StageEgress without cache file: %v", err)
	}
	var parsedNoCache struct {
		Experimental struct {
			CacheFile struct {
				Enabled bool `json:"enabled"`
			} `json:"cache_file"`
		} `json:"experimental"`
		Route struct {
			DefaultMark uint32 `json:"default_mark"`
		} `json:"route"`
	}
	if err := json.Unmarshal(noCacheStaged, &parsedNoCache); err != nil {
		t.Fatalf("unmarshal noCacheStaged: %v", err)
	}
	if parsedNoCache.Experimental.CacheFile.Enabled {
		t.Error("expected experimental.cache_file.enabled to be false when cachePath is empty")
	}
	if parsedNoCache.Route.DefaultMark != 42 {
		t.Errorf("existing route.default_mark overwritten: got %d, want 42", parsedNoCache.Route.DefaultMark)
	}
}
