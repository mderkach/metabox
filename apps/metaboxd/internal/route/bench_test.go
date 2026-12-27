package route

import (
	"context"
	"fmt"
	"strings"
	"testing"
	"time"

	"metabox/internal/history"
)

func realisticConnectionsBody(count int) string {
	var sb strings.Builder
	sb.WriteString(`{"uploadTotal":15000000,"downloadTotal":85000000,"memory":24000000,"connections":[`)
	for i := range count {
		if i > 0 {
			sb.WriteByte(',')
		}
		fmt.Fprintf(&sb, `{"id":"0193a8b2-7c4d-7000-8000-%012d","chains":["sub/node-%02d","auto-eu","proxy"],"rule":"rule_set=google-ip => route(proxy)","upload":%d,"download":%d,"start":"2026-11-22T12:00:00Z","metadata":{"network":"tcp","sourceIP":"192.168.1.%d","destinationIP":"142.250.74.%d","destinationPort":"443","host":"video-%d.googlevideo.com"}}`,
			i, i%32, 1024+i*10, 8192+i*50, (i%200)+10, (i%250)+1, i%64)
	}
	sb.WriteString(`]}`)
	return sb.String()
}

// BenchmarkCounterObserveWithVolumes5000 measures a full steady-state 1 Hz tick of Counter.observe
// with 5000 realistic Clash connections, rule hit tracking, connection count history and per-outbound Volume accounting.
func BenchmarkCounterObserveWithVolumes5000(b *testing.B) {
	var proxies strings.Builder
	proxies.WriteString(`{"proxies":{"direct":{"type":"Direct"},"proxy":{"type":"Selector"},"auto-eu":{"type":"URLTest"}`)
	for i := range 32 {
		fmt.Fprintf(&proxies, `,"sub/node-%02d":{"type":"VLESS"}`, i)
	}
	proxies.WriteString(`}}`)

	body := realisticConnectionsBody(5000)
	source := &fakeSource{bodies: map[string]string{
		"/rules":       rulesBody,
		"/proxies":     proxies.String(),
		"/connections": body,
	}}
	var volume history.Volume
	var sizes history.Connections
	tags := map[string]struct{}{"direct": {}, "proxy": {}, "auto-eu": {}}
	counter := NewCounter(source, discardLogger(), CounterOptions{
		Interval: time.Second,
		Sizes:    &sizes,
		Volumes:  &volume,
		TrafficConfig: func(context.Context) (string, map[string]struct{}, error) {
			return "rev-1", tags, nil
		},
	})

	if err := counter.observe(b.Context()); err != nil {
		b.Fatal(err)
	}

	b.ReportAllocs()
	b.SetBytes(int64(len(body)))

	for b.Loop() {
		if err := counter.observe(b.Context()); err != nil {
			b.Fatal(err)
		}
	}
}
