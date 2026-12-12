# Design

## Context

See [`proposal.md`](./proposal.md) for motivation ([#479](https://github.com/mderkach/metabox/issues/479)) and [`specs/apply/spec.md`](./specs/apply/spec.md) for the modified acceptance criterion `AC-126`. [ADR-0094](../../../docs/adr/ADR-0094-check-shared-subscription-cache-tags-before-apply.md) defines the four `rule_set` bucket writers in `sing-box-extended` (`v1.14.3-extended-2.7.3`), their effective zero-based position tags, and the read-only projection boundary before Apply; [ADR-0088](../../../docs/adr/ADR-0088-repair-the-sing-box-cache-file-in-the-daemon-with-bbolt.md) defines `bbolt` cache recovery.

In the existing codebase:

- `apps/metaboxd/internal/clashapi/cache_tags.go` returns early when `providers` is empty, omits `outbounds[type="masque"]`, checks `local`/`inline` rule sets and non-WARP endpoints that never touch `cache.db`, and unmarshals `route.rule_set[].tag` only as a scalar `string` (so a valid string-array `tag` aborts `json.Unmarshal` for the entire candidate).
- `apps/web/src/features/Rule/RuleCatalogAdd/model/RuleCatalogAdd.plan.ts` checks `warp` endpoints and `masque` outbounds through a local `hasProfileTag` helper, whereas `apps/web/src/entities/Config/model/Config.subscriptionTags.ts` checks only `providers` against `endpoints` and `route.rule_set`, and `apps/web/src/pages/RuleSets/lib/RuleSets.lib.ts` passes one `takenTags` list to both remote and local/inline rule-set forms.

## Goals / Non-Goals

**Goals:**

- Share one element-tolerant four-writer tag rule between `apply.Manager.Start` (which gates both `POST /api/apply` and `POST /api/config/versions/{id}/restore`) and `apps/web/src/entities/Config/`.
- Return structured, localized `422` conflict details naming the colliding effective tag and writer kinds without leaking credentials, URLs, or keys.
- Pin the fork's `bucketRuleSet` writers and omitted `route.rule_set[].type` behavior in `tools/schemagen/cachefile_test.go`.

**Non-Goals:**

- Duplicating `sing-box check` schema validation or non-cache duplicate tag checks in the daemon projection.

## Design brief

- **User task**: Stage, apply, or restore a configuration with subscriptions, remote rule sets, WARP endpoints, or MASQUE outbounds without overwriting shared `cache.db` keys, and see which tag and registries conflict when an action is rejected.
- **Content and copy**:
  - Form validation marks the `tag` field (or blocks Simple catalog staging with its conflict notice) using English and Russian strings aligned with [`Glossary.md`](../../../apps/web/docs/guides/Glossary.md) (avoiding forbidden words such as `sing-box`, `exit`, `набор`, `аутбаунд`, `нода`, and `узел`).
  - Apply and version-restore `422` rejections name the effective tag and the two conflicting writer kinds (remote subscription, remote rule set, WARP endpoint, MASQUE outbound) in the active interface language. Neither HTTP `details`, daemon messages, nor panel alerts expose subscription URLs, private keys, auth tokens, or license keys.
- **States and error recovery**:
  - **Form add/edit**: A conflicting tag keeps `aria-invalid` and `aria-describedby` on the `tag` input, preserves all typed field values, and leaves the staged JSON with comments and trailing commas (JSONC) draft unchanged. An existing entry whose conflicting tag is left unchanged remains editable in its other fields so the configuration can be repaired step by step.
  - **Raw JSON Apply**: Rejection happens before any file write or transaction; the running configuration stays active on the router and the unsaved JSONC draft stays intact in the editor.
  - **History version restore**: Rejection leaves the active configuration untouched and reports the localized conflict without opening a transaction.

## Decisions

### 1. Decode candidate arrays per element in deterministic order

Following [ADR-0094](../../../docs/adr/ADR-0094-check-shared-subscription-cache-tags-before-apply.md), `apps/metaboxd/internal/clashapi/cache_tags.go` (over `clashapi.mask(data)`) and `apps/web/src/entities/Config/` (over the `jsonc-parser` syntax tree) scan `providers`, `route.rule_set`, `endpoints`, and `outbounds` element by element (`[]json.RawMessage` in Go, array child nodes in TypeScript):

- `providers[i]` with `type == "remote"` → `tag` if non-empty string, else zero-based slice index `i`.
- `route.rule_set[i]` with `type == "remote"` → every non-empty string in `tag` (string or `string[]`).
- `endpoints[i]` with `type == "warp"` → `tag` if non-empty string, else zero-based slice index `i`.
- `outbounds[i]` with `type == "masque"` → `tag` if non-empty string, else zero-based slice index `i`.

Decoding each element independently ensures a malformed sibling element is skipped for `sing-box check` without disabling collision checks on valid entries.

_Alternatives considered:_

- _Whole-document struct `json.Unmarshal`_: Fails whenever any `route.rule_set` uses a string-array `tag` or any sibling element has a type error, silently bypassing cache-tag validation. Rejected.

### 2. Replace `subscription_tag_conflict` with structured `cache_tag_conflict` details

Replace `clashapi.ErrSubscriptionTagConflict` and `contract.ErrSubscriptionTagConflict` (`"subscription_tag_conflict"`) with `*clashapi.CacheTagConflictError`, breaking error code `contract.ErrCacheTagConflict` (`"cache_tag_conflict"`), and `contract.CacheTagConflictDetails`:

- `Tag string` (`json:"tag"`): effective tag only.
- `First CacheWriterKind` (`json:"first"`) and `Second CacheWriterKind` (`json:"second"`): closed enum values (`"provider"`, `"rule_set"`, `"warp_endpoint"`, `"masque_outbound"`).

`httpapi.fail` returns `422 Unprocessable Entity` with localized operator fallback `Message` (`internal/locale`, English and Russian) and `Details`. Running `make schema-daemon` updates `apps/web/src/shared/api/daemon.generated.ts`, and `apps/web/src/shared/api/failureText.ts` formats the localized message in the browser's language from `Details` (with a generic localized fallback if `Details` is omitted).

_Alternatives considered:_

- _Keep `subscription_tag_conflict` without `Details`_: Misidentifies non-subscription collisions (such as remote rule set versus WARP or MASQUE) and cannot localize the registry names and tag in the browser independently of daemon `-lang`. Rejected.

### 3. Consolidate panel form checks in the Config entity

Expose shared-cache writer reservation and conflict helpers from `apps/web/src/entities/Config/` and wire all writer editors to them:

- `RuleCatalogAdd.plan.ts` removes its local `hasProfileTag` helper and uses the shared Config helper.
- `Config.model.ts` (`readRuleSetTags`) reads both string and string-array `route.rule_set[].tag` values. `RuleSets.lib.ts` keeps `RuleSetCustomForm` (`inline` and `local` lists) checked only against `route.rule_set` tags while checking `RuleSetAddForm` and `RuleSetEditForm` (`remote` lists) against `route.rule_set` tags plus shared-cache writer reservations.
- `ConfigNodeAdd.subscription.ts` checks remote provider tags against all four writer kinds across draft and applied text.
- `ConfigNodeAddManual.tsx` and `SectionPanelGuidedAdd.tsx` check shared-cache reservations only when `(section, type)` is a shared-cache writer (`providers`/`remote`, `endpoints`/`warp`, `outbounds`/`masque`), so non-cache outbounds and endpoints are not blocked by remote rule-set tags.
- `ConfigNodeForm.model.ts` checks `providers`, `endpoints`, and `outbounds` edits when the resulting `(section, type)` is a shared-cache writer and either the effective tag changed or `type` changed into a shared-cache writer.

## Risks / Trade-offs

- **[Fork changes `bucketRuleSet` writers or `option.RuleSet` default type on bump]** → Pin `SaveSubscription`, `SaveRuleSet`, `SaveWARPConfig`, `SaveMASQUEConfig`, and omitted-`type` `option.RuleSet` decoding in `tools/schemagen/cachefile_test.go` (`make test-schemagen`).
- **[Saved historical versions with colliding writer tags fail explicit History restore]** → Intended safety check ([ADR-0094](../../../docs/adr/ADR-0094-check-shared-subscription-cache-tags-before-apply.md)); active files stay untouched and automatic transaction rollback remains unaffected.
- **[Breaking daemon `ErrorCode` rename]** → Daemon and embedded panel ship together (`make schema-daemon`, commit marked with `!` per `CONTRIBUTING.md`).

## Migration Plan

1. Leave existing `config.json`, `rule-sets/`, version history files, and `cache.db` untouched on upgrade.
2. Ship the daemon projection, `internal/contract` types, `internal/locale` entries, regenerated `daemon.generated.ts`, and panel `failureText` / form updates in lockstep.
3. Package rollback restores the prior binary with no file format migration needed.
