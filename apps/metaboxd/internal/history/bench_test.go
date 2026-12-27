package history_test

import (
	"fmt"
	"runtime"
	"testing"
	"time"

	"metabox/internal/history"
)

// BenchmarkVolumeObserveTraffic5000Steady measures the per-second volume split on 5000 live connections.
func BenchmarkVolumeObserveTraffic5000Steady(b *testing.B) {
	const count = 5000
	flows := make([]history.Flow, count)
	for i := range count {
		kind := history.KindProxy
		outbound := fmt.Sprintf("group-%02d", i%8)
		server := fmt.Sprintf("sub/node-%03d", i%128)
		if i%5 == 0 {
			kind = history.KindDirect
			outbound = "direct"
			server = ""
		}
		flows[i] = history.Flow{
			ID:       fmt.Sprintf("conn-%05d", i),
			Kind:     kind,
			Bytes:    int64(10_000 + i*100),
			Outbound: outbound,
			Server:   server,
			Final:    i%7 == 0,
		}
	}

	var volume history.Volume
	var total int64 = 50_000_000
	volume.Observe(total, flows)

	b.ReportAllocs()

	var step int64
	for b.Loop() {
		step++
		total += 1_500_000
		for i := range 64 {
			flows[(int(step)*64+i)%count].Bytes += 16_384
		}
		volume.Observe(total, flows)
	}
}

// BenchmarkLatencyObserveAndSnapshotMaxServers measures Observe and Snapshot across MaxLatencyServers populated entries.
func BenchmarkLatencyObserveAndSnapshotMaxServers(b *testing.B) {
	at := time.Date(2026, 11, 22, 12, 0, 0, 0, time.UTC)
	latency := history.NewLatency()
	latency.SetEpoch("core-1")

	tags := make([]string, history.MaxLatencyServers)
	samples := make(map[string]*history.LatencySample, history.MaxLatencyServers)
	for i := range history.MaxLatencyServers {
		tag := fmt.Sprintf("provider/server-%04d", i)
		tags[i] = tag
		samples[tag] = &history.LatencySample{At: at, DelayMS: 50 + (i % 200)}
	}

	for hour := range 25 {
		seen := at.Add(time.Duration(hour) * time.Hour)
		for _, tag := range tags {
			samples[tag].At = seen
		}
		latency.Observe("core-1", seen, samples)
	}

	runtime.GC()
	var mem runtime.MemStats
	runtime.ReadMemStats(&mem)

	now := at.Add(25 * time.Hour)
	b.ReportAllocs()
	for b.Loop() {
		now = now.Add(time.Minute)
		samples[tags[0]].At = now
		latency.Observe("core-1", now, samples)
	}
	b.ReportMetric(float64(mem.HeapAlloc)/(1<<20), "retained-MiB")
}
