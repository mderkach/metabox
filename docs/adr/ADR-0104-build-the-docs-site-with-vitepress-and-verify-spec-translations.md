# ADR-0104. Build the documentation site with VitePress and verify Russian spec translations by source hash

- Status: Accepted
- Date: 2026-12-09
- Deciders: repository owner

## Context and problem statement

[ADR-0081](./ADR-0081-keep-behaviour-specs-and-changes-in-openspec.md) moved built acceptance criteria (AC) and non-functional requirements (NFR) into English OpenSpec files under `openspec/specs/<domain>/spec.md` (27 domain files on 2026-12-09). It decided that canonical specifications stay in English, that the documentation site will publish derived Russian translations carrying a hash of their English source and a notice that the English text prevails, and that a check will fail when an English source changes without a translation refresh. The site engine, the deployment mechanics, and the freshness check were deferred to issue [#495](https://github.com/mderkach/metabox/issues/495), with Simple Routes ([`openspec/specs/simple-routes/spec.md`](../../openspec/specs/simple-routes/spec.md), `AC-115`–`AC-119`, `AC-129`, `AC-131`) required in the initial publication.

Repository facts and constraints on 2026-12-09:

- **Toolchain.** The JavaScript workspace uses Node.js `24.22.3`, `pnpm@12.21.0` with `saveExact: true` ([`pnpm-workspace.yaml`](../../pnpm-workspace.yaml)), Vite `8.3.8` (Rolldown bundler) in `apps/web`, and VoidZero's `oxlint` and `oxfmt` at the root ([`package.json`](../../package.json)). The owner requested a fast static documentation engine aligned with the Vite and VoidZero ecosystem.
- **Panel isolation.** `apps/web` builds the router single-page application (SPA) embedded into the Go daemon binary through `go:embed` ([ADR-0003](./ADR-0003-embed-the-spa-from-a-staging-directory.md)). Documentation dependencies and static pages must not enter `apps/web` or the router binary.
- **Single GitHub Pages deployment.** GitHub Pages serves one static root per repository at `https://mderkach.github.io/metabox/`, limited to 1 GB. [ADR-0057](./ADR-0057-publish-the-apk-repository-on-github-pages-rebuilt-from-releases.md) and [ADR-0058](./ADR-0058-install-on-a-clean-router-with-a-script-on-top-of-the-apk-repository.md) already deploy `site/apk/stable/`, `site/apk/testing/`, and `site/install.sh` through [`.github/workflows/apk-repo.yml`](../../.github/workflows/apk-repo.yml) using `actions/upload-pages-artifact` and `actions/deploy-pages`. Because `actions/deploy-pages` replaces the entire published root on every run, a separate documentation workflow would delete `/apk/` and `/install.sh`, while a release run without the documentation build would delete the documentation site.
- **OpenSpec directory layout.** [`openspec/config.yaml`](../../openspec/config.yaml) forbids editing translations inside `openspec/`, and `openspec validate --specs` expects `openspec/specs/<domain>/spec.md` to contain English specification structure (`### Requirement:`, `SHALL`, `#### Scenario:`).
- **Code reference check.** [`.github/scripts/trace-check.py`](../../.github/scripts/trace-check.py) rejects literal `ADR-NNNN`, `AC-N`, `NFR-N`, `UX-N`, and `PRD` identifiers in tracked non-Markdown files ([ADR-0076](./ADR-0076-link-requirements-to-their-checks-not-code-to-documents.md)).

In scope: choosing the documentation static site generator (SSG), defining how the site coexists with the `apk` repository and `install.sh` on GitHub Pages, and defining the storage format and freshness check for derived Russian OpenSpec pages. Out of scope: translating all 27 existing specification domains in one pull request, automatic machine translation in continuous integration (CI), and migrating repository maintainer guides (`CONTRIBUTING.md`, `docs/Development.md`, `docs/Maintaining.md`, `docs/Recovery.md`, `docs/PRD.md`, `docs/Verification.md`, `docs/adr/`) out of the repository tree.

## Decision drivers

1. **Toolchain fit**: reuse pnpm, Vite 8 / Rolldown, and `oxlint` / `oxfmt` with exact version pinning (`saveExact: true`), while keeping documentation dependencies isolated from `apps/web`.
2. **One fact, one home**: render English specifications directly from `openspec/specs/<domain>/spec.md` without committed duplicates, and fail deterministically when an English specification diverges from its derived Russian page.
3. **Bilingual static site and local search**: first-class English (`/`) and Russian (`/ru/`) locales under `/metabox/`, low client JavaScript overhead, dead-link checking at build time, and browser-side full-text search without an external hosted service.
4. **Atomic GitHub Pages coexistence**: preserve `/metabox/apk/{stable,testing}/packages.adb`, `.apk` assets, and `/metabox/install.sh` on every documentation or release deploy without exposing `APK_SIGN_KEY` to pull requests.
5. **Plain Markdown compatibility**: render existing OpenSpec Markdown (including raw angle-bracket placeholders such as `<domain>` or `<tag>`) without requiring MDX (Markdown with JSX) escaping in canonical specs.

## Considered options

1. **VitePress in a dedicated `apps/docs` workspace package, pinned to the Vite 8 release line (`2.0.0-alpha`), deployed in one composite GitHub Pages artifact with `apk-repo`, and checked by a Secure Hash Algorithm 256-bit (SHA-256) frontmatter script.**
   - _Description_: `vitepress` (`2.0.0-alpha.21` on npm as of 2026-12-09) runs on `vite: ^8.3.4` (Rolldown), provides built-in `locales` (`root` for English and `ru` for Russian), built-in offline search via `minisearch`, dead-link validation during `vitepress build`, and build-time dynamic route loaders (`[domain].paths.ts` with `<!-- @content -->`) that read `openspec/specs/<domain>/spec.md` directly.
   - _Advantages_: shares Vite 8 / Rolldown with `apps/web`; compiles plain Markdown via `markdown-it` rather than MDX, so canonical specs need no escaping; ships minimal static HTML and local search without third-party plugins; isolates Vue 3 inside `apps/docs`.
   - _Drawbacks_: VitePress `2.0.0` is still published under the `alpha` pre-release tag (`1.6.4` is the latest stable line and depends on `vite: ^5.4.14`); custom theme extensions, if ever needed, use Vue 3 instead of React 19.
   - **Chosen.** Exact pinning (`saveExact: true`) prevents unreviewed alpha changes, and `apps/docs` touches no runtime code shipped to routers.

2. **Docusaurus (`@docusaurus/core` 3.10).**
   - _Description_: React 19 documentation framework built on Webpack 5 (or optional Rspack via `@docusaurus/faster`).
   - _Advantages_: mature documentation features and React component reuse if custom interactive widgets were needed.
   - _Drawbacks_: pulls a Webpack 5 / Babel (or Rspack / SWC) toolchain completely separate from Vite 8 and VoidZero; ships a heavier client SPA runtime for static prose; lacks built-in first-party local search (requires Algolia DocSearch or community plugins); defaults to MDX parsing, which fails on unescaped `<placeholder>` tokens in specifications unless overridden.
   - **Rejected.**

3. **Rspress (`@rspress/core` 2.2).**
   - _Description_: React 19 static documentation generator built on Rsbuild and Rspack with built-in internationalization and FlexSearch local search.
   - _Advantages_: fast Rust-based bundling, React 19 theme layer, built-in local search and `locales`.
   - _Drawbacks_: adds Rspack and Rsbuild alongside Vite 8 / Rolldown; defaults to MDX compilation; offers less direct virtual-route Markdown injection than VitePress's `.paths.ts` `<!-- @content -->` loader for rendering `openspec/specs/*/spec.md` outside the docs directory.
   - **Rejected.**

4. **Astro Starlight (`@astrojs/starlight` 0.43 on Astro 7).**
   - _Description_: Vite-powered documentation theme on top of Astro with Pagefind static search and built-in locales.
   - _Advantages_: near-zero client JavaScript by default and strong multilingual static indexing via Pagefind.
   - _Drawbacks_: introduces the `.astro` component format, Astro content-collection schemas, and an additional compiler surface that root `oxlint` and `oxfmt` do not natively check, adding framework weight unnecessary for Markdown guides and specification pages.
   - **Rejected.**

5. **Keep bilingual Markdown files in the repository without a documentation site.**
   - _Description_: continue updating `README.md` / `README.ru.md` and `docs/*.md` / `docs/*.ru.md`, and store Russian specification files as plain Markdown in git without a site builder.
   - _Advantages_: no new package, no Vue dependency, and no change to [`.github/workflows/apk-repo.yml`](../../.github/workflows/apk-repo.yml).
   - _Drawbacks_: leaves [ADR-0081](./ADR-0081-keep-behaviour-specs-and-changes-in-openspec.md) unfulfilled; provides no site navigation or cross-specification search; placing `.ru.md` files under `openspec/specs/` breaks `openspec validate --specs`.
   - **Rejected.**

## Decision outcome

### 1. Site package and VitePress configuration

- Add `apps/docs` to [`pnpm-workspace.yaml`](../../pnpm-workspace.yaml) as a private workspace package (`"private": true`). Pin `vitepress` to an exact version on the Vite 8 line (`2.0.0-alpha.21` at initial setup; no `^` or `~`). Do not add `vitepress` or `vue` to `apps/web` or the root [`package.json`](../../package.json).
- Configure `apps/docs/.vitepress/config.ts` with:
  - `base: '/metabox/'` to match `https://mderkach.github.io/metabox/`;
  - `locales.root` (`lang: 'en'`, `label: 'English'`, served at `/metabox/`) and `locales.ru` (`lang: 'ru'`, `label: 'Русский'`, served at `/metabox/ru/`);
  - `themeConfig.search: { provider: 'local' }` with Russian modal and button translations under `options.locales.ru`;
  - dead-link checking left active so broken internal links fail `pnpm --filter docs build`.
- **English specifications without duplication**: render `/metabox/specs/<domain>` at build time directly from `openspec/specs/<domain>/spec.md` using a VitePress dynamic route loader (`apps/docs/specs/[domain].paths.ts` paired with `apps/docs/specs/[domain].md` and `<!-- @content -->`, watching `../../../openspec/specs/*/spec.md` in dev mode). Do not commit copies of English specifications under `apps/docs/`.
- **Bilingual user guides**: author user-facing guides under `apps/docs/` (English) and `apps/docs/ru/` (Russian). Keep contributor and operator runbooks (`CONTRIBUTING.md`, `docs/Development.md`, `docs/Maintaining.md`, `docs/Recovery.md` and their `.ru.md` counterparts, `docs/PRD.md`, `docs/Verification.md`, and `docs/adr/`) in their existing repository paths.

### 2. Derived Russian OpenSpec pages and freshness check

- Store derived Russian specification pages at `apps/docs/ru/specs/<domain>.md` (served at `/metabox/ru/specs/<domain>`).
- Each derived page MUST start with YAML frontmatter naming the repository-relative canonical English specification and its lowercase hex SHA-256 digest computed over UTF-8 content normalized to Line Feed (LF, `\n`) line endings:

  ```yaml
  ---
  source: openspec/specs/<domain>/spec.md
  source_sha256: <64-character lowercase hex sha256>
  ---
  ```

- Below the frontmatter (or injected consistently and verified in source), each derived page MUST carry a visible Russian notice naming `openspec/specs/<domain>/spec.md` and stating that the page is a derived translation and that **the English specification prevails** if the texts differ.
- Every requirement identifier (`AC-<N>`, `NFR-<N>`) defined by a `### Requirement:` heading in `openspec/specs/<domain>/spec.md` MUST appear in `apps/docs/ru/specs/<domain>.md` so a translation update cannot drop a newly archived requirement while updating `source_sha256`.
- Implement the deterministic verifier in `.github/scripts/docs-check.py` (with unit tests in `.github/tests/test_docs_check.py`), exposed as `make docs-check` and run in [`lefthook.yml`](../../lefthook.yml) `pre-push` and [`.github/workflows/ci.yml`](../../.github/workflows/ci.yml):
  1. Verify that every `apps/docs/ru/specs/<domain>.md` has valid `source` (`openspec/specs/<domain>/spec.md`, pointing to an existing file), a `source_sha256` matching the current LF-normalized SHA-256 of that English file, the prevailing-language notice, and every requirement identifier present in the English file.
  2. Verify that required published domains are present — starting with `simple-routes` ([#495](https://github.com/mderkach/metabox/issues/495)) — and enforce a monotonic untranslated allowlist for the remaining pre-existing domains until all 27 are translated: removing a published translation or adding a brand-new `openspec/specs/<domain>/spec.md` without `apps/docs/ru/specs/<domain>.md` fails `make docs-check`.
  3. Provide a read-only status/hash helper (such as `python3 -I .github/scripts/docs-check.py --hash openspec/specs/<domain>/spec.md`) so contributors and agents read the expected digest after translating. Do **not** provide a `--fix` flag that rewrites `source_sha256` in place without a manual or agent translation pass.
  4. Keep non-Markdown files (`config.ts`, `[domain].paths.ts`, `docs-check.py`, `test_docs_check.py`) free of literal `ADR-NNNN`, `AC-N`, `NFR-N`, `UX-N`, and `PRD` tokens so `make trace-check` passes without expanding `NOT_CODE` in [`.github/scripts/trace-check.py`](../../.github/scripts/trace-check.py).

### 3. GitHub Pages coexistence with `apk` feeds and `install.sh`

- Reserve path namespaces within the single Pages root (`site/`):
  - `site/apk/stable/` and `site/apk/testing/` are owned by the signed `apk` repository ([ADR-0057](./ADR-0057-publish-the-apk-repository-on-github-pages-rebuilt-from-releases.md));
  - `site/install.sh` is owned by the router installer ([ADR-0058](./ADR-0058-install-on-a-clean-router-with-a-script-on-top-of-the-apk-repository.md));
  - the remaining paths under `site/` (`index.html`, `404.html`, `assets/`, `specs/`, `ru/`, and guide routes) are produced by `pnpm --filter docs build`.
  - `apps/docs` MUST NOT emit `apk/` or `install.sh` (checked by `make docs-check` before layering release assets).
- Keep a single Pages deployment workflow under `concurrency: { group: pages, cancel-in-progress: false }` (extending [`.github/workflows/apk-repo.yml`](../../.github/workflows/apk-repo.yml) or delegating to one shared Pages workflow):
  - Triggers: `workflow_call` from [`.github/workflows/release.yml`](../../.github/workflows/release.yml), `push` to `main` when documentation or Pages workflow files change (`apps/docs/**`, `openspec/specs/**`, `.github/workflows/apk-repo.yml`), and `workflow_dispatch`.
  - Execution order: check out `main` (so a tag cut slightly behind a documentation commit on `main` never rolls the site backwards, while `keys/metabox-release.pem` continues to come from `main` per [ADR-0058](./ADR-0058-install-on-a-clean-router-with-a-script-on-top-of-the-apk-repository.md)), run `make docs-check` and `pnpm --filter docs build` outputting into `site/`, then collect non-draft GitHub Releases into `site/apk/{stable,testing}` and `site/install.sh`, sign and verify `packages.adb` with `APK_SIGN_KEY` and `keys/metabox-release.pem`, and deploy `site/` once via `actions/upload-pages-artifact` and `actions/deploy-pages`.
  - Pull requests never run the Pages deploy job or access `APK_SIGN_KEY`; CI validates pull requests by running `make docs-check` and `pnpm --filter docs build`.

### Scope and boundaries

`apps/docs/`, [`pnpm-workspace.yaml`](../../pnpm-workspace.yaml), [`Makefile`](../../Makefile), [`lefthook.yml`](../../lefthook.yml), `.github/scripts/docs-check.py`, `.github/tests/test_docs_check.py`, [`.github/workflows/ci.yml`](../../.github/workflows/ci.yml), and [`.github/workflows/apk-repo.yml`](../../.github/workflows/apk-repo.yml).

## Consequences

### Positive

- English specifications stay in a single canonical location (`openspec/specs/<domain>/spec.md`) and appear on the site automatically without copy drift.
- Any edit to an English specification whose Russian page was not refreshed fails `pre-push` and pull request CI deterministically via `make docs-check`.
- VitePress shares Vite 8 / Rolldown with `apps/web`, adds local bilingual search without external accounts, and keeps Vue and documentation assets out of the embedded router binary.
- Every Pages deployment — whether triggered by a documentation merge on `main` or a release tag `v*` — publishes a complete tree containing both the current documentation site and the signed `apk` repository plus `install.sh`.

### Negative

- `vitepress` `2.0.0-alpha.21` is a pre-release package; upgrading between alpha builds can require config or theme adjustments, and Vue 3 enters `pnpm-lock.yaml` for `apps/docs`.
- Deploying documentation changes on `main` runs the composite Pages workflow, which also downloads retained `.apk` release assets (up to `RETAIN=10` per channel, ~5.5 MB each) and signs `packages.adb` with `APK_SIGN_KEY` so `/apk/` is preserved in the Pages artifact.
- Until the pre-existing untranslated domains are backfilled, Russian readers see derived Russian pages for translated domains (starting with Simple Routes) and link to the canonical English page for domains still in the allowlist.

### Neutral or deferred

- Translating the remaining 26 pre-existing OpenSpec domains into `apps/docs/ru/specs/*.md` proceeds incrementally after the initial Simple Routes publication ([#495](https://github.com/mderkach/metabox/issues/495)).
- Bilingual Simple Routes user walkthrough updates in `README.md` and `README.ru.md` remain tracked in [#494](https://github.com/mderkach/metabox/pull/494) and feed the site guides without replacing the root READMEs.

## Risks and mitigations

| Risk                                                                           | Likelihood and impact                                                                                                   | Mitigation                                                                                                                                                                                                                             |
| ------------------------------------------------------------------------------ | ----------------------------------------------------------------------------------------------------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| A `vitepress` `2.0.0-alpha` update introduces a breaking regression            | Medium; documentation build fails on upgrade pull request                                                               | Exact version pin in `apps/docs/package.json` (`saveExact: true`); Renovate pull requests are gated by `pnpm --filter docs build` in CI; `apps/docs` can fall back to stable `vitepress` `1.6.4` independently of `apps/web` if needed |
| A contributor bumps `source_sha256` without translating a new requirement      | Medium; Russian page omits built behaviour while passing hash check                                                     | `docs-check.py` omits any blind `--fix` hash rewriter and verifies that every `AC-N` / `NFR-N` requirement identifier in the English spec appears in the Russian page                                                                  |
| Custom branch policies on the `github-pages` environment reject `main` or `v*` | Low; Pages deploy fails after enabling `main` pushes                                                                    | Verify both `main` (branch) and `v*` (tag) policies exist on the `github-pages` environment before merging the workflow change                                                                                                         |
| Pushes to `main` in a contributor fork fail because `APK_SIGN_KEY` is absent   | Medium on forks; broken Actions badge on fork `main`                                                                    | Gate the Pages deploy workflow with `if: github.repository == 'mderkach/metabox'` while keeping `make docs-check` and `pnpm --filter docs build` active in `ci.yml` for all forks and pull requests                                    |
| The combined Pages artifact approaches the 1 GB GitHub Pages limit             | Low; VitePress static output and `minisearch` index are a few megabytes compared to ~110 MB of retained `.apk` packages | Keep `RETAIN: 10` per channel in `apk-repo.yml` and avoid committing large binary media into `apps/docs/public/`                                                                                                                       |

## Compatibility, migration and rollback

Existing router feeds (`https://mderkach.github.io/metabox/apk/testing/packages.adb` and `https://mderkach.github.io/metabox/apk/stable/packages.adb`) and the installer URL (`https://mderkach.github.io/metabox/install.sh`) keep their exact URLs, signing key, and retention behaviour. Ensure the `github-pages` environment deployment policy admits both the `main` branch and `v*` tags (`gh api repos/mderkach/metabox/environments/github-pages/deployment-branch-policies`).

Migration lands in the implementation pull request for [#495](https://github.com/mderkach/metabox/issues/495): scaffold `apps/docs`, add `.github/scripts/docs-check.py` and its unit tests, publish `apps/docs/ru/specs/simple-routes.md` derived from [`openspec/specs/simple-routes/spec.md`](../../openspec/specs/simple-routes/spec.md), wire `make docs-check` and `pnpm --filter docs build` into [`lefthook.yml`](../../lefthook.yml) and [`.github/workflows/ci.yml`](../../.github/workflows/ci.yml), and add the VitePress build step to [`.github/workflows/apk-repo.yml`](../../.github/workflows/apk-repo.yml).

Rollback: revert the VitePress build and `push` trigger from [`.github/workflows/apk-repo.yml`](../../.github/workflows/apk-repo.yml), remove `apps/docs` and `.github/scripts/docs-check.py`, and trigger `apk-repo.yml` once via `workflow_dispatch` to republish the `apk`-only Pages artifact. Canonical specs under `openspec/specs/` remain untouched throughout.

## Validation

- Governed files and checks:
  - [`pnpm-workspace.yaml`](../../pnpm-workspace.yaml) and [`apps/docs/package.json`](../../apps/docs/package.json) pin `vitepress` `2.0.0-alpha.21` without range specifiers; `pnpm install --frozen-lockfile` succeeds.
  - [`apps/docs/.vitepress/config.ts`](../../apps/docs/.vitepress/config.ts) configures `base: '/metabox/'`, `root` (English) and `ru` (Russian) locales, local search with Russian translations, and dead-link validation; [`apps/docs/specs/[domain].paths.ts`](../../apps/docs/specs/%5Bdomain%5D.paths.ts) renders `openspec/specs/<domain>/spec.md` without duplicating English specs; [`apps/docs/ru/specs/simple-routes.md`](../../apps/docs/ru/specs/simple-routes.md) publishes the initial derived Russian specification.
  - [`.github/tests/test_docs_check.py`](../../.github/tests/test_docs_check.py) verifies [`.github/scripts/docs-check.py`](../../.github/scripts/docs-check.py) across matching digest pass, modified English source failure and refresh, missing prevailing-language notice failure, missing requirement identifier failure, missing `simple-routes` or newly added spec translation failure, monotonic allowlist enforcement, LF-normalized `--hash`, and reserved `apk` / `install.sh` path collision failure.
  - `make docs-check` (wired into [`Makefile`](../../Makefile), [`lefthook.yml`](../../lefthook.yml), and [`.github/workflows/ci.yml`](../../.github/workflows/ci.yml)), `pnpm --filter docs run docs:build`, `make trace-check`, `pnpm lint`, `pnpm format:check`, and `pnpm spec:check` pass.
  - [`.github/workflows/apk-repo.yml`](../../.github/workflows/apk-repo.yml) builds VitePress output into `site/` before layering `site/apk/{stable,testing}/packages.adb` and `site/install.sh` under `github-pages` (verified to admit both `main` and `v*`).

## Links

- [#495](https://github.com/mderkach/metabox/issues/495): Publish Russian OpenSpec translations and check freshness;
- [#494](https://github.com/mderkach/metabox/pull/494): Bilingual Simple Routes setup workflow walkthrough;
- [ADR-0081](./ADR-0081-keep-behaviour-specs-and-changes-in-openspec.md): Keep behaviour specs and changes in OpenSpec;
- [ADR-0057](./ADR-0057-publish-the-apk-repository-on-github-pages-rebuilt-from-releases.md): Publish the apk repository on GitHub Pages, rebuilt from the GitHub Releases;
- [ADR-0058](./ADR-0058-install-on-a-clean-router-with-a-script-on-top-of-the-apk-repository.md): Install on a clean router with a script on top of the apk repository;
- [ADR-0076](./ADR-0076-link-requirements-to-their-checks-not-code-to-documents.md): Link requirements to their checks, not code to documents;
- [ADR-0016](./ADR-0016-pin-tool-versions-where-tools-read-them.md): Keep a tool's version where the tool itself reads it, and pin Go with an explicit GOTOOLCHAIN;
- [`openspec/specs/simple-routes/spec.md`](../../openspec/specs/simple-routes/spec.md), [`openspec/config.yaml`](../../openspec/config.yaml), [`.github/workflows/apk-repo.yml`](../../.github/workflows/apk-repo.yml);
- [VitePress Internationalization (`locales`)](https://vitepress.dev/guide/i18n), [VitePress Dynamic Routes (`paths.ts` and `@content`)](https://vitepress.dev/guide/routing), [VitePress Local Search](https://vitepress.dev/reference/default-theme-search), [VitePress Releases](https://github.com/vuejs/vitepress/releases).
