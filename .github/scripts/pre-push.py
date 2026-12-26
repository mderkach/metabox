#!/usr/bin/env python3
"""Runs scoped local pre-push checks based on the files changed in the push range.

Set `METABOX_FULL_PREPUSH=1` to force the full check suite regardless of changed paths.
Unknown or shared files always fail closed to the full suite.
"""
from concurrent.futures import ThreadPoolExecutor, as_completed
import json
import os
from pathlib import Path
import re
import subprocess
import sys
import time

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

# Check commands keyed by logical check name.
CHECKS: dict[str, list[str]] = {
    "format": ["pnpm", "format:check"],
    "trace": ["make", "trace-check"],
    "docs": ["make", "docs-check"],
    "harness": ["make", "harness-check"],
    "specs": ["pnpm", "spec:check"],
    "lint-css": ["pnpm", "--filter", "web", "lint:css"],
    "design": ["pnpm", "--filter", "web", "check:design"],
    "lint-js": ["pnpm", "lint"],
    "lint-go": ["make", "lint"],
    "lint-go-daemon": ["make", "lint-daemon"],
    "types": ["pnpm", "--filter", "web", "build"],
    "tests-full": ["make", "test"],
    "tests-web": ["pnpm", "--filter", "web", "test"],
    "tests-daemon": ["sh", "-eu", "-c", "cd apps/metaboxd && go test ./..."],
    "tests-daemon-contracts": [
        "pnpm",
        "--filter",
        "web",
        "exec",
        "vitest",
        "run",
        "--project",
        "tooling",
        "tools/mockStand.test.js",
        "tools/vocabulary.test.ts",
    ],
    "pre-push-tests": ["python3", "-I", ".github/tests/test_pre_push.py"],
}

# Stages avoid running heavy CPU-bound builds and test suites concurrently on a laptop.
STAGE_ORDER: tuple[tuple[str, ...], ...] = (
    ("format", "trace", "docs", "harness", "specs", "lint-css", "design", "pre-push-tests"),
    ("lint-js", "lint-go", "lint-go-daemon"),
    ("types", "tests-daemon", "tests-daemon-contracts"),
    ("tests-web", "tests-full"),
)


def is_docs_path(path: str) -> bool:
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
    return {k: v for k, v in base_obj.items() if k != "version"} == {
        k: v for k, v in head_obj.items() if k != "version"
    }


def select_checks(
    paths: list[str],
    *,
    force_full: bool = False,
    read_file=None,
) -> tuple[str, set[str]]:
    """Returns `(scope_label, check_names)` for the changed file set."""
    full_checks = {
        "format",
        "trace",
        "docs",
        "harness",
        "specs",
        "lint-css",
        "design",
        "lint-js",
        "lint-go",
        "types",
        "tests-full",
    }
    if force_full or not paths:
        return "full", full_checks

    if all(is_docs_path(p) for p in paths):
        return "docs", {"format", "trace", "docs", "harness", "specs"}

    if set(paths).issubset(VERSION_FILES) and read_file is not None:
        if "apps/web/package.json" in paths:
            if not is_only_package_version_change(
                read_file("base", "apps/web/package.json"),
                read_file("head", "apps/web/package.json"),
            ):
                return "full", full_checks
        return "version", {"format", "trace", "docs"}

    has_fe = False
    has_daemon = False
    has_docs = False
    has_prepush = False

    for path in paths:
        if is_docs_path(path):
            has_docs = True
        elif path.startswith("apps/web/") and path != "apps/web/package.json":
            has_fe = True
        elif path.startswith("apps/metaboxd/") and not path.endswith(("go.mod", "go.sum")):
            has_daemon = True
        elif path in ("lefthook.yml", ".github/scripts/pre-push.py", ".github/tests/test_pre_push.py"):
            has_prepush = True
        else:
            return "full", full_checks

    if has_prepush and not (has_fe or has_daemon):
        checks = {"format", "trace", "pre-push-tests"}
        if has_docs:
            checks.update({"docs", "harness", "specs"})
        return "pre-push", checks

    selected: set[str] = {"format", "trace"}
    if has_docs:
        selected.update({"docs", "harness", "specs"})
    if has_prepush:
        selected.add("pre-push-tests")
    if has_fe:
        selected.update({"lint-js", "lint-css", "design", "types", "tests-web"})
    if has_daemon:
        selected.update({"lint-go-daemon", "tests-daemon", "tests-daemon-contracts"})

    parts = [p for p, flag in (("fe", has_fe), ("daemon", has_daemon), ("docs", has_docs)) if flag]
    return "+".join(parts) or "full", selected


