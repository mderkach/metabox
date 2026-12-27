package device

import (
	"bufio"
	"bytes"
	"context"
	"errors"
	"fmt"
	"io"
	"os"
	"path/filepath"
	"slices"
	"strconv"
	"strings"

	"metabox/internal/procd"
)

// errNoPort means the Clash API port is unknown: without it there is nothing
// to look for the process by.
var errNoPort = errors.New("port of the Clash API not set")

// The process name in `comm` is cut to fifteen characters, "sing-box" fits
// whole.
const singboxComm = "sing-box"

// The LISTEN socket state in `/proc/net/tcp`.
const stateListen = "0A"

// Listener tables: an IPv6 socket with the address `::` accepts IPv4 too, so
// both have to be looked at.
var listenerTables = []string{"net/tcp", "net/tcp6"}

// singbox returns the readings of the process that does the routing.
//
// The process is looked up by the listener of the Clash API port, not by the daemon service: on
// the device routing may be owned by another service that starts the same binary,
// and procd knows nothing about it. The found pid
// is remembered: walking the descriptors of all processes every few seconds
// is not needed by the device.
func (r *Reader) singbox(ctx context.Context) (*Process, error) {
	r.mu.Lock()
	defer r.mu.Unlock()

	if r.pid != 0 {
		if rss, err := r.rssOfSingbox(r.pid); err == nil {
			return &Process{PID: r.pid, RSS: rss}, nil
		}

		r.pid = 0
	}

	pid, err := r.findSingbox(ctx)
	if err != nil {
		return nil, err
	}

	rss, err := r.rssOfSingbox(pid)
	if err != nil {
		return nil, err
	}

	r.pid = pid

	return &Process{PID: pid, RSS: rss}, nil
}

// Alive reports whether the process doing the routing is running on the device.
// The daemon service gives no such answer: sing-box could have been started by a foreign
// package, and procd does not know about it.
func (r *Reader) Alive(ctx context.Context) bool {
	process, err := r.singbox(ctx)

	return err == nil && process != nil
}

// rssOfSingbox reads the process memory after making sure it is still sing-box:
// the system hands out a freed pid again.
func (r *Reader) rssOfSingbox(pid int) (int64, error) {
	id := strconv.Itoa(pid)

	comm, err := readTrimmed(filepath.Join(r.proc, id, "comm"))
	if err != nil {
		return 0, err
	}

	if comm != singboxComm {
		return 0, fmt.Errorf("process %d is no longer sing-box: %s", pid, comm)
	}

	return processRSS(r.proc, id)
}

func (r *Reader) findSingbox(ctx context.Context) (int, error) {
	if r.port == nil {
		return 0, errNoPort
	}

	port, err := r.port(ctx)
	if err != nil {
		return 0, fmt.Errorf("port of the Clash API: %w", err)
	}

	inodes, err := r.listenerInodes(port)
	if err != nil {
		return 0, err
	}

	if len(inodes) == 0 {
		return 0, fmt.Errorf("nobody listens on port %d", port)
	}

	return r.ownerOf(ctx, inodes)
}

// listenerInodes collects the inodes of sockets listening on a port. A table row is
// "sl local_address rem_address st ... inode", the addresses in it are hexadecimal.
func (r *Reader) listenerInodes(port int) (map[string]struct{}, error) {
	const (
		localField = 1
		stateField = 3
		inodeField = 9
	)

	inodes := make(map[string]struct{})
	suffix := fmt.Sprintf(":%04X", port)
	suffixBytes := []byte(suffix)
	stateBytes := []byte(stateListen)

	var failures []error

	for _, table := range listenerTables {
		path := filepath.Join(r.proc, table)

		f, err := os.Open(path) //nolint:gosec // G304: procfs root comes from daemon configuration or test directory
		if err != nil {
			// A kernel without IPv6 creates no such table: this is not a failure.
			if !errors.Is(err, os.ErrNotExist) {
				failures = append(failures, fmt.Errorf("read %s: %w", path, err))
			}

			continue
		}

		scanner := bufio.NewScanner(f)
		for scanner.Scan() {
			raw := scanner.Bytes()
			if !bytes.Contains(raw, suffixBytes) || !bytes.Contains(raw, stateBytes) {
				continue
			}

			fields := strings.Fields(string(raw))
			if len(fields) <= inodeField {
				continue
			}

			if fields[stateField] != stateListen || !strings.HasSuffix(fields[localField], suffix) {
				continue
			}

			inodes[fields[inodeField]] = struct{}{}
		}
		if err := scanner.Err(); err != nil {
			failures = append(failures, fmt.Errorf("read %s: %w", path, err))
		}
		_ = f.Close()
	}

	return inodes, errors.Join(failures...)
}

// ownerOf looks for the process that has one of the sockets open. There is nothing cheaper than
// a walk: the "socket to process" link in procfs is expressed only by references in `fd`.
func (r *Reader) ownerOf(ctx context.Context, inodes map[string]struct{}) (int, error) {
	entries, err := os.ReadDir(r.proc)
	if err != nil {
		return 0, fmt.Errorf("read %s: %w", r.proc, err)
	}

	for _, entry := range entries {
		if err := ctx.Err(); err != nil {
			return 0, err
		}

		pid, err := strconv.Atoi(entry.Name())
		if err != nil {
			continue
		}

		if r.holdsSocket(entry.Name(), inodes) {
			return pid, nil
		}
	}

	return 0, errors.New("no process with the listening socket found")
}

