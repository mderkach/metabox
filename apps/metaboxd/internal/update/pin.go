package update

import (
	"errors"
	"fmt"
	"strings"
)

const (
	pinFilePrefix = "sing-box-extended_"
	pinFileMid    = "_openwrt_"
	pinFileSuffix = ".apk"
	sha256HexLen  = 64
)

// ErrInvalidPin means a sing-box-extended.sha256 payload could not be parsed.
var ErrInvalidPin = errors.New("invalid sing-box-extended.sha256 pin")

// Pin holds the core version and per-architecture package SHA-256 digests
// declared in sing-box-extended.sha256.
type Pin struct {
	Version string
	SHA256  map[string]string
}

// ParsePin parses a sing-box-extended.sha256 checksum manifest.
func ParsePin(text string) (Pin, error) {
	hashes := make(map[string]string)
	var version string

	for line := range strings.SplitSeq(text, "\n") {
		line = strings.TrimSpace(line)
		if line == "" {
			continue
		}

		fields := strings.Fields(line)
		if len(fields) != 2 {
			return Pin{}, fmt.Errorf("%w: malformed line %q", ErrInvalidPin, line)
		}

		sum := strings.ToLower(fields[0])
		if !isLowerHex(sum, sha256HexLen) {
			return Pin{}, fmt.Errorf("%w: invalid sha256 %q", ErrInvalidPin, fields[0])
		}

		name := strings.TrimPrefix(fields[1], "*")
		ver, arch, ok := parseCorePackageName(name)
		if !ok {
			return Pin{}, fmt.Errorf("%w: unexpected package name %q", ErrInvalidPin, name)
		}

		if version == "" {
			version = ver
		} else if version != ver {
			return Pin{}, fmt.Errorf("%w: mixed versions %q and %q", ErrInvalidPin, version, ver)
		}

		if prev, exists := hashes[arch]; exists && prev != sum {
			return Pin{}, fmt.Errorf("%w: conflicting sha256 for arch %q", ErrInvalidPin, arch)
		}
		hashes[arch] = sum
	}

	if version == "" || len(hashes) == 0 {
		return Pin{}, fmt.Errorf("%w: empty pin manifest", ErrInvalidPin)
	}

	return Pin{
		Version: version,
		SHA256:  hashes,
	}, nil
}

func parseCorePackageName(name string) (version, arch string, ok bool) {
	if !strings.HasPrefix(name, pinFilePrefix) || !strings.HasSuffix(name, pinFileSuffix) {
		return "", "", false
	}

	trimmed := strings.TrimSuffix(strings.TrimPrefix(name, pinFilePrefix), pinFileSuffix)
	ver, arch, found := strings.Cut(trimmed, pinFileMid)
	if !found || ver == "" || arch == "" {
		return "", "", false
	}

	return ver, arch, true
}

func isLowerHex(s string, wantLen int) bool {
	if len(s) != wantLen {
		return false
	}
	for i := range len(s) {
		ch := s[i]
		if (ch < '0' || ch > '9') && (ch < 'a' || ch > 'f') {
			return false
		}
	}

	return true
}
