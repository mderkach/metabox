package clashapi

import (
	"context"
	"encoding/json"
	"fmt"
	"strings"
	"testing"
)

func buildBenchConfig500Rules() []byte {
	var sb strings.Builder
	sb.WriteString("{\n  // Router configuration with comments and 500 rules\n")
	sb.WriteString(`  "log": {"level": "info"},` + "\n")
	sb.WriteString(`  "experimental": {"clash_api": {"external_controller": "127.0.0.1:9090", "secret": "s3cr3t"}, "cache_file": {"enabled": true}},` + "\n")
	sb.WriteString(`  "outbounds": [` + "\n")
	for i := range 32 {
		fmt.Fprintf(&sb, `    {"type": "vless", "tag": "node-%02d", "server": "198.51.100.%d", "server_port": 443},`+"\n", i, (i%250)+1)
	}
	sb.WriteString(`    {"type": "direct", "tag": "direct"}` + "\n  ],\n")
	sb.WriteString(`  "route": {"rules": [` + "\n")
	for i := range 500 {
		comma := ","
		if i == 499 {
			comma = ""
		}
		fmt.Fprintf(&sb, "    // Rule %03d\n", i)
		fmt.Fprintf(&sb, `    {"domain_suffix": ["service-%03d.example.org", "cdn-%03d.example.net"], "rule_set": ["geosite-%02d"], "outbound": "node-%02d"}%s`+"\n",
			i, i, i%12, i%32, comma)
	}
	sb.WriteString("  ]}\n}\n")
	return []byte(sb.String())
}

func buildBenchProxiesPayload(servers, groups int) json.RawMessage {
	var sb strings.Builder
	sb.WriteString(`{"proxies":{`)
	allNames := make([]string, 0, servers)
	for i := range servers {
		allNames = append(allNames, fmt.Sprintf(`"sub-provider/node-%04d"`, i))
	}
	allList := "[" + strings.Join(allNames, ",") + "]"

	for g := range groups {
		if g > 0 {
			sb.WriteByte(',')
		}
		fmt.Fprintf(&sb, `"group-%02d":{"type":"URLTest","name":"group-%02d","now":"sub-provider/node-0000","all":%s,"history":[{"time":"2026-11-22T12:00:00Z","delay":115}]}`,
			g, g, allList)
	}
	for i := range servers {
		sb.WriteByte(',')
		if i%4 == 0 {
			fmt.Fprintf(&sb, `"sub-provider/node-%04d":{"type":"VLESS","name":"sub-provider/node-%04d","udp":true,"history":[{"time":"2026-11-22T12:00:00Z","delay":%d}]}`,
				i, i, 80+(i%120))
		} else {
			fmt.Fprintf(&sb, `"sub-provider/node-%04d":{"type":"VLESS","name":"sub-provider/node-%04d","udp":true,"history":[]}`,
				i, i)
		}
	}
	sb.WriteString("}}")
	return json.RawMessage(sb.String())
}

type staticLatencySource struct {
	raw json.RawMessage
}

func (s staticLatencySource) Snapshot(context.Context, string) (json.RawMessage, error) {
	return s.raw, nil
}

// BenchmarkConfigResolver500Rules measures per-request config masking and controller extraction
// on a 500-rule JSONC document through OutboundTags and ConfigResolver.
func BenchmarkConfigResolver500Rules(b *testing.B) {
	cfg := buildBenchConfig500Rules()
	read := func(context.Context) ([]byte, error) {
		out := make([]byte, len(cfg))
		copy(out, cfg)
		return out, nil
	}
	tags := NewOutboundTags(read)
	resolve := tags.Resolve

	b.ReportAllocs()
	b.SetBytes(int64(len(cfg)))

	for b.Loop() {
		settings, err := resolve(b.Context())
		if err != nil || settings.Address == "" {
			b.Fatalf("resolve = %+v, %v", settings, err)
		}
	}
}

// BenchmarkReadLatency4096 measures passive latency snapshot decoding with 4096 servers and 10 groups.
func BenchmarkReadLatency4096(b *testing.B) {
	src := staticLatencySource{raw: buildBenchProxiesPayload(4096, 10)}

	b.ReportAllocs()
	b.SetBytes(int64(len(src.raw)))

	for b.Loop() {
		readings, err := ReadLatency(b.Context(), src)
		if err != nil || len(readings) != 4096 {
			b.Fatalf("ReadLatency = %d, %v", len(readings), err)
		}
	}
}
