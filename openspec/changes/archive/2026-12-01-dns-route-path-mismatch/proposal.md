# DNS and traffic path mismatch in Routes

## Why

A route can send traffic through a proxy while the matching DNS queries use a resolver that takes a different path. The notice gives the user a way to see the affected entries and review a repair. This change tracks [#392](https://github.com/mderkach/metabox/issues/392).

## What Changes

- Report a mismatch when the panel can establish both paths from the same configuration revision.
- Show affected domains or patterns, the traffic exit, and the DNS path in Simple. Mark relevant entries in JSON and connect both views to the same finding.
- Stage a supported repair through the shared draft so the user can inspect, cancel, or apply it.

## Capabilities

### New Capabilities

- `dns-route-alignment`: a proven DNS and traffic path mismatch with a draft repair.

### Modified Capabilities

None.

## Impact

Use the existing configuration document and draft (`ConfigDocumentStore`). Catalog-service creation with a paired route and DNS adjustment is covered by AC-116 in Simple Routes. This change detects mismatches that already exist or arise after editing purely in the frontend model (`apps/web`), with no daemon API or schema changes.

## Out of Scope

- Changing `apps/metaboxd`, `tools/schemagen`, or the Apply and rollback protocol.
- Reading or parsing downloaded `.srs` rule-set files, or introducing a full client-side sing-box rule evaluator ([ADR-0007](../../../docs/adr/ADR-0007-explain-route-without-own-rule-evaluator.md)).
- Automatically creating new DNS servers or rewriting complex/logical/non-plain imported rules.

## Open Questions

None. Supported route and DNS match shapes, precedence, `unknown` boundaries, equal-path proofs, and safe DNS rule repair rules are resolved in [design.md](./design.md).
