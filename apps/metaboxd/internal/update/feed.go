package update

import (
	"bytes"
	"context"
	"encoding/json"
	"errors"
	"fmt"
	"io"
	"io/fs"
	"net/http"
	"net/url"
	"os"
	"os/exec"
	"path"
	"path/filepath"
	"strings"
	"time"
	"unicode/utf8"
)

const (
	maxIndexBytes = 16 << 20
	maxPinBytes   = 64 << 10
	maxNotesBytes = 256 << 10
	maxDumpBytes  = 4 << 20
	apkWaitDelay  = 5 * time.Second
	apkTimeout    = 30 * time.Second
)

var errNoChannelRelease = errors.New("no release published in channel")

type feedSubscription struct {
	configured bool
	channel    Channel
	baseURL    string
	indexURL   string
}

// DefaultChannel selects testing when daemonVersion carries a SemVer pre-release
// suffix and stable otherwise.
func DefaultChannel(daemonVersion string) Channel {
	if hasPrerelease(daemonVersion) {
		return ChannelTesting
	}

	return ChannelStable
}

func discoverFeed(feedFile, daemonVersion string) (feedSubscription, error) {
	fallbackChannel := DefaultChannel(daemonVersion)
	if feedFile == "" {
		return feedSubscription{channel: fallbackChannel}, nil
	}

	data, err := os.ReadFile(feedFile) //nolint:gosec // G304: path comes from daemon startup flag
	if errors.Is(err, fs.ErrNotExist) {
		return feedSubscription{channel: fallbackChannel}, nil
	}
	if err != nil {
		return feedSubscription{channel: fallbackChannel}, fmt.Errorf("read feed file: %w", err)
	}

	for line := range strings.SplitSeq(string(data), "\n") {
		line = strings.TrimSpace(line)
		if line == "" || strings.HasPrefix(line, "#") {
			continue
		}

		parsed, err := url.Parse(line)
		if err != nil || (parsed.Scheme != "http" && parsed.Scheme != "https") || parsed.Host == "" {
			return feedSubscription{channel: fallbackChannel}, fmt.Errorf("invalid feed URL in %s", filepath.Base(feedFile))
		}

		var baseURL, indexURL string
		clean := strings.TrimRight(line, "/")
		if strings.HasSuffix(parsed.Path, "/packages.adb") {
			indexURL = line
			baseURL = strings.TrimSuffix(line, "/packages.adb")
		} else {
			baseURL = clean
			indexURL = clean + "/packages.adb"
		}

		channel := fallbackChannel
		baseParsed, baseErr := url.Parse(baseURL)
		if baseErr == nil {
			switch path.Base(strings.TrimRight(baseParsed.Path, "/")) {
			case string(ChannelStable):
				channel = ChannelStable
			case string(ChannelTesting):
				channel = ChannelTesting
			}
		}

		return feedSubscription{
			configured: true,
			channel:    channel,
			baseURL:    baseURL,
			indexURL:   indexURL,
		}, nil
	}

	return feedSubscription{channel: fallbackChannel}, nil
}

// CommandRunner executes an external command with an explicit argument list.
type CommandRunner func(ctx context.Context, name string, args ...string) (stdout, stderr string, exitCode int, err error)

func defaultCommandRunner(ctx context.Context, name string, args ...string) (string, string, int, error) {
	runCtx, cancel := context.WithTimeout(ctx, apkTimeout)
	defer cancel()

	cmd := exec.CommandContext(runCtx, name, args...) //nolint:gosec // G204: explicit argv without shell interpolation
	cmd.WaitDelay = apkWaitDelay

	var stdout, stderr cappedBuffer
	stdout.limit = maxDumpBytes
	stderr.limit = 64 << 10
	cmd.Stdout = &stdout
	cmd.Stderr = &stderr

	err := cmd.Run()
	if ctxErr := runCtx.Err(); ctxErr != nil {
		return "", stderr.String(), 0, fmt.Errorf("run %s: %w", name, ctxErr)
	}
	if stdout.truncated {
		return "", stderr.String(), 0, fmt.Errorf("run %s: stdout exceeded %d bytes", name, maxDumpBytes)
	}
	if err == nil {
		return stdout.String(), stderr.String(), 0, nil
	}
	if exitErr, ok := errors.AsType[*exec.ExitError](err); ok {
		return stdout.String(), stderr.String(), exitErr.ExitCode(), nil
	}

	return "", stderr.String(), 0, fmt.Errorf("run %s: %w", name, err)
}

