package logs

import (
	"fmt"
	"io"
	"log/slog"
	"os"
	"path/filepath"
	"strings"
	"testing"
)

func buildBenchLogreadBatch(lines int) []string {
	batch := make([]string, lines)
	for i := range lines {
		switch {
		case i%100 == 0:
			batch[i] = fmt.Sprintf("Fri Oct  9 05:38:%02d 2026 daemon.err sing-box[1042]: +0300 2026-10-09 05:38:%02d \x1b[37mDEBUG\x1b[0m [\x1b[38;5;112m%d\x1b[0m 2ms] router: connection closed: rejected", i%60, i%60, 1000+i)
		case i%100 == 50:
			batch[i] = fmt.Sprintf("Fri Oct  9 05:38:%02d 2026 daemon.err sing-box[1042]: +0300 2026-10-09 05:38:%02d \x1b[36mINFO\x1b[0m [\x1b[38;5;112m%d\x1b[0m 1ms] outbound/block[ads]: blocked connection to tracker-%d.example.org:443", i%60, i%60, 1000+i, i)
		case i%2 == 0:
			batch[i] = fmt.Sprintf("Fri Oct  9 05:38:%02d 2026 daemon.err sing-box[1042]: +0300 2026-10-09 05:38:%02d \x1b[36mINFO\x1b[0m [\x1b[38;5;112m%d\x1b[0m 14ms] outbound/vless[nl-edge]: outbound connection to cdn-%d.example.com:443", i%60, i%60, 1000+i, i)
		default:
			batch[i] = fmt.Sprintf("Fri Oct  9 05:38:%02d 2026 daemon.err sing-box[1042]: +0300 2026-10-09 05:38:%02d \x1b[37mDEBUG\x1b[0m [\x1b[38;5;112m%d\x1b[0m 4ms] dns: lookup succeeded for host-%d.example.com: 198.51.100.10", i%60, i%60, 1000+i, i)
		}
	}
	return batch
}

// BenchmarkBlockedLogread1000Lines measures the blocked-connection follower path across 1000 verbose sing-box logread lines.
func BenchmarkBlockedLogread1000Lines(b *testing.B) {
	batch := buildBenchLogreadBatch(1000)
	var totalBytes int64
	for _, line := range batch {
		totalBytes += int64(len(line))
	}

	counter := NewBlockedCounter(nil, "", slog.New(slog.NewTextHandler(io.Discard, nil)))
	f := filter{min: rank(LevelDebug)}

	b.ReportAllocs()
	b.SetBytes(totalBytes)

	for b.Loop() {
		for _, line := range batch {
			if !mightContainBlockedLine(line) {
				continue
			}
			if entry, ok := parseLogreadLine(line, "sing-box", false); ok && f.pass(entry) {
				counter.observe(entry)
			}
		}
	}
}

// BenchmarkFollowFileChunk1000Lines measures polling and parsing 1000 appended lines from a log.output file.
func BenchmarkFollowFileChunk1000Lines(b *testing.B) {
	var sb strings.Builder
	for i := range 1000 {
		switch i % 100 {
		case 0:
			fmt.Fprintf(&sb, "+0300 2026-10-09 05:38:%02d DEBUG [%d 2ms] router: connection closed: rejected\n", i%60, 1000+i)
		case 50:
			fmt.Fprintf(&sb, "+0300 2026-10-09 05:38:%02d INFO [%d 1ms] outbound/block[ads]: blocked connection to tracker-%d.example.org:443\n", i%60, 1000+i, i)
		default:
			fmt.Fprintf(&sb, "+0300 2026-10-09 05:38:%02d INFO [%d 12ms] outbound/vless[nl-edge]: outbound connection to cdn-%d.example.com:443\n", i%60, 1000+i, i)
		}
	}
	payload := []byte(sb.String())

	dir := b.TempDir()
	basePath := filepath.Join(dir, "empty.log")
	if err := os.WriteFile(basePath, nil, 0o600); err != nil {
		b.Fatal(err)
	}
	baseInfo, err := os.Stat(basePath)
	if err != nil {
		b.Fatal(err)
	}

	activePath := filepath.Join(dir, "core.log")
	if err := os.WriteFile(activePath, payload, 0o600); err != nil {
		b.Fatal(err)
	}

	counter := NewBlockedCounter(nil, "", slog.New(slog.NewTextHandler(io.Discard, nil)))
	f := filter{min: rank(LevelDebug)}

	b.ReportAllocs()
	b.SetBytes(int64(len(payload)))

	for b.Loop() {
		chunk, err := readFrom(activePath, baseInfo)
		if err != nil {
			b.Fatal(err)
		}
		_ = consumeFileLines("", chunk.lines, func(line string) {
			if !mightContainBlockedLine(line) {
				return
			}
			if entry, ok := parseFileLine(line, false); ok && f.pass(entry) {
				counter.observe(entry)
			}
		})
	}
}

// BenchmarkParseLogreadInteractive1000Lines measures full interactive log parsing including timestamps and color stripping.
func BenchmarkParseLogreadInteractive1000Lines(b *testing.B) {
	batch := buildBenchLogreadBatch(1000)
	var totalBytes int64
	for _, line := range batch {
		totalBytes += int64(len(line))
	}

	f := filter{min: rank(LevelDebug)}
	b.ReportAllocs()
	b.SetBytes(totalBytes)

	for b.Loop() {
		for _, line := range batch {
			if entry, ok := parseLogread(line, "sing-box"); ok && f.pass(entry) {
				_ = entry
			}
		}
	}
}
