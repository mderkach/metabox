package egress

import (
	"bytes"
	"context"
	"errors"
	"fmt"
	"io"
	"net"
	"os"
	"os/exec"
	"strings"
	"sync"
	"sync/atomic"
	"time"
)

const (
	connectWaitDelay = 5 * time.Second
	maxStderrBytes   = 64 << 10
	exitGraceWait    = 250 * time.Millisecond
)

type pipeAddr string

func (pipeAddr) Network() string  { return "tcp" }
func (a pipeAddr) String() string { return string(a) }

type pipeConn struct {
	outbound string
	remote   pipeAddr
	stdin    io.WriteCloser
	stdout   io.ReadCloser
	stderr   *boundedBuffer
	cancel   context.CancelFunc

	closed    atomic.Bool
	closeOnce sync.Once
	exited    chan struct{}

	mu      sync.Mutex
	waitErr error
}

func startConnect(
	parentCtx context.Context,
	binary, stagedConfig, configDir, outbound, address string,
) (*pipeConn, error) {
	connCtx, cancel := context.WithCancel(parentCtx)

	cmd := exec.CommandContext( //nolint:gosec // G204: explicit argument vector with validated binary path
		connCtx,
		binary,
		"tools", "connect",
		"-c", stagedConfig,
		"-D", configDir,
		"-o", outbound,
		address,
	)
	cmd.WaitDelay = connectWaitDelay

	stdin, err := cmd.StdinPipe()
	if err != nil {
		cancel()

		return nil, &RouteError{
			Mode:     ModeOutbound,
			Outbound: outbound,
			Reason:   ReasonConnectFailed,
			Err:      fmt.Errorf("tools connect stdin: %w", err),
		}
	}

	stdout, err := cmd.StdoutPipe()
	if err != nil {
		_ = stdin.Close()
		cancel()

		return nil, &RouteError{
			Mode:     ModeOutbound,
			Outbound: outbound,
			Reason:   ReasonConnectFailed,
			Err:      fmt.Errorf("tools connect stdout: %w", err),
		}
	}

	stderr := &boundedBuffer{limit: maxStderrBytes}
	cmd.Stderr = stderr

	if err := cmd.Start(); err != nil {
		_ = stdin.Close()
		_ = stdout.Close()
		cancel()

		return nil, &RouteError{
			Mode:     ModeOutbound,
			Outbound: outbound,
			Reason:   ReasonConnectFailed,
			Err:      fmt.Errorf("start tools connect: %w", err),
		}
	}

	conn := &pipeConn{
		outbound: outbound,
		remote:   pipeAddr(address),
		stdin:    stdin,
		stdout:   stdout,
		stderr:   stderr,
		cancel:   cancel,
		exited:   make(chan struct{}),
	}

	go func() {
		waitErr := cmd.Wait()
		conn.mu.Lock()
		conn.waitErr = waitErr
		conn.mu.Unlock()
		close(conn.exited)
	}()

	return conn, nil
}

func (c *pipeConn) Read(p []byte) (int, error) {
	n, err := c.stdout.Read(p)
	if n == 0 && err != nil && !c.closed.Load() {
		if routeErr := c.processFailure(); routeErr != nil {
			return 0, routeErr
		}
	}

	return n, err
}

func (c *pipeConn) Write(p []byte) (int, error) {
	n, err := c.stdin.Write(p)
	if err != nil && !c.closed.Load() {
		if routeErr := c.processFailure(); routeErr != nil {
			return n, routeErr
		}
	}

	return n, err
}

func (c *pipeConn) Close() error {
	c.closeOnce.Do(func() {
		c.closed.Store(true)
		_ = c.stdin.Close()
		_ = c.stdout.Close()
		c.cancel()
		<-c.exited
	})

	return nil
}

func (c *pipeConn) LocalAddr() net.Addr  { return pipeAddr("tools-connect") }
func (c *pipeConn) RemoteAddr() net.Addr { return c.remote }

func (c *pipeConn) SetDeadline(t time.Time) error {
	return errors.Join(c.SetReadDeadline(t), c.SetWriteDeadline(t))
}

func (c *pipeConn) SetReadDeadline(t time.Time) error {
	setter, ok := c.stdout.(interface{ SetReadDeadline(time.Time) error })
	if !ok {
		return nil
	}
	if err := setter.SetReadDeadline(t); err != nil && !errors.Is(err, os.ErrNoDeadline) {
		return err
	}

	return nil
}

func (c *pipeConn) SetWriteDeadline(t time.Time) error {
	setter, ok := c.stdin.(interface{ SetWriteDeadline(time.Time) error })
	if !ok {
		return nil
	}
	if err := setter.SetWriteDeadline(t); err != nil && !errors.Is(err, os.ErrNoDeadline) {
		return err
	}

	return nil
}

func (c *pipeConn) processFailure() error {
	timer := time.NewTimer(exitGraceWait)
	defer timer.Stop()

	select {
	case <-c.exited:
	case <-timer.C:
		return nil
	}

	c.mu.Lock()
	waitErr := c.waitErr
	c.mu.Unlock()

	if waitErr == nil {
		return nil
	}

	detail := firstLine(strings.TrimSpace(c.stderr.String()))
	reason := ReasonConnectFailed
	if strings.Contains(detail, "outbound not found:") {
		reason = ReasonOutboundMissing
	}
	if exitErr, ok := errors.AsType[*exec.ExitError](waitErr); ok {
		msg := fmt.Errorf("tools connect exited with code %d", exitErr.ExitCode())
		if detail != "" {
			msg = fmt.Errorf("tools connect exited with code %d: %s", exitErr.ExitCode(), detail)
		}

		return &RouteError{
			Mode:     ModeOutbound,
			Outbound: c.outbound,
			Reason:   reason,
			Err:      msg,
		}
	}

	return &RouteError{
		Mode:     ModeOutbound,
		Outbound: c.outbound,
		Reason:   reason,
		Err:      waitErr,
	}
}

func firstLine(s string) string {
	if i := strings.IndexByte(s, '\n'); i >= 0 {
		return s[:i]
	}

	return s
}

type boundedBuffer struct {
	mu    sync.Mutex
	buf   bytes.Buffer
	limit int
}

func (b *boundedBuffer) Write(p []byte) (int, error) {
	b.mu.Lock()
	defer b.mu.Unlock()

	room := b.limit - b.buf.Len()
	if room > 0 {
		if len(p) > room {
			b.buf.Write(p[:room])
		} else {
			b.buf.Write(p)
		}
	}

	return len(p), nil
}

func (b *boundedBuffer) String() string {
	b.mu.Lock()
	defer b.mu.Unlock()

	return b.buf.String()
}
