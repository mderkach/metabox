package update

import (
	"cmp"
	"context"
	"encoding/json"
	"errors"
	"fmt"
	"strconv"
	"strings"

	"metabox/internal/locale"
)

var (
	// ErrVerificationFailed means a downloaded or uploaded package failed signature,
	// checksum or metadata verification before apk add.
	ErrVerificationFailed = locale.New("package verification did not pass")
	// ErrUnsupported means package installation is unavailable on this host or architecture.
	ErrUnsupported = locale.New("package installation is unavailable on this platform")
	// ErrSourceUnavailable means the target package could not be downloaded through the configured route.
	ErrSourceUnavailable = locale.New("update package could not be downloaded")
	// ErrRollbackUnavailable means previous.apk for the running daemon version could not be staged in /tmp.
	ErrRollbackUnavailable = locale.New("rollback package for the running version is unavailable")
)

// CoreDependencyError means the installed core version does not satisfy a metaboxd
// package's sing-box-extended>=<fork> dependency.
type CoreDependencyError struct {
	Required  string
	Installed string
}

func (e *CoreDependencyError) Error() string {
	if e.Installed == "" {
		return fmt.Sprintf("core package >= %s is required, but no installed core version was detected", e.Required)
	}

	return fmt.Sprintf("core version %s is older than required %s", e.Installed, e.Required)
}

// APKPackageInfo summarizes the verified metadata of a metaboxd .apk package.
type APKPackageInfo struct {
	Name         string
	APKVersion   string
	SemVer       string
	Arch         string
	RequiredCore string
}

// SemverToAPKVersion converts a canonical metabox SemVer ("0.2.0" or "0.2.0-rc.1")
// into its OpenWrt apk package version ("0.2.0-r0" or "0.2.0_rc1-r0").
func SemverToAPKVersion(raw string) (string, error) {
	v := strings.TrimPrefix(strings.TrimSpace(raw), "v")
	parsed, err := parseSemver(v)
	if err != nil {
		return "", fmt.Errorf("%w: %q", ErrInvalidVersion, raw)
	}

	base := fmt.Sprintf("%d.%d.%d", parsed.major, parsed.minor, parsed.patch)
	if len(parsed.pre) == 0 {
		return base + "-r0", nil
	}
	if len(parsed.pre) != 2 {
		return "", fmt.Errorf("%w: %q", ErrInvalidVersion, raw)
	}

	tag, num := parsed.pre[0], parsed.pre[1]
	switch tag {
	case "alpha", "beta", "rc":
	default:
		return "", fmt.Errorf("%w: %q", ErrInvalidVersion, raw)
	}
	if !allDigits(num) {
		return "", fmt.Errorf("%w: %q", ErrInvalidVersion, raw)
	}

	return base + "_" + tag + num + "-r0", nil
}

// CompareCoreVersion compares two sing-box-extended versions in either fork notation
// ("1.14.10-extended-2.7.6") or apk notation ("1.14.10.2.7.6" or "1.14.10.2.7.6-r1").
func CompareCoreVersion(a, b string) (int, error) {
	partsA, err := parseCoreVersionParts(a)
	if err != nil {
		return 0, err
	}
	partsB, err := parseCoreVersionParts(b)
	if err != nil {
		return 0, err
	}

	limit := max(len(partsA), len(partsB))
	for i := range limit {
		va, vb := 0, 0
		if i < len(partsA) {
			va = partsA[i]
		}
		if i < len(partsB) {
			vb = partsB[i]
		}
		if c := cmp.Compare(va, vb); c != 0 {
			return c, nil
		}
	}

	return 0, nil
}

func parseCoreVersionParts(raw string) ([]int, error) {
	v := strings.TrimPrefix(strings.TrimSpace(raw), "v")
	if v == "" {
		return nil, fmt.Errorf("%w: empty core version", ErrInvalidVersion)
	}
	if idx := strings.LastIndex(v, "-r"); idx > 0 && allDigits(v[idx+2:]) {
		v = v[:idx]
	}
	v = strings.ReplaceAll(v, "-extended-", ".")

	tokens := strings.Split(v, ".")
	if len(tokens) < 3 {
		return nil, fmt.Errorf("%w: %q", ErrInvalidVersion, raw)
	}

	out := make([]int, len(tokens))
	for i, tok := range tokens {
		if !allDigits(tok) {
			return nil, fmt.Errorf("%w: %q", ErrInvalidVersion, raw)
		}
		n, err := strconv.Atoi(tok)
		if err != nil {
			return nil, fmt.Errorf("%w: %q", ErrInvalidVersion, raw)
		}
		out[i] = n
	}

	return out, nil
}

// VerifyAPKSignature checks a .apk file against keysDir using `apk verify` without
// `--allow-untrusted`.
func VerifyAPKSignature(ctx context.Context, run CommandRunner, apkBin, keysDir, pkgPath string) error {
	if !fileExecutable(apkBin) {
		return ErrUnsupported
	}
	if strings.TrimSpace(keysDir) == "" {
		return fmt.Errorf("%w: apk keys directory is unset", ErrVerificationFailed)
	}
	if run == nil {
		run = defaultCommandRunner
	}

	_, stderr, code, err := run(ctx, apkBin, "verify", "--keys-dir", keysDir, pkgPath)
	if err != nil {
		return fmt.Errorf("%w: apk verify: %w", ErrVerificationFailed, err)
	}
	if code != 0 {
		return fmt.Errorf("%w: apk verify exited with %d: %s", ErrVerificationFailed, code, firstLine(stderr))
	}

	return nil
}