def resolve_base_ref(root: Path) -> str | None:
    for candidate in ("@{u}", "origin/main", "main"):
        proc = subprocess.run(
            ["git", "merge-base", "HEAD", candidate],
            cwd=root,
            capture_output=True,
            text=True,
        )
        if proc.returncode == 0 and proc.stdout.strip():
            return proc.stdout.strip()
    return None


def changed_paths(root: Path, base: str) -> list[str]:
    proc = subprocess.run(
        ["git", "diff", "--name-only", "-z", f"{base}..HEAD"],
        cwd=root,
        capture_output=True,
        check=True,
    )
    return [entry.decode("utf-8", errors="surrogateescape") for entry in proc.stdout.split(b"\0") if entry]


def git_show_file(root: Path, ref: str, path: str) -> str | None:
    proc = subprocess.run(["git", "show", f"{ref}:{path}"], cwd=root, capture_output=True)
    if proc.returncode != 0:
        return None
    return proc.stdout.decode("utf-8", errors="replace")


def check_version_consistency(root: Path) -> str | None:
    version = (root / "VERSION").read_text(encoding="utf-8").strip()
    pkg = json.loads((root / "apps/web/package.json").read_text(encoding="utf-8"))
    if pkg.get("version") != version:
        return f"VERSION ({version}) does not match apps/web/package.json ({pkg.get('version')})"
    return None


def run_one(root: Path, name: str) -> tuple[str, int, float, str]:
    start = time.monotonic()
    proc = subprocess.run(
        CHECKS[name],
        cwd=root,
        stdin=subprocess.DEVNULL,
        stdout=subprocess.PIPE,
        stderr=subprocess.STDOUT,
        text=True,
    )
    return name, proc.returncode, time.monotonic() - start, proc.stdout


def main() -> int:
    force_full = os.environ.get("METABOX_FULL_PREPUSH") == "1"
    base = None if force_full else resolve_base_ref(ROOT)
    paths: list[str] = []
    if base is not None:
        try:
            paths = changed_paths(ROOT, base)
        except subprocess.CalledProcessError:
            paths = []

    def reader(which: str, rel: str) -> str | None:
        if base is None:
            return None
        return git_show_file(ROOT, base if which == "base" else "HEAD", rel)

    scope, selected = select_checks(paths, force_full=force_full, read_file=reader)
    if scope == "version":
        err = check_version_consistency(ROOT)
        if err:
            print(f"[pre-push] FAIL version-consistency: {err}", file=sys.stderr)
            return 1

    print(f"[pre-push] scope={scope} ({len(paths)} changed files) -> {', '.join(sorted(selected))}")
    overall_start = time.monotonic()
    failed: list[tuple[str, int, str]] = []

    for stage in STAGE_ORDER:
        stage_jobs = [job for job in stage if job in selected]
        if not stage_jobs:
            continue
        with ThreadPoolExecutor(max_workers=len(stage_jobs)) as pool:
            futures = [pool.submit(run_one, ROOT, job) for job in stage_jobs]
            for fut in as_completed(futures):
                name, code, elapsed, output = fut.result()
                mark = "OK" if code == 0 else f"FAIL({code})"
                print(f"  {mark:8s} {name:24s} ({elapsed:.1f}s)")
                if code != 0:
                    failed.append((name, code, output))
        if failed:
            break

    total = time.monotonic() - overall_start
    if failed:
        for name, code, output in failed:
            print(f"\n--- {name} failed (exit {code}) ---\n{output}", file=sys.stderr)
        print(f"[pre-push] failed in {total:.1f}s", file=sys.stderr)
        return 1

    print(f"[pre-push] passed in {total:.1f}s")
    return 0


if __name__ == "__main__":
    sys.exit(main())
