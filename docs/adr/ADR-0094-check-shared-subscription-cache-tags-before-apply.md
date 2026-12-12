# ADR-0094. Check shared subscription cache tags before Apply

- Status: Accepted
- Date: 2026-12-09
- Deciders: Repository owner

## Context and problem statement

The extended core (`sing-box-extended`) keeps separate configuration registries for `providers`, `route.rule_set`, `endpoints`, and `outbounds`, but `experimental/cachefile/cache.go` stores four writer families under bare `[]byte(tag)` keys in the same `bbolt` key-value cache bucket (`rule_set`):

1. Remote outbound subscription `providers` (`type: "remote"` via `LoadSubscription` / `SaveSubscription`).
2. Remote `route.rule_set` entries (`type: "remote"` via `LoadRuleSet` / `SaveRuleSet`; `tag` accepts a single string or a list of strings).
3. Cloudflare WARP `endpoints` (`type: "warp"` via `LoadWARPConfig` / `SaveWARPConfig`).
4. Cloudflare MASQUE `outbounds` (`type: "masque"` via `LoadMASQUEConfig` / `SaveMASQUEConfig`).

For `providers`, `endpoints`, and `outbounds`, `box.go` assigns an untagged entry its zero-based index in the full parent slice (`"0"`, `"1"`, ...); `route.rule_set` requires explicit non-empty tags. Non-remote rule sets (`type: "local"`, `type: "inline"`, and omitted `type`, which `option/rule_set.go` unmarshals as `inline`), `local` and `inline` providers, non-WARP endpoints, and non-MASQUE outbounds do not access `bucketRuleSet`.

`sing-box check` accepts cross-registry tag reuse across these four writers and silently replaces duplicate effective tags in `adapter/provider/manager.go` and `adapter/outbound/manager.go`. A tag collision overwrites a cached subscription, rule set, or enrolled WARP/MASQUE profile in `cache.db`, and the `bbolt` repair in [ADR-0088](./ADR-0088-repair-the-sing-box-cache-file-in-the-daemon-with-bbolt.md) deletes by bare tag without being able to restore an overwritten entry.

In scope: rejecting collisions among all shared `rule_set` bucket writers before Apply writes files or opens a transaction (acceptance criterion `AC-126`), and matching that rule in panel draft validation. Out of scope: migrating existing `cache.db` entries or patching the fork's bucket layout.

## Decision drivers

- Reject every `rule_set` bucket key collision before writing configuration files or starting an Apply transaction.
- Avoid false rejections on valid configurations whose entries do not write to `bucketRuleSet` (`local`/`inline` rule sets, `local`/`inline` providers, non-WARP endpoints, non-MASQUE outbounds).
- Preserve raw configuration bytes (including JSON with comments and trailing commas) and leave general schema validation to `sing-box check`.
- Cover every Apply path (`POST /api/apply`, raw JSON edits, and `POST /api/config/versions/{id}/restore`) and identify the colliding tag and registries without exposing credentials.

## Considered options

1. **Keep only `sing-box check` and rely on [ADR-0088](./ADR-0088-repair-the-sing-box-cache-file-in-the-daemon-with-bbolt.md) cache recovery.** Avoids inspecting configuration fields in the daemon, but leaves silent cache overwrites and startup failures possible across all four writers. **Rejected.**
2. **Project `providers`, `endpoints`, and `route.rule_set` without filtering by entry `type` or checking `outbounds`.** Misses `outbounds[type="masque"]`, skips checks when `providers` is empty (leaving remote `route.rule_set` collisions with WARP or MASQUE unchecked), aborts whole-struct decoding when a `route.rule_set` uses a string-array `tag`, and falsely blocks `local`/`inline` rule sets and non-WARP endpoints. **Rejected.**
3. **Project the four `bucketRuleSet` writer profiles per element and return structured conflict details.** Inspects `providers[type="remote"]`, `route.rule_set[type="remote"]` (string and string-array `tag`), `endpoints[type="warp"]`, and `outbounds[type="masque"]` with core position-tag defaults, requires no full schema model, network call, or `cache.db` lock, and reports only the colliding tag and writer kinds. **Chosen.**

## Decision outcome

