# Clarify config fields

## Why

A user who does not know the sing-box schema needs to recognize fields and understand what they change. Existing configs also need a safe way to inspect and maintain deprecated settings. [Issue #263](https://github.com/mderkach/metabox/issues/263) covers both.

## What Changes

- Show readable names for configuration options throughout the panel, including hand-written views. Put exact JSON keys and available descriptions inside contextual help.
- Hide unset deprecated fields. Mark explicitly set deprecated fields, retain their values through ordinary edits and let the operator remove a specific key from the draft.
- Generate field metadata once from the pinned fork and a shared manual layer. Use it in the editor and in the read-only MCP field reference.

## Capabilities

### Modified Capabilities

- `config-editor` gains requirements for field help and lossless editing of deprecated fields.
- `mcp` expands the generated field reference with the shared catalog metadata.

## Impact

The schema generator, its freshness checks, the config editor, the read-only MCP field reference and their documentation change. Existing config files require no migration.

## Out of scope

- Links from deprecated options to their replacement editors are tracked in [#541](https://github.com/mderkach/metabox/issues/541).
- Type-specific server forms belong to [#266](https://github.com/mderkach/metabox/issues/266).
- The bespoke routing-rule layout from v11 is a design reference. This change does not redesign that editor or alter its live-domain suggestions.
- Final product acceptance ([#395](https://github.com/mderkach/metabox/issues/395)), target-hardware measurements ([#243](https://github.com/mderkach/metabox/issues/243)) and the release candidate are tracked separately.

## Open questions

None. The owner approved the design brief and interactive mocks.
