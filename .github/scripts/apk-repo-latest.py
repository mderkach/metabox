#!/usr/bin/env python3
"""Select the highest SemVer release tag for an apk repository channel."""

from collections.abc import Iterable
import re
import sys

_PRE_IDENT_RE = re.compile(r"^[0-9A-Za-z-]+$")


def _parse_digits(token: str) -> int | None:
    if not token or not token.isascii() or not token.isdigit():
        return None
    if len(token) > 1 and token[0] == "0":
        return None
    return int(token)


def parse_semver(raw: str) -> tuple[int, int, int, tuple[str, ...]] | None:
    version = raw.strip()
    if version.startswith("v"):
        version = version[1:]
    if not version or "+" in version:
        return None

    if "-" in version:
        core_part, pre_part = version.split("-", 1)
        has_pre = True
    else:
        core_part, pre_part = version, ""
        has_pre = False

    nums = core_part.split(".")
    if len(nums) != 3:
        return None
    major = _parse_digits(nums[0])
    minor = _parse_digits(nums[1])
    patch = _parse_digits(nums[2])
    if major is None or minor is None or patch is None:
        return None

    pre: tuple[str, ...] = ()
    if has_pre:
        if not pre_part:
            return None
        tokens = pre_part.split(".")
        for token in tokens:
            if not token or not _PRE_IDENT_RE.fullmatch(token):
                return None
            if token.isdigit() and len(token) > 1 and token[0] == "0":
                return None
        pre = tuple(tokens)

    return major, minor, patch, pre


def semver_sort_key(
    parsed: tuple[int, int, int, tuple[str, ...]],
) -> tuple[int, int, int, int, tuple[tuple[int, int, str], ...]]:
    major, minor, patch, pre = parsed
    pre_key = tuple(
        (0, int(token), "") if token.isdigit() else (1, 0, token)
        for token in pre
    )
    return major, minor, patch, 1 if not pre else 0, pre_key


def select_latest_tag(tags: Iterable[str], channel: str) -> str | None:
    if channel not in ("stable", "testing"):
        raise ValueError(f"unsupported channel: {channel}")

    best_tag: str | None = None
    best_key: tuple[int, int, int, int, tuple[tuple[int, int, str], ...]] | None = None

    for raw in tags:
        tag = raw.strip()
        if not tag:
            continue
        parsed = parse_semver(tag)
        if parsed is None:
            continue
        if channel == "stable" and parsed[3]:
            continue
        key = semver_sort_key(parsed)
        if best_key is None or key > best_key:
            best_key = key
            best_tag = tag

    return best_tag


def main(argv: list[str]) -> int:
    if len(argv) != 2 or argv[1] not in ("stable", "testing"):
        print("usage: apk-repo-latest.py <stable|testing>", file=sys.stderr)
        return 2
    latest = select_latest_tag(sys.stdin, argv[1])
    if latest is not None:
        print(latest)
    return 0


if __name__ == "__main__":
    raise SystemExit(main(sys.argv))