- `apply.Manager.Start` runs a read-only projection over the candidate JSON (with comments and trailing commas masked) before reserving a transaction, calling `sing-box check`, or writing files. Because version restore (`POST /api/config/versions/{id}/restore`) enters through `apply.Manager.Start`, both draft Apply and historical restore share the same gate.
- The projection collects effective tags element by element for `providers` (`type == "remote"`, zero-based `providers` index fallback), `route.rule_set` (`type == "remote"`, explicit string or string-array `tag`), `endpoints` (`type == "warp"`, zero-based `endpoints` index fallback), and `outbounds` (`type == "masque"`, zero-based `outbounds` index fallback). Other profiles and malformed elements are skipped and left to `sing-box check`.
- The check runs regardless of `experimental.cache_file` booleans so enabling caching later cannot activate a latent collision.
- On collision, Apply fails with `422 Unprocessable Entity` and structured conflict details naming the effective tag and the two conflicting writer registries, localized for the operator and panel without exposing URLs, tokens, or keys.
- Panel draft validation in `apps/web/src/entities/Config/` applies the same four-writer rule across node, subscription, remote rule-set, and catalog forms while leaving unchanged tags editable on other fields for repair.

## Consequences

### Positive

- Raw JSON edits, form edits, and historical version restores cannot introduce or reactivate a `bucketRuleSet` key overwrite across subscriptions, remote rule sets, WARP endpoints, or MASQUE outbounds.
- Valid configurations that reuse a tag on `local` or `inline` rule sets, non-WARP endpoints, or non-MASQUE outbounds are not falsely rejected.
- Conflict errors name the exact tag and writer registries without leaking secrets from the candidate configuration.

### Negative

- Existing configurations or historical versions with colliding shared-cache writer tags must have one of the conflicting tags renamed before they can be applied or restored.
- The projection encodes the fork's `bucketRuleSet` writers and zero-based tag defaults and must be updated if the fork adds another writer or changes tag assignment.

### Neutral or deferred

- Entries already written to `cache.db` are not migrated or deleted at Apply time.

## Risks and mitigations

| Risk                                                           | Likelihood and impact                                            | Mitigation                                                                                                                    |
| -------------------------------------------------------------- | ---------------------------------------------------------------- | ----------------------------------------------------------------------------------------------------------------------------- |
| A fork update adds or changes `bucketRuleSet` writers          | Low on patch bumps, medium on minor bumps; missed or false check | Fork pin tests in `tools/schemagen/cachefile_test.go` assert the shared `bucketRuleSet` methods and `option.RuleSet` defaults |
| A malformed sibling element hides a collision in valid entries | Medium in hand-edited raw JSON                                   | Decode arrays element by element (`[]json.RawMessage` / JSON syntax tree) so invalid elements are skipped individually        |

## Compatibility, migration and rollback

Existing `config.json`, `rule-sets/`, version history files, and `cache.db` are left untouched on upgrade. Any new Apply or explicit restore from history must satisfy the four-writer tag check. Automatic rollback after a failed Apply transaction restores the previous backup directly without passing through `apply.Manager.Start`.

## Validation

- Commands: `make test-schemagen`, `cd apps/metaboxd && go test ./...`, `make lint`, `pnpm --filter web test --maxWorkers=1`, `pnpm --filter web test:browser`, `pnpm --filter web test:e2e --grep @mock --workers=1`, `make trace-check`, `pnpm spec:check`.
- Files governed:
  - [Fork cache pin tests](../../tools/schemagen/cachefile_test.go)
  - [Daemon cache-tag projection](../../apps/metaboxd/internal/clashapi/cache_tags.go) and [projection tests](../../apps/metaboxd/internal/clashapi/cache_tags_test.go)
  - [Apply gate](../../apps/metaboxd/internal/apply/apply.go) and [Apply tests](../../apps/metaboxd/internal/apply/apply_test.go)
  - [HTTP error contract](../../apps/metaboxd/internal/contract/contract.go), [error mapper](../../apps/metaboxd/internal/httpapi/errors.go), [Apply HTTP tests](../../apps/metaboxd/internal/httpapi/httpapi_test.go), and [version restore HTTP tests](../../apps/metaboxd/internal/httpapi/version_test.go)
  - [Panel shared cache-tag model](../../apps/web/src/entities/Config/model/Config.subscriptionTags.ts) and [catalog planner](../../apps/web/src/features/Rule/RuleCatalogAdd/model/RuleCatalogAdd.plan.ts)

## Links

- [Apply specification, AC-126](../../openspec/specs/apply/spec.md#requirement-ac-126-subscription-tags-do-not-alias-shared-cache-entries)
- [OpenSpec change `check-cache-writer-tags`](../../openspec/changes/archive/2026-12-12-check-cache-writer-tags/proposal.md)
- [ADR-0088](./ADR-0088-repair-the-sing-box-cache-file-in-the-daemon-with-bbolt.md)
- [Issue #379](https://github.com/mderkach/metabox/issues/379), [Issue #479](https://github.com/mderkach/metabox/issues/479)