// InspectAPKPackage extracts and validates package metadata from a .apk archive via `apk adbdump`.
func InspectAPKPackage(ctx context.Context, run CommandRunner, apkBin, pkgPath string) (APKPackageInfo, error) {
	if !fileExecutable(apkBin) {
		return APKPackageInfo{}, ErrUnsupported
	}
	if run == nil {
		run = defaultCommandRunner
	}

	stdout, stderr, code, err := run(ctx, apkBin, "adbdump", "--format", "json", pkgPath)
	if err != nil {
		return APKPackageInfo{}, fmt.Errorf("%w: apk adbdump: %w", ErrVerificationFailed, err)
	}
	if code != 0 {
		return APKPackageInfo{}, fmt.Errorf("%w: apk adbdump exited with %d: %s", ErrVerificationFailed, code, firstLine(stderr))
	}

	info, err := parseAPKPackageInfo(stdout)
	if err != nil {
		return APKPackageInfo{}, fmt.Errorf("%w: %w", ErrVerificationFailed, err)
	}

	return info, nil
}

type adbPackageDetail struct {
	Name    string   `json:"name"`
	Version string   `json:"version"`
	Arch    string   `json:"arch"`
	Depends []string `json:"depends"`
	Info    *struct {
		Name    string   `json:"name"`
		Version string   `json:"version"`
		Arch    string   `json:"arch"`
		Depends []string `json:"depends"`
	} `json:"info"`
}

func parseAPKPackageInfo(raw string) (APKPackageInfo, error) {
	trimmed := strings.TrimSpace(raw)
	if trimmed == "" {
		return APKPackageInfo{}, errors.New("empty apk adbdump output")
	}

	var entry adbPackageDetail
	if strings.HasPrefix(trimmed, "{") {
		if err := json.Unmarshal([]byte(trimmed), &entry); err != nil {
			return APKPackageInfo{}, fmt.Errorf("parse apk adbdump package json: %w", err)
		}
	} else if strings.HasPrefix(trimmed, "[") {
		var list []adbPackageDetail
		if err := json.Unmarshal([]byte(trimmed), &list); err != nil {
			return APKPackageInfo{}, fmt.Errorf("parse apk adbdump list json: %w", err)
		}
		if len(list) == 0 {
			return APKPackageInfo{}, errors.New("empty apk adbdump package list")
		}
		entry = list[0]
	} else {
		parsed, err := parseADBDumpText(trimmed)
		if err != nil {
			return APKPackageInfo{}, err
		}
		entry = parsed
	}

	name, ver, arch, deps := entry.Name, entry.Version, entry.Arch, entry.Depends
	if entry.Info != nil {
		if name == "" {
			name = entry.Info.Name
		}
		if ver == "" {
			ver = entry.Info.Version
		}
		if arch == "" {
			arch = entry.Info.Arch
		}
		if len(deps) == 0 {
			deps = entry.Info.Depends
		}
	}

	if name != "metaboxd" {
		return APKPackageInfo{}, fmt.Errorf("unexpected package name %q, want metaboxd", name)
	}
	sem, err := APKVersionToSemver(ver)
	if err != nil {
		return APKPackageInfo{}, err
	}

	var reqCore string
	for _, dep := range deps {
		dep = strings.TrimSpace(dep)
		if after, ok := strings.CutPrefix(dep, "sing-box-extended>="); ok {
			reqCore = strings.TrimSpace(after)
			if _, err := parseCoreVersionParts(reqCore); err != nil {
				return APKPackageInfo{}, fmt.Errorf("invalid sing-box-extended dependency %q: %w", dep, err)
			}

			break
		}
	}

	return APKPackageInfo{
		Name:         name,
		APKVersion:   strings.TrimSpace(ver),
		SemVer:       sem,
		Arch:         strings.TrimSpace(arch),
		RequiredCore: reqCore,
	}, nil
}

func parseADBDumpText(raw string) (adbPackageDetail, error) {
	var out adbPackageDetail
	inDepends := false

	for line := range strings.SplitSeq(raw, "\n") {
		trimmed := strings.TrimSpace(line)
		if trimmed == "" {
			continue
		}
		if inDepends && strings.HasPrefix(trimmed, "- ") {
			out.Depends = append(out.Depends, strings.TrimSpace(strings.TrimPrefix(trimmed, "- ")))

			continue
		}
		inDepends = false

		switch {
		case strings.HasPrefix(trimmed, "name:"):
			if out.Name == "" {
				out.Name = strings.TrimSpace(strings.TrimPrefix(trimmed, "name:"))
			}
		case strings.HasPrefix(trimmed, "version:"):
			if out.Version == "" {
				out.Version = strings.TrimSpace(strings.TrimPrefix(trimmed, "version:"))
			}
		case strings.HasPrefix(trimmed, "arch:"):
			if out.Arch == "" {
				out.Arch = strings.TrimSpace(strings.TrimPrefix(trimmed, "arch:"))
			}
		case trimmed == "depends:":
			inDepends = true
		}
	}

	if out.Name == "" && out.Version == "" {
		return adbPackageDetail{}, errors.New("unrecognized apk adbdump output")
	}

	return out, nil
}
