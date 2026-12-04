# Proposal

## Why

A newcomer can paste a first server link into an empty configuration in Simple. The catalog then refuses to add a service because the draft has no DNS ingress, no resolver, and no verified route and DNS pair for that exit. The existing end-to-end test prepares these prerequisites in JSON, which a newcomer cannot do from Simple. [Issue #395](https://github.com/mderkach/metabox/issues/395) tracks the release scenario.

## What Changes

- Offer a starter setup after importing a compatible VLESS server into an empty configuration on supported managed OpenWrt.
- Ask for the upstream DNS address and show which traffic will use the server. Stage the minimum listeners, DNS servers and defaults as a single draft edit.
- Allow the service catalog to stage a paired route and DNS rule for that specific setup when the active settings match the verified path.
- Allow device selection before the catalog step and commit it through the existing interception review once the core configuration has been kept. The existing scope preview explicitly shows when the change will turn interception on.

## Capabilities

### Modified Capabilities

- `simple-routes`. Complete the empty editable configuration scenario with a verified path through the first server.

## Impact

- Web panel, config draft and DNS path planning, Simple interception scope, catalog, English and Russian UI.
- Existing Apply and dataplane transactions, plus verification on the disposable OpenWrt bench with synthetic servers.

## Out of scope

- A missing config file, a first-run wizard and detecting another intercepting service remain in [#236](https://github.com/mderkach/metabox/issues/236) and the existing first-run and from-scratch changes.
- Import of other server types and subscription groups follows the existing import behavior and keeps the catalog's current compatibility checks.
- The Settings dataplane controls remain in [#235](https://github.com/mderkach/metabox/issues/235).

## Open questions

None.
