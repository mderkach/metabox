# ADR-0108. Run CI integration suites on parallel disposable benches with bounded network retries

- Status: Accepted
- Date: 2026-12-26
- Deciders: repository owner

## Context and problem statement

After [ADR-0054](./ADR-0054-run-ci-checks-as-parallel-jobs-behind-a-summary-job.md) split CI into parallel jobs, the single `integration` job grew to include seven stateful suites in series: `apply-cycle-check`, `TestApplyHTTPOnEphemeralBench` (with a real 60 s confirmation window, [ADR-0067](./ADR-0067-test-http-apply-on-the-disposable-ci-bench.md)), `TestInterceptionScopeOnEphemeralBench` (a second real 60 s confirmation window), `TestCachedRuleSetsOnEphemeralBench`, `reach-check`, `dataplane-check`, `TestDataplaneDiagnosticsOnEphemeralBench`, Chromium installation + live Playwright E2E ([ADR-0075](./ADR-0075-run-end-to-end-scenarios-with-playwright-test-on-the-mock-stand-and-the-live-daemon.md)), and `update-rollback-check` ([ADR-0107](./ADR-0107-self-update-metaboxd-with-a-detached-procd-service-and-apk-rollback.md)).

Across the eight latest successful CI runs on `main` and PRs through `dfae709f` (2026-12-26), `integration` was the critical path in every run with a median duration of 5 min 56 s (range 5 min 31 s to 6 min 09 s), pushing overall CI median wall time to 6 min 17 s. Time-to-first-failure was equally affected: six consecutive failing runs of PR #614 waited 5 min 00 s to 5 min 11 s before `update-rollback-check` even started (30 min 32 s wasted before seeing the failure).

Constraints:

- The `main` branch protection ruleset requires only the summary job `checks`; no individual `integration` context is required.
- Both confirmation-window rollback scenarios must keep the real 60 s confirmation window without introducing product-only test flags ([ADR-0067](./ADR-0067-test-http-apply-on-the-disposable-ci-bench.md)).
- `HTTP Apply` must still be followed by reachability and dataplane checks on the restored fixture ([ADR-0067](./ADR-0067-test-http-apply-on-the-disposable-ci-bench.md), Validation).
- Stateful suites cannot share one running daemon or OpenWrt container concurrently.
- No new external GitHub Actions dependencies or production-code changes are allowed.

Out of scope: changing Go cache keys, path-based skipping, Vitest or Playwright sharding, and release workflow changes.

## Decision drivers

1. Wall-clock time of full CI on PRs and `main`.
2. Time-to-first-failure for late integration checks (`update-rollback-check`, live E2E).
3. Preserving 100% of existing guarantees, including both 60 s confirmation windows and post-Apply fixture restoration verification.
4. Reliability under increased parallel Docker and APK fetches without masking product or checksum failures.
5. Maintainability: no copy-pasted bench-setup YAML across jobs and no new third-party actions.

## Considered options

1. **Split `integration` into four parallel jobs sharing a local composite action, keep real 60 s windows, and run `dataplane-check` in both `integration-apply` and `integration-dataplane`.** Each job boots an isolated disposable bench via `.github/actions/ci-bench`. Transient network failures are retried only for `docker pull` of base images and `curl` downloading the pinned `sing-box-extended` APK (SHA-256 verification, Dockerfile builds, package installs, and tests are never retried). Drawbacks: increases total runner minutes and peak concurrent jobs per CI run (from 7 to 10 before frontend splitting, or 12 together with frontend splitting, against the 20-job GitHub Free concurrency limit). **Chosen**: satisfies all five drivers without weakening any guarantee.
2. **Shorten `-confirm-window` inside the CI bench.** Saves ~100 s inside a single `integration` job, but requires exposing or overriding confirmation-window configuration for tests, still leaves `update-rollback-check` and live E2E waiting behind earlier steps, and weakens end-to-end verification of the production 60 s window ([ADR-0067](./ADR-0067-test-http-apply-on-the-disposable-ci-bench.md)). **Rejected**: conflicts with drivers 2 and 3.
3. **Split `integration` into four jobs without repeating `dataplane-check` after `HTTP Apply`.** Saves ~40 s of runner time on `integration-apply`, but drops the [ADR-0067](./ADR-0067-test-http-apply-on-the-disposable-ci-bench.md) guarantee that `HTTP Apply` restores a clean dataplane fixture. **Rejected**: conflicts with driver 3.
4. **Keep one sequential `integration` job.** Keeps runner usage lower, but retains ~6 min wall time and ~5 min delay before `update-rollback-check` starts. **Rejected**: conflicts with drivers 1 and 2.

## Decision outcome

