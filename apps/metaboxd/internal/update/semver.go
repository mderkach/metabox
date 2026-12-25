package update

import (
	"cmp"
	"errors"
	"fmt"
	"strconv"
	"strings"
)

// ErrInvalidVersion means a version string is neither valid metabox SemVer nor a derived apk version.
var ErrInvalidVersion = errors.New("invalid release version")

type semver struct {
	major int
	minor int
	patch int
	pre   []string
}

func hasPrerelease(v string) bool {
	parsed, err := parseSemver(strings.TrimPrefix(strings.TrimSpace(v), "v"))

	return err == nil && len(parsed.pre) > 0
}

// APKVersionToSemver converts a metaboxd apk package version (such as "0.1.0_rc2-r0"
// or "0.1.0-r0") into canonical SemVer ("0.1.0-rc.2" or "0.1.0").
func APKVersionToSemver(raw string) (string, error) {
	v := strings.TrimSpace(raw)
	if idx := strings.LastIndex(v, "-r"); idx > 0 && allDigits(v[idx+2:]) {
		v = v[:idx]
	}

	if base, suffix, ok := strings.Cut(v, "_"); ok {
		tag, num, valid := splitAPKPrerelease(suffix)
		if !valid {
			return "", fmt.Errorf("%w: %q", ErrInvalidVersion, raw)
		}
		v = base + "-" + tag + "." + num
	}

	if _, err := parseSemver(v); err != nil {
		return "", fmt.Errorf("%w: %q", ErrInvalidVersion, raw)
	}

	return v, nil
}

func normalizeSemver(raw string) (string, error) {
	v := strings.TrimPrefix(strings.TrimSpace(raw), "v")
	if _, err := parseSemver(v); err != nil {
		return "", fmt.Errorf("%w: %q", ErrInvalidVersion, raw)
	}

	return v, nil
}

// CompareSemver compares two valid SemVer strings, returning -1, 0 or +1.
func CompareSemver(a, b string) int {
	pa, errA := parseSemver(strings.TrimPrefix(a, "v"))
	pb, errB := parseSemver(strings.TrimPrefix(b, "v"))
	if errA != nil || errB != nil {
		return cmp.Compare(a, b)
	}

	if c := cmp.Compare(pa.major, pb.major); c != 0 {
		return c
	}
	if c := cmp.Compare(pa.minor, pb.minor); c != 0 {
		return c
	}
	if c := cmp.Compare(pa.patch, pb.patch); c != 0 {
		return c
	}

	switch {
	case len(pa.pre) == 0 && len(pb.pre) == 0:
		return 0
	case len(pa.pre) == 0:
		return 1
	case len(pb.pre) == 0:
		return -1
	}

	limit := min(len(pa.pre), len(pb.pre))
	for i := range limit {
		if c := comparePreToken(pa.pre[i], pb.pre[i]); c != 0 {
			return c
		}
	}

	return cmp.Compare(len(pa.pre), len(pb.pre))
}

func comparePreToken(a, b string) int {
	na, okA := parseDigits(a)
	nb, okB := parseDigits(b)
	switch {
	case okA && okB:
		return cmp.Compare(na, nb)
	case okA:
		return -1
	case okB:
		return 1
	default:
		return cmp.Compare(a, b)
	}
}

func parseSemver(v string) (semver, error) {
	if v == "" || strings.Contains(v, "+") {
		return semver{}, ErrInvalidVersion
	}

	corePart, prePart, hasPre := strings.Cut(v, "-")
	nums := strings.Split(corePart, ".")
	if len(nums) != 3 {
		return semver{}, ErrInvalidVersion
	}

	major, ok1 := parseDigits(nums[0])
	minor, ok2 := parseDigits(nums[1])
	patch, ok3 := parseDigits(nums[2])
	if !ok1 || !ok2 || !ok3 {
		return semver{}, ErrInvalidVersion
	}

	var pre []string
	if hasPre {
		if prePart == "" {
			return semver{}, ErrInvalidVersion
		}
		pre = strings.Split(prePart, ".")
		for _, tok := range pre {
			if tok == "" || !validPreIdent(tok) {
				return semver{}, ErrInvalidVersion
			}
		}
	}

	return semver{major: major, minor: minor, patch: patch, pre: pre}, nil
}

func splitAPKPrerelease(s string) (tag, num string, ok bool) {
	for _, prefix := range []string{"alpha", "beta", "rc"} {
		if rest, found := strings.CutPrefix(s, prefix); found && allDigits(rest) {
			return prefix, rest, true
		}
	}

	return "", "", false
}

func parseDigits(s string) (int, bool) {
	if !allDigits(s) || (len(s) > 1 && s[0] == '0') {
		return 0, false
	}
	n, err := strconv.Atoi(s)

	return n, err == nil
}

func allDigits(s string) bool {
	if s == "" {
		return false
	}
	for i := range len(s) {
		if s[i] < '0' || s[i] > '9' {
			return false
		}
	}

	return true
}

func validPreIdent(s string) bool {
	if allDigits(s) && len(s) > 1 && s[0] == '0' {
		return false
	}
	for i := range len(s) {
		ch := s[i]
		isAlphaNum := (ch >= '0' && ch <= '9') || (ch >= 'a' && ch <= 'z') || (ch >= 'A' && ch <= 'Z') || ch == '-'
		if !isAlphaNum {
			return false
		}
	}

	return true
}
