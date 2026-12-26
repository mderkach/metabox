#!/usr/bin/env python3
"""Classifies PR changes into CI execution scopes and verifies `checks` verdicts.

Scopes:
  - `docs-only`: only Markdown documentation/specification files changed.
  - `version-only`: only `VERSION` and/or the `"version"` field in `apps/web/package.json` changed.
  - `full`: everything else, including all non-PR events and any error/empty diff (fail-closed).
"""
import argparse
import json
import os
from pathlib import Path
import re
import subprocess
import sys

ROOT = Path(__file__).resolve().parents[2]
ROOT_MD = re.compile(r"^[^/]+\.md$")
OPENSPEC_CHANGE_META = re.compile(r"^openspec/changes/(?:archive/)?[^/]+/\.openspec\.yaml$")
DOCS_MD_PREFIXES = (
    "docs/",
    "openspec/",
    "apps/docs/",
    "apps/metaboxd/docs/",
    "apps/web/docs/",
)
VERSION_FILES = frozenset({"VERSION", "apps/web/package.json"})

REQUIRED_JOBS = {
    "full": (
        "go",
        "schemagen",
        "web",
        "web-tests",
        "web-browser",
        "e2e-mock",
        "integration-apply",
        "integration-dataplane",
        "integration-live",
        "integration-update",
        "dev-stand",
        "package",
    ),
    "docs-only": ("docs-fast",),
    "version-only": ("go", "web", "package"),
}


def is_docs_only_path(path: str) -> bool:
    if OPENSPEC_CHANGE_META.match(path):
        return True
    if not path.endswith(".md"):
        return False
    if ROOT_MD.match(path):
        return True
    return any(path.startswith(prefix) for prefix in DOCS_MD_PREFIXES)


def is_only_package_version_change(base_text: str | None, head_text: str | None) -> bool:
    if base_text is None or head_text is None:
        return False
    try:
        base_obj = json.loads(base_text)
        head_obj = json.loads(head_text)
    except json.JSONDecodeError:
        return False
    if not isinstance(base_obj, dict) or not isinstance(head_obj, dict):
        return False
    if not isinstance(base_obj.get("version"), str) or not isinstance(head_obj.get("version"), str):
        return False
    base_rest = {k: v for k, v in base_obj.items() if k != "version"}
    head_rest = {k: v for k, v in head_obj.items() if k != "version"}
    return base_rest == head_rest


def is_valid_version_file(head_text: str | None) -> bool:
    if head_text is None:
        return False
    lines = head_text.splitlines()
    return len(lines) == 1 and bool(lines[0].strip()) and " " not in lines[0].strip()


def classify_paths(
    paths: list[str],
    *,
    read_file=None,
) -> str:
    """Returns `docs-only`, `version-only`, or `full`. Always fails closed to `full`."""
    if not paths:
        return "full"
    if all(is_docs_only_path(p) for p in paths):
        return "docs-only"
    if set(paths).issubset(VERSION_FILES) and read_file is not None:
        if "VERSION" in paths and not is_valid_version_file(read_file("head", "VERSION")):
            return "full"
        if "apps/web/package.json" in paths:
            base_pkg = read_file("base", "apps/web/package.json")
            head_pkg = read_file("head", "apps/web/package.json")
            if not is_only_package_version_change(base_pkg, head_pkg):
                return "full"
        return "version-only"
    return "full"


def git_changed_paths(root: Path, base: str, head: str) -> list[str]:
    proc = subprocess.run(
        ["git", "diff", "--name-only", "-z", f"{base}...{head}"],
        cwd=root,
        capture_output=True,
        check=True,
    )
    return [entry.decode("utf-8", errors="surrogateescape") for entry in proc.stdout.split(b"\0") if entry]


def git_show_file(root: Path, ref: str, path: str) -> str | None:
    proc = subprocess.run(
        ["git", "show", f"{ref}:{path}"],
        cwd=root,
        capture_output=True,
    )
    if proc.returncode != 0:
        return None
    return proc.stdout.decode("utf-8", errors="replace")


def verify_checks(scope: str, needs: dict[str, dict[str, object]]) -> list[str]:
    """Returns a list of failure reasons; empty list means the CI run passed."""
    errors: list[str] = []
    changes_result = (needs.get("changes") or {}).get("result")
    if changes_result != "success":
        errors.append(f"changes job ended with {changes_result!r}, expected 'success'")
    if scope not in REQUIRED_JOBS:
        errors.append(f"unknown CI scope {scope!r}")
        return errors
    for job, info in sorted(needs.items()):
        result = (info or {}).get("result")
        if result in ("failure", "cancelled"):
            errors.append(f"job {job!r} ended with {result!r}")
    for job in REQUIRED_JOBS[scope]:
        result = (needs.get(job) or {}).get("result")
        if result != "success":
            errors.append(f"required job {job!r} for scope {scope!r} ended with {result!r}")
    return errors


def main() -> int:
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--root", type=Path, default=ROOT)
    parser.add_argument("--base", help="Base commit SHA for pull_request diff")
    parser.add_argument("--head", help="Head commit SHA for pull_request diff")
    parser.add_argument("--verify-checks", action="store_true", help="Verify needs JSON against required jobs")
    parser.add_argument("--scope", help="Resolved CI scope for --verify-checks")
    args = parser.parse_args()

    if args.verify_checks:
        scope = args.scope or os.environ.get("CI_SCOPE", "")
        raw = os.environ.get("NEEDS_JSON", "{}")
        needs = json.loads(raw)
        errors = verify_checks(scope, needs)
        if errors:
            for err in errors:
                print(f"::error::{err}", file=sys.stderr)
            return 1
        print(f"checks passed for scope={scope}")
        return 0

    if not args.base or not args.head:
        print("full")
        return 0

    try:
        paths = git_changed_paths(args.root, args.base, args.head)
    except subprocess.CalledProcessError as exc:
        print(f"::warning::git diff failed ({exc}); falling back to full scope", file=sys.stderr)
        print("full")
        return 0

    def reader(which: str, rel: str) -> str | None:
        return git_show_file(args.root, args.base if which == "base" else args.head, rel)

    print(classify_paths(paths, read_file=reader))
    return 0


if __name__ == "__main__":
    sys.exit(main())