type cappedBuffer struct {
	buf       bytes.Buffer
	limit     int
	truncated bool
}

func (b *cappedBuffer) Write(p []byte) (int, error) {
	room := b.limit - b.buf.Len()
	switch {
	case room <= 0:
		b.truncated = true
	case len(p) > room:
		b.buf.Write(p[:room])
		b.truncated = true
	default:
		b.buf.Write(p)
	}

	return len(p), nil
}

func (b *cappedBuffer) String() string {
	return b.buf.String()
}

type checkOutcome struct {
	metabox *MetaboxRelease
	core    *CoreRelease
}

func (c *Checker) checkFeed(ctx context.Context, client *http.Client, sub feedSubscription) (checkOutcome, error) {
	if c.opts.APK == "" {
		return checkOutcome{}, errors.New("apk binary path is unset")
	}
	if c.opts.APKKeysDir == "" {
		return checkOutcome{}, errors.New("apk keys directory is unset")
	}

	dir, err := os.MkdirTemp(c.opts.TempDir, "metabox-feed-*")
	if err != nil {
		return checkOutcome{}, fmt.Errorf("create feed directory: %w", err)
	}
	defer func() { _ = os.RemoveAll(dir) }()

	indexPath := filepath.Join(dir, "packages.adb")
	if err := c.downloadToFile(ctx, client, sub.indexURL, indexPath, maxIndexBytes); err != nil {
		return checkOutcome{}, fmt.Errorf("fetch packages.adb: %w", err)
	}

	_, verifyStderr, verifyCode, err := c.run(ctx, c.opts.APK, "verify", "--keys-dir", c.opts.APKKeysDir, indexPath)
	if err != nil {
		return checkOutcome{}, fmt.Errorf("apk verify packages.adb: %w", err)
	}
	if verifyCode != 0 {
		return checkOutcome{}, fmt.Errorf("apk verify packages.adb exited with %d: %s", verifyCode, firstLine(verifyStderr))
	}

	dumpOut, dumpStderr, dumpCode, err := c.run(ctx, c.opts.APK, "adbdump", "--format", "json", indexPath)
	if err != nil {
		return checkOutcome{}, fmt.Errorf("apk adbdump packages.adb: %w", err)
	}
	if dumpCode != 0 {
		return checkOutcome{}, fmt.Errorf("apk adbdump packages.adb exited with %d: %s", dumpCode, firstLine(dumpStderr))
	}

	latest, found, err := parseADBIndexLatestMetabox(dumpOut)
	if err != nil {
		return checkOutcome{}, err
	}
	if !found {
		return checkOutcome{}, errNoChannelRelease
	}

	core, err := c.fetchFeedCorePin(ctx, client, sub.baseURL+"/sing-box-extended.sha256")
	if err != nil {
		return checkOutcome{}, err
	}

	notes := c.fetchOptionalNotes(ctx, client, sub.baseURL+"/release-notes.md")

	return checkOutcome{
		metabox: &MetaboxRelease{
			Latest: latest,
			Source: SourceFeed,
			Notes:  notes,
		},
		core: core,
	}, nil
}

func (c *Checker) downloadToFile(ctx context.Context, client *http.Client, targetURL, dst string, limit int64) error {
	req, err := c.newRequest(ctx, targetURL, "")
	if err != nil {
		return err
	}

	resp, err := client.Do(req)
	if err != nil {
		return err
	}
	defer func() { _ = resp.Body.Close() }()

	if resp.StatusCode != http.StatusOK {
		return fmt.Errorf("HTTP %d", resp.StatusCode)
	}

	f, err := os.OpenFile(dst, os.O_CREATE|os.O_EXCL|os.O_WRONLY, 0o600) //nolint:gosec // G304: private temporary directory
	if err != nil {
		return err
	}

	n, copyErr := io.Copy(f, io.LimitReader(resp.Body, limit+1))
	closeErr := f.Close()
	if copyErr != nil {
		return copyErr
	}
	if closeErr != nil {
		return closeErr
	}
	if n > limit {
		return fmt.Errorf("response exceeds %d bytes", limit)
	}

	return nil
}

