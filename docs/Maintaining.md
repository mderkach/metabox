**English** · [Русский](./Maintaining.ru.md)

# Maintaining

Tasks that need owner access to the repository: releases, the signing key, GitHub Pages, branch rules, sing-box-extended and OpenWrt updates. Build and the test bench: [`Development.md`](./Development.md).

## Release

A release is a `v*` tag on a commit in `main`.

1. Open a PR that changes [`VERSION`](../VERSION) and the version in `apps/web/package.json`.
2. After the merge, tag the merge commit:

   ```sh
   git switch main && git pull --ff-only
   git tag v$(cat VERSION)
   git push origin v$(cat VERSION)
   ```

The [`release`](../.github/workflows/release.yml) workflow then:

- checks that the tag equals `v` plus `VERSION`, and that `apps/web/package.json` has the same version;
- waits for an active `ci.yml` run on the tagged commit ([`wait-for-ci.py`](../.github/scripts/wait-for-ci.py), up to 12 minutes, 30-second grace window before failing on a missing run) and requires the latest `checks` verdict to be `success`;
- builds the package for `aarch64_cortex-a53`, signed with the `APK_SIGN_KEY` secret, and checks the signature against `keys/metabox-release.pem`;
- installs the package with the pinned `sing-box-extended` into the `openwrt/rootfs:aarch64_generic` image under QEMU ([`package-smoke.sh`](../.github/scripts/package-smoke.sh)): apk checks the signature, the binary must be an aarch64 ELF, `/etc/init.d/metaboxd start` must register a command with procd, and the daemon started with that command must answer `/healthz` with the `VERSION` version; after that the check sets `https`, `https_cert` and `https_key` in UCI and expects them in the flags of the next command. There is no procd in the container, so procd respawn, network triggers, the listen addresses taken from netifd (the check sets `listen_addr`) and the `metabox-singbox` service are not covered. The step downloads the fork package from GitHub and its kernel module dependencies from `downloads.openwrt.org`, also on a re-run that restores the bundle;
- publishes a GitHub Release with the package, its sha256, the public key, `install.sh`, and `sing-box-extended.sha256`. A version with a pre-release suffix becomes a prerelease.

Publication of one tag runs one at a time. Before creating the release, the workflow saves the four verified public files as one immutable Actions artifact, named by the tag and the full commit, with a SHA256 manifest bound to the repository and the run ([ADR-0068](./adr/ADR-0068-persist-the-verified-release-bundle-before-publication.md)). The signing key is not in the artifact. The artifact is kept for 90 days, within the repository policy.

