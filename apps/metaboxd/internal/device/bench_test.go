package device

import (
	"context"
	"fmt"
	"os"
	"path/filepath"
	"strconv"
	"strings"
	"testing"
)

// BenchmarkControllerEpoch5000Conns measures verifying controller ownership when sing-box holds
// 5000 active TCP connections (5000 rows in /proc/net/tcp and 10000 open socket descriptors).
func BenchmarkControllerEpoch5000Conns(b *testing.B) {
	proc := b.TempDir()
	const (
		pid        = 4242
		port       = 9090
		listenIno  = 10005
		activeConn = 5000
	)

	if err := os.MkdirAll(filepath.Join(proc, "net"), 0o755); err != nil {
		b.Fatal(err)
	}

	var tcp strings.Builder
	tcp.WriteString("  sl  local_address rem_address   st tx_queue rx_queue tr tm->when retrnsmt   uid  timeout inode\n")
	fmt.Fprintf(&tcp, "   0: 0100007F:%04X 00000000:0000 0A 00000000:00000000 00:00000000 00000000     0        0 %d 1 0000000000000000 100 0 0 10 0\n", port, listenIno)
	for i := range activeConn {
		fmt.Fprintf(&tcp, " %4d: 0101A8C0:%04X 0A6433C6:01BB 01 00000000:00000000 00:00000000 00000000     0        0 %d 1 0000000000000000 20 4 30 10 -1\n",
			i+1, 10000+(i%50000), 20000+i)
	}
	if err := os.WriteFile(filepath.Join(proc, "net", "tcp"), []byte(tcp.String()), 0o644); err != nil {
		b.Fatal(err)
	}

	pidDir := filepath.Join(proc, strconv.Itoa(pid))
	fdDir := filepath.Join(pidDir, "fd")
	if err := os.MkdirAll(fdDir, 0o755); err != nil {
		b.Fatal(err)
	}
	if err := os.WriteFile(filepath.Join(pidDir, "comm"), []byte("sing-box\n"), 0o644); err != nil {
		b.Fatal(err)
	}
	if err := os.WriteFile(filepath.Join(pidDir, "stat"), []byte("4242 (sing-box) S 1 4242 4242 0 -1 4194304 100 0 0 0 10 5 0 0 20 0 8 0 123456 50000000 8000 18446744073709551615 0 0 0 0 0 0 0 0 0 0 0 0 17 0 0 0 0 0 0\n"), 0o644); err != nil {
		b.Fatal(err)
	}
	if err := os.WriteFile(filepath.Join(pidDir, "status"), []byte("Name:\tsing-box\nVmRSS:\t32768 kB\n"), 0o644); err != nil {
		b.Fatal(err)
	}

	if err := os.Symlink(fmt.Sprintf("socket:[%d]", listenIno), filepath.Join(fdDir, "00005")); err != nil {
		b.Fatal(err)
	}
	for fd := 6; fd < 6+activeConn*2; fd++ {
		if err := os.Symlink(fmt.Sprintf("socket:[%d]", 20000+fd), filepath.Join(fdDir, fmt.Sprintf("%05d", fd))); err != nil {
			b.Fatal(err)
		}
	}

	reader := New(Options{Proc: proc, Port: func(context.Context) (int, error) { return port, nil }})
	if got := reader.ControllerEpoch(b.Context(), port); got == "" {
		b.Fatal("ControllerEpoch returned empty")
	}

	b.ReportAllocs()
	for b.Loop() {
		if got := reader.ControllerEpoch(b.Context(), port); got == "" {
			b.Fatal("ControllerEpoch returned empty")
		}
	}
}