func (r *Reader) holdsSocket(pid string, inodes map[string]struct{}) bool {
	dir := filepath.Join(r.proc, pid, "fd")

	f, err := os.Open(dir) //nolint:gosec // G304: procfs root and numeric PID
	if err != nil {
		// Foreign processes under another user and processes that finished
		// between reading the directory and the descriptors are a regular case of the walk.
		return false
	}
	defer func() { _ = f.Close() }()

	const fdBatch = 64
	for {
		names, err := f.Readdirnames(fdBatch)
		for _, name := range names {
			target, linkErr := os.Readlink(filepath.Join(dir, name))
			if linkErr != nil {
				continue
			}

			inode, ok := strings.CutPrefix(target, "socket:[")
			if !ok {
				continue
			}

			if _, ok := inodes[strings.TrimSuffix(inode, "]")]; ok {
				return true
			}
		}
		if err != nil {
			return false
		}
	}
}

// ControllerListener identifies the listening sockets owned by the specified PID.
// An empty result means ownership is unconfirmed, including a port shared by
// another process.
func (r *Reader) ControllerListener(ctx context.Context, pid, port int) string {
	if pid <= 0 || ctx.Err() != nil {
		return ""
	}

	inodes, err := r.listenerInodes(port)
	if err != nil || len(inodes) == 0 {
		return ""
	}

	dir := filepath.Join(r.proc, strconv.Itoa(pid), "fd")
	owned := make([]string, 0, len(inodes))
	matchedFDs := make([]string, 0, len(inodes))

	r.mu.Lock()
	var cachedFDs []string
	if r.listenerPID == pid {
		cachedFDs = r.listenerFDs
	}
	r.mu.Unlock()

	for _, name := range cachedFDs {
		target, linkErr := os.Readlink(filepath.Join(dir, name))
		if linkErr != nil {
			continue
		}
		if inode, ok := strings.CutPrefix(target, "socket:["); ok {
			inode = strings.TrimSuffix(inode, "]")
			if _, pending := inodes[inode]; pending {
				owned = append(owned, inode)
				matchedFDs = append(matchedFDs, name)
				delete(inodes, inode)
			}
		}
	}

	if len(inodes) > 0 {
		f, openErr := os.Open(dir) //nolint:gosec // G304: procfs root and validated positive PID
		if openErr != nil {
			return ""
		}
		defer func() { _ = f.Close() }()

		const fdBatch = 64
		for len(inodes) > 0 {
			if ctx.Err() != nil {
				return ""
			}
			names, readErr := f.Readdirnames(fdBatch)
			for _, name := range names {
				target, linkErr := os.Readlink(filepath.Join(dir, name))
				if linkErr != nil {
					continue
				}
				if inode, ok := strings.CutPrefix(target, "socket:["); ok {
					inode = strings.TrimSuffix(inode, "]")
					if _, pending := inodes[inode]; pending {
						owned = append(owned, inode)
						matchedFDs = append(matchedFDs, name)
						delete(inodes, inode)
						if len(inodes) == 0 {
							break
						}
					}
				}
			}
			if readErr != nil {
				if !errors.Is(readErr, io.EOF) {
					return ""
				}
				break
			}
		}
	}

	if len(inodes) != 0 || ctx.Err() != nil {
		return ""
	}

	if !slices.Equal(cachedFDs, matchedFDs) {
		r.mu.Lock()
		r.listenerPID = pid
		r.listenerFDs = matchedFDs
		r.mu.Unlock()
	}

	slices.Sort(owned)

	return strings.Join(owned, ",")
}

// ControllerEpoch identifies the local core process and its controller listener.
// A reload can change the listener without changing the PID.
func (r *Reader) ControllerEpoch(ctx context.Context, port int) string {
	r.mu.Lock()
	pid := r.pid
	r.mu.Unlock()

	if epoch := r.controllerEpoch(ctx, pid, port); epoch != "" {
		return epoch
	}

	inodes, err := r.listenerInodes(port)
	if err != nil || len(inodes) == 0 {
		return ""
	}

	pid, err = r.ownerOf(ctx, inodes)
	if err != nil {
		return ""
	}

	epoch := r.controllerEpoch(ctx, pid, port)
	if epoch != "" {
		r.mu.Lock()
		r.pid = pid
		r.mu.Unlock()
	}

	return epoch
}

func (r *Reader) controllerEpoch(ctx context.Context, pid, port int) string {
	if pid <= 0 {
		return ""
	}
	comm, err := readTrimmed(filepath.Join(r.proc, strconv.Itoa(pid), "comm"))
	if err != nil || comm != singboxComm {
		return ""
	}
	started, err := procd.ProcessStart(ctx, r.proc, pid)
	if err != nil {
		return ""
	}
	listener := r.ControllerListener(ctx, pid, port)
	if listener == "" {
		return ""
	}

	return fmt.Sprintf("%d:%d:%s", pid, started, listener)
}