The artifact is not a reliable recovery source: on rc.10 ([run 41328436212](https://github.com/mderkach/metabox/actions/runs/41328436212)) the artifact saved by attempt 2 was gone when attempt 3 started, so the re-run stopped with "original verified publication bundle is unavailable". GitHub does not document artifacts across run attempts.

If publication fails, check the artifacts of the original run first (`gh api repos/<owner>/<repo>/actions/runs/<run id>/artifacts`). If the bundle is there, re-run the original workflow run: it restores the saved files, skips the build and signing, and checks the package signature again. If it is not, the re-run fails on purpose and a draft for the tag stays: the owner deletes that draft by hand, then re-runs; the workflow builds and signs a new package. Do not start a new run for the same tag while the draft exists. Publication starts with a draft on the tagged commit, uploads only the missing assets, downloads and compares all four files, then publishes the draft; the package repository skips drafts. The workflow stops without replacing assets when the original artifact is missing or expired, the commit differs, an asset is unexpected or differs, or the release is already published.

Publication regression tests, including a retry from a clean workspace, mock GitHub responses: `python3 .github/tests/test_release_publish.py`.

The [`apk repository`](../.github/workflows/apk-repo.yml) workflow then rebuilds the package repository from every release and deploys it to GitHub Pages. It also copies `install.sh` from the newest release to `https://mderkach.github.io/metabox/install.sh`, and copies each channel's newest `sing-box-extended.sha256` and `release-notes.md` (from the GitHub Release body) to `site/apk/{stable,testing}/`. If a deploy failed, run this workflow by hand from the Actions tab; no new tag is needed.

The repository has two channels. `testing` has releases with pre-release suffixes too, `stable` has only versions without a pre-release suffix.

Retention: each channel keeps the newest 10 versions (`RETAIN` in the workflow), because a package is about 5.5 MB and Pages is limited to 1 GB. `testing` also keeps the newest stable version even if 10 newer prereleases exist, so the version `stable` points at is never dropped. Older packages leave the index and the site on the next deploy; their GitHub Releases are not touched, and raising `RETAIN` and re-running the workflow brings them back.

### GitHub Pages

Enable Pages once, with the "GitHub Actions" source. The [`apk repository`](../.github/workflows/apk-repo.yml) workflow deploys both the VitePress documentation site (`apps/docs/`) and the signed `apk` repository + `install.sh` in one artifact — on releases (`v*` tags) and on `main` pushes touching `apps/docs/**` or `openspec/specs/**`. Ensure the `github-pages` environment admits both `main` and `v*` tags:

```sh
gh api -X POST repos/mderkach/metabox/pages -f build_type=workflow
gh api -X POST repos/mderkach/metabox/environments/github-pages/deployment-branch-policies -f name='v*' -f type=tag
```

### Russian OpenSpec translations

Canonical specifications live in English under `openspec/specs/<domain>/spec.md` and are rendered on the site directly by [`apps/docs/specs/[domain].paths.ts`](../apps/docs/specs/%5Bdomain%5D.paths.ts). Derived Russian pages live under `apps/docs/ru/specs/<domain>.md` and are verified by `make docs-check` ([ADR-0104](./adr/ADR-0104-build-the-docs-site-with-vitepress-and-verify-spec-translations.md)).

To add or refresh a Russian specification page:

1. Read `openspec/specs/<domain>/spec.md` and follow the Russian terminology in [`apps/web/docs/guides/Glossary.md`](../apps/web/docs/guides/Glossary.md).
2. Write or update `apps/docs/ru/specs/<domain>.md`: keep every requirement ID (`AC-N`, `NFR-N`) and keep the visible Russian notice naming `openspec/specs/<domain>/spec.md` and stating that the English specification prevails.
3. Compute the LF-normalized SHA-256 of the English source and set `source` and `source_sha256` in YAML frontmatter:

   ```sh
   python3 -I .github/scripts/docs-check.py --hash openspec/specs/<domain>/spec.md
   ```

4. If `<domain>` was previously untranslated, remove it from `UNTRANSLATED_ALLOWLIST` in [`.github/scripts/docs-check.py`](../.github/scripts/docs-check.py) and link it from [`apps/docs/ru/specs/index.md`](../apps/docs/ru/specs/index.md).
5. Verify the freshness check and site build before committing:

   ```sh
   make docs-check
   pnpm --filter docs run docs:build
   ```

### Signing key

Generate it once, on your own machine, outside the repository. The private key goes only into the repository secret. It is never committed and never put on a router.

```sh
mkdir -p ~/.config/metabox keys
(umask 077 && openssl ecparam -name prime256v1 -genkey -noout -out ~/.config/metabox/release.key)
openssl ec -in ~/.config/metabox/release.key -pubout -out keys/metabox-release.pem
gh secret set APK_SIGN_KEY < ~/.config/metabox/release.key
```

`keys/metabox-release.pem` must reach `main` through a PR before the first tag, otherwise the release fails. If the private key is lost or leaked, create a new pair and replace the public key on every router.

## Branch rule

Changes reach `main` only through a PR. A repository rule blocks the merge until the `checks` CI job passes; `checks` enforces the required jobs for the PR scope (`docs-only`, `version-only`, or `full`, where `full` includes all `integration-*` bench jobs). The rule stores the job name, so renaming `checks` in `ci.yml` requires editing the rule in the same change. Otherwise the merge waits for a check that no longer exists.

## Workflow actions

Every external action in `.github/workflows/` is pinned to a commit SHA with the tag in a trailing comment (`uses: actions/checkout@<sha> # v5`). A tag can be moved; a SHA cannot. To update one, resolve the new tag with `gh api repos/<owner>/<repo>/git/ref/tags/<tag>` (for an annotated tag, `type` is `tag`: dereference it with `git/tags/<sha>`), then change the SHA and the comment together.

## sing-box-extended updates

The config schema is generated from the sing-box-extended version pinned in `tools/schemagen/go.mod`.

The [`fork release watch`](../.github/workflows/fork-release-watch.yml) workflow runs daily and by hand (`dry_run` prints the diff and pushes nothing). When a new sing-box-extended release appears, it updates the pin, regenerates the schema with `make schema` and opens a PR from the `build/bump-sing-box-extended` branch. It never overwrites an existing branch with another version: review and merge or delete that branch first. If the branch holds the latest version but has no PR (for example, the PR step failed after the push), the next run opens the PR from that branch, or fails when it cannot; it does not finish green without a PR.

The workflow needs the `FORK_BUMP_TOKEN` secret, a token with write access to `contents` and `pull requests`. A PR opened with the default `GITHUB_TOKEN` does not trigger CI, so the required checks would never run. Without the secret the workflow fails before pushing anything, except in `dry_run`. The default token also cannot open PRs unless the repository setting "Allow GitHub Actions to create and approve pull requests" is on (Settings, Actions, General); that is how the first run failed with "GitHub Actions is not permitted to create or approve pull requests".

The workflow logic is tested offline by `bash .github/scripts/fork-release-check.test.sh`, which CI also runs.

### Reviewing a bump PR

The generator and the panel depend on fork internals that the tests do not cover completely. Before merging a bump PR, go through the fork diff linked in the PR body and check:

- **Types under build tags.** The generator reads which node type needs which build tag from the fork's `include/` sources (`tools/schemagen/gates.go`, [ADR-0030](./adr/ADR-0030-read-the-build-composition-from-the-binary-and-the-fork-sources.md)). `TestBuildGates` checks known cases, not completeness. Compare new or changed `//go:build` lines in `include/` with `BUILD_TAG_OF_TYPE` in the schema diff.
- **Options under build tags.** The `optionGates` table in `tools/schemagen/optiongates.go` is written by hand. Generation fails when a listed stub file moves or changes its condition, but an option that a new stub gates goes unnoticed. For each new `//go:build !with_*` stub outside `include/` that gates a config option, add an entry to `optionGates`; the type check then requires a detector in `OPTION_FINDERS` (`apps/web/src/entities/Config/model/Config.build.ts`).
- **`with_purego`.** `SCHEMA_TAGS` in the `Makefile` adds `with_purego` to the fork's `release/DEFAULT_BUILD_TAGS`; without it `with_naive_outbound` links cronet's `libcronet.a`, which GNU ld on CI rejects. The schema must stay byte-identical to the one generated without the tag: on a machine whose linker accepts cronet (macOS does), `make schema SCHEMA_TAGS="$(cat <fork module dir>/release/DEFAULT_BUILD_TAGS)"` must leave `generated.ts` unchanged. If the fork starts registering types that depend on cgo, the tag has to go.
- **`go:linkname` in `common/force_close`.** The fork links unexported symbols of `golang.org/x/net/http2` and `net/http` with `//go:linkname`, in file variants for `!go1.27`, `go1.27 && badlinkname` and `go1.27 && !badlinkname` (`badlinkname` comes from the fork tags). The symbols are internal to Go: when the fork or the Go version in `.go-version` changes, a missing or stale variant fails `make test-schemagen` at link time.
- **String constants.** `constantStrings` in `tools/schemagen/types.go` reads the fork's `constant` package with `go/parser.ParseDir`, which ignores build tags (see the exception in `.golangci.yml`). This is correct while only boolean constants there depend on tags. If the fork adds a tag-dependent variant of a file with string constants, switch the function to `golang.org/x/tools/go/packages`.
- **Rule provider endpoints.** The Clash API rule providers are a stub in the fork (`experimental/clashapi/ruleprovider.go`): `GET /providers/rules` returns an empty list, and every `/providers/rules/{name}` request answers 404. A `remote` rule set is refreshed only by its `update_interval` or a service restart. If the fork implements these endpoints, open an issue for a refresh action on the Rule sets screen.

### The version installed on routers

The workflow does not change the version installed on routers and on the test bench: that follows the build tested on a real router. [`install.sh`](../install.sh) pins it in `SINGBOX_VERSION` and `SINGBOX_SHA256`, and checks the downloaded package against that hash. To move to a new version, change in one commit:

- `sing-box-extended.sha256`: the file name carries the version, the line the hash; the test bench reads this file;
- `SINGBOX_VERSION` and `SINGBOX_SHA256` in `install.sh` (`make singbox-pin-check` compares them with the file);
- the tested version in the README and the examples in `docs/Development.md`.

The file has a line for `aarch64_cortex-a53` (the router), `aarch64_generic` (the public-rootfs bench) and `x86_64` (the CI bench). The sha256 is the `digest` of the release asset; use the other arch suffix for the other lines:

```sh
gh api repos/shtorm-7/sing-box-extended/releases/tags/v<version> --jq '.assets[] | select(.name | endswith("openwrt_aarch64_cortex-a53.apk")) | .digest'
```

The install script decision: [ADR-0058](./adr/ADR-0058-install-on-a-clean-router-with-a-script-on-top-of-the-apk-repository.md).

## OpenWrt updates

The test bench and CI follow the OpenWrt release of the target device ([ADR-0023](./adr/ADR-0023-build-the-bench-from-the-device-firmware.md)). The release is pinned in several places; change them in one commit:

- `DEVICE_IMAGE_URL` in `.devcontainer/target/device-base/Dockerfile`: the sysupgrade image of the device firmware that `make stand-base` extracts the bench base from;
- the public rootfs of the local bench, `openwrt/rootfs:aarch64_generic-<release>`: `METABOX_BASE_IMAGE` in the `Makefile`, `BASE_IMAGE` in `.devcontainer/docker-compose.yml` and `.devcontainer/target/Dockerfile`, and the bench variables table in `docs/Development.md` and `docs/Development.ru.md`;
- the CI bench base, `openwrt/rootfs:x86-64-<release>`: `base-image` in `.github/actions/ci-bench/action.yml` and `METABOX_BASE_IMAGE` of the `dev-stand` job in `.github/workflows/ci.yml`.

Before merging, check:

- `make stand-base` builds. The root file system is found in the sysupgrade image by the squashfs magic; if the image format changes, the build fails with an error naming the image URL.
- The `integration-*` CI jobs pass on the new rootfs.
- The new release still uses apk: `install.sh` and the package require it. When the supported OpenWrt branch changes, update the requirements and the badge in `README.md` and `README.ru.md`.

The base is extracted from a sysupgrade image because OpenWrt publishes no docker image for `aarch64_cortex-a53`. If one appears, replacing the extraction is a new decision with its own ADR.