func (c *Checker) fetchFeedCorePin(ctx context.Context, client *http.Client, pinURL string) (*CoreRelease, error) {
	req, err := c.newRequest(ctx, pinURL, "")
	if err != nil {
		return nil, err
	}

	resp, err := client.Do(req)
	if err != nil {
		return nil, fmt.Errorf("fetch sing-box-extended.sha256: %w", err)
	}
	defer func() { _ = resp.Body.Close() }()

	if resp.StatusCode == http.StatusNotFound {
		return c.embeddedCoreRelease(), nil
	}
	if resp.StatusCode != http.StatusOK {
		return nil, fmt.Errorf("fetch sing-box-extended.sha256: HTTP %d", resp.StatusCode)
	}

	body, err := readBounded(resp.Body, maxPinBytes)
	if err != nil {
		return nil, fmt.Errorf("read sing-box-extended.sha256: %w", err)
	}

	pin, err := ParsePin(string(body))
	if err != nil {
		return nil, err
	}

	return &CoreRelease{
		Latest: pin.Version,
		SHA256: pin.SHA256,
	}, nil
}

func (c *Checker) fetchOptionalNotes(ctx context.Context, client *http.Client, notesURL string) string {
	req, err := c.newRequest(ctx, notesURL, "")
	if err != nil {
		return ""
	}

	resp, err := client.Do(req)
	if err != nil {
		return ""
	}
	defer func() { _ = resp.Body.Close() }()

	if resp.StatusCode != http.StatusOK {
		return ""
	}

	body, err := io.ReadAll(io.LimitReader(resp.Body, maxNotesBytes))
	if err != nil || !utf8.Valid(body) {
		return ""
	}

	return clampUTF8(strings.TrimSpace(string(body)), maxNotesBytes)
}

type adbPackageEntry struct {
	Name     string `json:"name"`
	Version  string `json:"version"`
	FileSize int64  `json:"file-size"`
	Size     int64  `json:"size"`
	Info     *struct {
		Name    string `json:"name"`
		Version string `json:"version"`
		Size    int64  `json:"size"`
	} `json:"info"`
}

type adbMetaboxPackage struct {
	SemVer     string
	APKVersion string
	Size       int64
}

func parseADBIndexMetaboxPackages(raw string) ([]adbMetaboxPackage, error) {
	trimmed := strings.TrimSpace(raw)
	if trimmed == "" {
		return nil, errors.New("empty apk adbdump output")
	}

	var entries []adbPackageEntry
	if strings.HasPrefix(trimmed, "[") {
		if err := json.Unmarshal([]byte(trimmed), &entries); err != nil {
			return nil, fmt.Errorf("parse apk adbdump list: %w", err)
		}
	} else {
		var wrapper struct {
			Packages []adbPackageEntry `json:"packages"`
		}
		if err := json.Unmarshal([]byte(trimmed), &wrapper); err != nil {
			return nil, fmt.Errorf("parse apk adbdump object: %w", err)
		}
		entries = wrapper.Packages
	}

	var pkgs []adbMetaboxPackage
	for _, entry := range entries {
		name, ver := entry.Name, entry.Version
		size := max(entry.FileSize, entry.Size)
		if name == "" && entry.Info != nil {
			name, ver = entry.Info.Name, entry.Info.Version
			if size == 0 {
				size = entry.Info.Size
			}
		}
		if name != "metaboxd" {
			continue
		}

		sem, err := APKVersionToSemver(ver)
		if err != nil {
			return nil, fmt.Errorf("parse metaboxd index version %q: %w", ver, err)
		}
		pkgs = append(pkgs, adbMetaboxPackage{
			SemVer:     sem,
			APKVersion: strings.TrimSpace(ver),
			Size:       max(0, size),
		})
	}

	return pkgs, nil
}

func parseADBIndexLatestMetabox(raw string) (string, bool, error) {
	pkgs, err := parseADBIndexMetaboxPackages(raw)
	if err != nil {
		return "", false, err
	}
	var best string
	var found bool
	for _, pkg := range pkgs {
		if !found || CompareSemver(pkg.SemVer, best) > 0 {
			best = pkg.SemVer
			found = true
		}
	}

	return best, found, nil
}

func readBounded(r io.Reader, limit int64) ([]byte, error) {
	data, err := io.ReadAll(io.LimitReader(r, limit+1))
	if err != nil {
		return nil, err
	}
	if int64(len(data)) > limit {
		return nil, fmt.Errorf("payload exceeds %d bytes", limit)
	}

	return data, nil
}

func clampUTF8(s string, maxBytes int) string {
	if len(s) <= maxBytes {
		return s
	}
	cut := maxBytes
	for cut > 0 && !utf8.RuneStart(s[cut]) {
		cut--
	}

	return s[:cut]
}

func firstLine(s string) string {
	s = strings.TrimSpace(s)
	if i := strings.IndexByte(s, '\n'); i >= 0 {
		return s[:i]
	}

	return s
}
