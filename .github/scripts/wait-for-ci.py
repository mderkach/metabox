#!/usr/bin/env python3
"""Waits for CI (`ci.yml`) on a tagged commit and verifies the final `checks` verdict.

`checks` is created only after all of its upstream jobs finish, so this script watches
the `ci.yml` workflow run for the commit SHA while it is queued or running, then requires
the latest `checks` check run to conclude with `success`.
"""
import argparse
import json
import os
import subprocess
import sys
import time

ACTIVE_STATUSES = frozenset({"queued", "in_progress", "waiting", "requested", "pending"})
MISSING_GRACE_SECONDS = 30


def gh_api_json(endpoint: str) -> dict:
    proc = subprocess.run(
        ["gh", "api", endpoint],
        capture_output=True,
        text=True,
        check=True,
    )
    return json.loads(proc.stdout)


def latest_check_verdict(check_runs: list[dict]) -> tuple[str | None, str | None]:
    if not check_runs:
        return None, None
    ordered = sorted(check_runs, key=lambda r: r.get("started_at") or r.get("completed_at") or "")
    last = ordered[-1]
    return last.get("status"), last.get("conclusion")


def latest_workflow_run(workflow_runs: list[dict]) -> dict | None:
    if not workflow_runs:
        return None
    ordered = sorted(workflow_runs, key=lambda r: r.get("created_at") or "")
    return ordered[-1]


def evaluate_state(
    workflow_runs: list[dict],
    check_runs: list[dict],
    *,
    elapsed: float,
    missing_grace: float = MISSING_GRACE_SECONDS,
) -> tuple[str, str]:
    """Returns `(decision, message)` where decision is `pass`, `wait`, or `fail`."""
    check_status, check_conclusion = latest_check_verdict(check_runs)
    run = latest_workflow_run(workflow_runs)

    if run is not None:
        run_status = run.get("status")
        run_conclusion = run.get("conclusion")
        run_id = run.get("id")
        if run_status in ACTIVE_STATUSES:
            return "wait", f"ci.yml run {run_id} is {run_status}"
        if run_status == "completed":
            if run_conclusion == "success" and check_status == "completed" and check_conclusion == "success":
                return "pass", f"checks: success (ci.yml run {run_id})"
            if run_conclusion == "success" and check_status in (None, *ACTIVE_STATUSES):
                return "wait", f"ci.yml run {run_id} succeeded, waiting for checks status"
            return (
                "fail",
                f"ci.yml run {run_id} concluded with {run_conclusion!r} "
                f"(checks: {check_conclusion or check_status or 'missing'})",
            )

    if check_status == "completed" and check_conclusion == "success":
        return "pass", "checks: success"
    if check_status in ACTIVE_STATUSES:
        return "wait", f"checks is {check_status}"
    if elapsed < missing_grace:
        return "wait", "waiting for ci.yml run to appear"
    return (
        "fail",
        f"no active or green ci.yml run found (checks: {check_conclusion or check_status or 'missing'})",
    )


def wait_for_ci(
    repo: str,
    sha: str,
    *,
    timeout_seconds: float = 720,
    poll_seconds: float = 15,
    missing_grace: float = MISSING_GRACE_SECONDS,
    fetch=gh_api_json,
    sleep=time.sleep,
    monotonic=time.monotonic,
) -> tuple[bool, str]:
    start = monotonic()
    runs_endpoint = f"repos/{repo}/actions/workflows/ci.yml/runs?head_sha={sha}&per_page=20"
    checks_endpoint = f"repos/{repo}/commits/{sha}/check-runs?check_name=checks"

    while True:
        elapsed = monotonic() - start
        runs_payload = fetch(runs_endpoint)
        checks_payload = fetch(checks_endpoint)
        decision, message = evaluate_state(
            runs_payload.get("workflow_runs") or [],
            checks_payload.get("check_runs") or [],
            elapsed=elapsed,
            missing_grace=missing_grace,
        )
        if decision == "pass":
            return True, message
        if decision == "fail":
            return False, message
        if elapsed >= timeout_seconds:
            return False, f"timed out after {int(timeout_seconds)}s ({message})"
        print(f"waiting: {message} ({int(elapsed)}s elapsed)", flush=True)
        sleep(min(poll_seconds, max(1.0, timeout_seconds - elapsed)))


def main() -> int:
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--repo", default=os.environ.get("GITHUB_REPOSITORY", ""))
    parser.add_argument("--sha", default=os.environ.get("GITHUB_SHA", ""))
    parser.add_argument("--timeout-seconds", type=float, default=720)
    parser.add_argument("--poll-seconds", type=float, default=15)
    args = parser.parse_args()

    if not args.repo or not args.sha:
        print("::error::GITHUB_REPOSITORY and GITHUB_SHA are required", file=sys.stderr)
        return 1

    ok, message = wait_for_ci(
        args.repo,
        args.sha,
        timeout_seconds=args.timeout_seconds,
        poll_seconds=args.poll_seconds,
    )
    if not ok:
        print(
            f"::error::{message} for {args.sha}; re-run this workflow once CI on main is green",
            file=sys.stderr,
        )
        return 1
    print(message)
    return 0


if __name__ == "__main__":
    sys.exit(main())
