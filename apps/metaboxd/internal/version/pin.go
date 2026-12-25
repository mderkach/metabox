package version

import (
	"embed"
	"errors"
	"fmt"
	"io/fs"
	"strings"
)

// The all: prefix keeps a directory with only .gitkeep buildable on a clean clone;
// make embed-pin copies the repository root sing-box-extended.sha256 here before building.
//
//go:embed all:pin
var embeddedPin embed.FS

const (
	embeddedPinPath = "pin/sing-box-extended.sha256"
	pinFilePrefix   = "sing-box-extended_"
	pinFileInfix    = "_openwrt_"
	pinFileSuffix   = ".apk"
	sha256HexLen    = 64
)

// ErrCorePinNotEmbedded reports that the binary was built without copying
// sing-box-extended.sha256 into the embedded pin directory.
var ErrCorePinNotEmbedded = errors.New("core pin not embedded")

// CorePin holds the sing-box-extended version and per-architecture package checksums
// parsed from sing-box-extended.sha256.
type CorePin struct {
	Version string
	Assets  map[string]CorePinAsset
}

// CorePinAsset is one architecture entry in sing-box-extended.sha256.
type CorePinAsset struct {
	Arch     string
	Filename string
	SHA256   string
}

// Asset returns the pinned package entry for an OpenWrt apk architecture.
func (p CorePin) Asset(arch string) (CorePinAsset, bool) {
	asset, ok := p.Assets[arch]
	return asset, ok
}

// RawCorePin returns the raw sing-box-extended.sha256 bytes embedded in the binary,
// or ErrCorePinNotEmbedded if the binary was built without make embed-pin.
func RawCorePin() ([]byte, error) {
	return readCorePin(embeddedPin)
}

// EmbeddedCorePin parses the sing-box-extended.sha256 embedded in the binary.
func EmbeddedCorePin() (CorePin, error) {
	raw, err := RawCorePin()
	if err != nil {
		return CorePin{}, err
	}
	return ParseCorePin(raw)
}

func readCorePin(root fs.FS) ([]byte, error) {
	raw, err := fs.ReadFile(root, embeddedPinPath)
	if errors.Is(err, fs.ErrNotExist) {
		return nil, ErrCorePinNotEmbedded
	}
	if err != nil {
		return nil, fmt.Errorf("read embedded core pin: %w", err)
	}
	return raw, nil
}

// ParseCorePin parses the sha256sum manifest format of sing-box-extended.sha256.
// Every non-empty line must use two-space separation and share one fork version.
func ParseCorePin(raw []byte) (CorePin, error) {
	assets := make(map[string]CorePinAsset)
	var version string

	for lineNum, line := range strings.Split(string(raw), "\n") {
		line = strings.TrimSuffix(line, "\r")
		if strings.TrimSpace(line) == "" {
			continue
		}

		sum, filename, ok := strings.Cut(line, "  ")
		if !ok {
			return CorePin{}, fmt.Errorf("core pin line %d: expected two-space separator", lineNum+1)
		}
		if !isLowerHexSHA256(sum) {
			return CorePin{}, fmt.Errorf("core pin line %d: invalid sha256 %q", lineNum+1, sum)
		}

		ver, arch, err := parsePinFilename(filename)
		if err != nil {
			return CorePin{}, fmt.Errorf("core pin line %d: %w", lineNum+1, err)
		}

		if version == "" {
			version = ver
		} else if ver != version {
			return CorePin{}, fmt.Errorf("core pin line %d: version %q differs from %q", lineNum+1, ver, version)
		}

		if _, exists := assets[arch]; exists {
			return CorePin{}, fmt.Errorf("core pin line %d: duplicate arch %q", lineNum+1, arch)
		}

		assets[arch] = CorePinAsset{
			Arch:     arch,
			Filename: filename,
			SHA256:   sum,
		}
	}

	if len(assets) == 0 {
		return CorePin{}, errors.New("core pin is empty")
	}

	return CorePin{Version: version, Assets: assets}, nil
}

func parsePinFilename(name string) (version, arch string, err error) {
	rest, ok := strings.CutPrefix(name, pinFilePrefix)
	if !ok {
		return "", "", fmt.Errorf("unexpected package name %q", name)
	}
	rest, ok = strings.CutSuffix(rest, pinFileSuffix)
	if !ok {
		return "", "", fmt.Errorf("unexpected package name %q", name)
	}
	version, arch, ok = strings.Cut(rest, pinFileInfix)
	if !ok || version == "" || arch == "" {
		return "", "", fmt.Errorf("unexpected package name %q", name)
	}
	return version, arch, nil
}

func isLowerHexSHA256(s string) bool {
	if len(s) != sha256HexLen {
		return false
	}
	for i := range len(s) {
		c := s[i]
		if (c < '0' || c > '9') && (c < 'a' || c > 'f') {
			return false
		}
	}
	return true
}
