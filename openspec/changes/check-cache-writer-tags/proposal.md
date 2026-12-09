# Proposal

## Why

In the pinned `sing-box-extended` core, four configuration writer kinds store cached payloads under bare tag keys in the same `rule_set` bucket of the `experimental.cache_file` `bbolt` database: remote subscription `providers` (`type: "remote"`), remote `route.rule_set` entries (`type: "remote"`), Cloudflare WARP `endpoints` (`type: "warp"`), and Cloudflare MASQUE `outbounds` (`type: "masque"`). Acceptance criterion `AC-126` checks only subscription providers against rule sets and endpoints, leaving collisions such as a remote rule set sharing a tag with a WARP endpoint or MASQUE outbound, a MASQUE outbound sharing a tag with a subscription or WARP endpoint, or an untagged entry's zero-based position tag matching an explicit tag able to overwrite cached credentials or rules on Apply ([#479](https://github.com/mderkach/metabox/issues/479)).

## What Changes

- **BREAKING**: Replace the subscription-only daemon Apply error contract with a shared-cache tag conflict contract (`422 Unprocessable Entity`) that checks all four `rule_set` bucket writers (`providers` with `type: "remote"`, `route.rule_set` with `type: "remote"` including listable `tag` arrays, `endpoints` with `type: "warp"`, and `outbounds` with `type: "masque"`), including zero-based position tags for untagged remote providers, WARP endpoints, and MASQUE outbounds, and names the conflicting tag and registries without exposing URLs, tokens, or keys.
- Exclude entries that do not read or write the shared `rule_set` bucket (`inline` and `local` rule sets including omitted `route.rule_set[].type`, `inline` and `local` providers, non-WARP endpoints, and non-MASQUE outbounds) from shared-cache tag rejections while preserving single-registry tag uniqueness checks.
- Apply the same shared-cache writer tag rule across panel draft validation (remote subscription import, node add and edit forms for remote providers, WARP endpoints, and MASQUE outbounds, remote rule-set add and edit forms, and catalog rule-set planning) and format localized conflict details on Apply and version-restore rejections, including raw JSON with comments and trailing commas.

## Capabilities

### New Capabilities

None.

### Modified Capabilities

- `apply`: expand `AC-126` from subscription-only cache tag checks to collision prevention across all shared `rule_set` cache writers at the Apply boundary (covering raw JSON with comments and trailing commas and version restore) and in panel draft validation, naming the conflicting registries and tag without exposing credentials.

## Impact

- Daemon cache-tag projection (`apps/metaboxd/internal/clashapi`), Apply and version-restore HTTP error contract (`apps/metaboxd/internal/contract`, `apps/metaboxd/internal/httpapi`, `apps/metaboxd/internal/locale`), and generated daemon contract (`apps/web/src/shared/api/daemon.generated.ts`).
- Fork pin tests (`tools/schemagen/cachefile_test.go`) confirming the `rule_set` bucket writers and `route.rule_set` default type in `sing-box-extended`.
- Web panel shared cache-tag model (`apps/web/src/entities/Config`), node and rule-set forms (`ConfigNodeForm`, `ConfigNodeAdd`, `RuleSetRemoteForm`, `RuleCatalogAdd`, `RuleSets`), and localized failure formatting (`apps/web/src/shared/api`, English and Russian dictionaries).

## Out of scope

- Migrating, deleting, or renaming entries stored in `cache.db`, or changing poisoned subscription crash recovery ([ADR-0088](../../../docs/adr/ADR-0088-repair-the-sing-box-cache-file-in-the-daemon-with-bbolt.md)).
- Patching `sing-box-extended` to namespace `rule_set` bucket keys by writer type.
- Read-only inspection of cached rule-set check timestamps and sizes, covered by acceptance criterion `AC-108` in `openspec/specs/rule-sets/spec.md`.

## Open questions

None.