- Add a local composite action `.github/actions/ci-bench/action.yml` that exports the CI bench environment (`METABOX_BASE_IMAGE`, `OPENWRT_PLATFORM`, `DAEMON_BINARY`), sets up Go, builds the static `metaboxd` binary, pulls `METABOX_BASE_IMAGE` and `alpine:3.23` with up to 3 attempts on transient registry errors, starts the `target` service with `timeout 600 docker compose -f .devcontainer/docker-compose.yml up -d target`, and waits for `http://localhost:8080/healthz`.
- Add `--retry 3 --retry-delay 2 --retry-connrefused` to the `curl` download of `sing-box-extended` in `.devcontainer/target/Dockerfile`; the subsequent `sha256sum -c -` check remains strict with no retry.
- Replace the single `integration` job in `.github/workflows/ci.yml` with four parallel jobs, each gated by `checks` and uploading `docker compose logs target` on failure:
  - `integration-apply`: `apply-cycle-check`, `TestApplyHTTPOnEphemeralBench`, `TestCachedRuleSetsOnEphemeralBench`, `make reach-check`, and `make dataplane-check`;
  - `integration-dataplane`: `TestInterceptionScopeOnEphemeralBench`, `make dataplane-check`, and `TestDataplaneDiagnosticsOnEphemeralBench`;
  - `integration-live`: Node/pnpm/Chromium setup, `@live` Playwright E2E, and `playwright-report-live` upload on failure;
  - `integration-update`: `make update-rollback-check`.
- Update `docs/Verification.md` (`AC-22`) and `docs/Maintaining.md` / `docs/Maintaining.ru.md` to reference the four `integration-*` jobs and `.github/actions/ci-bench/action.yml`.

## Consequences

### Positive

- The critical path of integration testing drops from ~6 min to ~2 min 30 s–2 min 55 s while keeping both real 60 s confirmation windows and full post-Apply dataplane verification.
- `update-rollback-check` and `@live` E2E start within ~40–60 s instead of waiting ~4–5 min behind earlier suites.
- Bench setup lives in one local composite action; OpenWrt base image updates for integration jobs touch one default input instead of four job definitions.

### Negative

- Total runner minutes per CI run increase because four runners build the daemon and start an OpenWrt container, and `dataplane-check` runs twice (once per Apply/Interception bench).
- Peak concurrent jobs per CI run rise, which can introduce runner queuing on GitHub Free (limit 20 concurrent jobs) when multiple PRs run simultaneously.
- Each CI run pulls base images and the pinned fork APK on four runners instead of one.

### Neutral or deferred

- Grouping Go build caches by compatible target architectures, path-based CI skipping, Vitest/MSW optimization, and test sharding remain separate changes evaluated after measuring the new critical path and runner queue wait (`started_at - created_at`).

## Risks and mitigations

| Risk                                                 | Likelihood and impact | Mitigation                                                                                      |
| ---------------------------------------------------- | --------------------- | ----------------------------------------------------------------------------------------------- |
| Runner queueing when two or more PRs run in parallel | Medium, medium impact | Track `started_at - created_at` across runs; defer test sharding until needed                   |
| Transient Docker Hub or GitHub Releases fetch flakes | Medium, medium impact | Bounded 3-attempt retries on `docker pull` and `curl` only; checksum and build errors fail fast |
| Stale OpenWrt base image across benches              | Low, medium impact    | Centralize `base-image` in `.github/actions/ci-bench/action.yml` and document it in Maintaining |

## Compatibility, migration and rollback

No changes to product code, daemon flags, configs, or the `main` branch protection rule (`checks` remains the sole required context). Rollback is a single revert of the PR, restoring the sequential `integration` job and `docs/Verification.md` row.

## Validation

- `make trace-check` confirms `AC-22` points to `integration-apply`, `integration-dataplane`, `integration-live`, and `integration-update` in `.github/workflows/ci.yml`.
- `make docs-check` and `pnpm format:check` pass.
- On CI PR runs, all four `integration-*` jobs start in parallel, `integration-update` starts `Update rollback check` within ~60 s of job start, `integration-apply` and `integration-dataplane` both run 60 s confirmation windows and `dataplane-check`, and `checks` waits for all four jobs.
- Governed files: `.github/actions/ci-bench/action.yml`, `.github/workflows/ci.yml`, `.devcontainer/target/Dockerfile`, `docs/Verification.md`, `docs/Maintaining.md`, `docs/Maintaining.ru.md`.

## Links

- [ADR-0023](./ADR-0023-build-the-bench-from-the-device-firmware.md): test bench base image;
- [ADR-0054](./ADR-0054-run-ci-checks-as-parallel-jobs-behind-a-summary-job.md): parallel CI jobs behind `checks`;
- [ADR-0067](./ADR-0067-test-http-apply-on-the-disposable-ci-bench.md): HTTP Apply integration tests and 60 s confirmation window;
- [ADR-0075](./ADR-0075-run-end-to-end-scenarios-with-playwright-test-on-the-mock-stand-and-the-live-daemon.md): Playwright live E2E;
- [ADR-0107](./ADR-0107-self-update-metaboxd-with-a-detached-procd-service-and-apk-rollback.md): update rollback verification;
- [`.github/actions/ci-bench/action.yml`](../../.github/actions/ci-bench/action.yml), [`.github/workflows/ci.yml`](../../.github/workflows/ci.yml), [`.devcontainer/target/Dockerfile`](../../.devcontainer/target/Dockerfile), [`docs/Maintaining.md`](../Maintaining.md).
