# Design

## Design brief

- **Job.** An operator opens an existing node to change one setting. A newcomer can identify the setting and decide what to enter. An operator using the fork reference can match it to the exact JSON key. The node sheet or panel on the mock stand sets the layout. The expanded rule in v11 is the reference for keeping Form and JSON in the same editor.
- **Field help.** Use the shortest name that remains clear in its context, such as “Name” or “Имя”. Keep the short name and a question-mark button in the visible caption. Put qualifiers and explanations that repeat the context in help. Move raw JSON keys out of option labels and secondary captions throughout the panel, including hand-written views and existing standalone fields. Click, touch, Enter or Space opens help next to the field. Under the title show a separate “JSON key” or “Ключ в JSON” row with the exact key, followed by the description when available. A field without a description still has the key row. Keep exact keys where they are document data, such as JSON, an Apply diff, or a path that identifies the subject of a diagnostic. The popup wraps long text and keys. Escape closes it and restores focus to the button.
- **Existing old settings.** Show an explicitly set deprecated field in its normal section, outside the list of settings available to add. Make its parent group discoverable when collapsed. Place a visible “Deprecated” or “Устарело” label beside its name and put migration guidance in its help. Use the normal value control. The field-specific “Remove” action deletes that key from the draft and moves focus to a stable control in the same form. The Apply diff is the confirmation point. Form and JSON both show the same draft. A node without those keys shows neither deprecated fields nor an empty section for them.
- **Review states.** Use synthetic Hysteria fields for help, missing description, a long Russian explanation, and explicitly configured `false` and `0`. Use a remote rule set to review its deprecated download outbound and a rule summary to review an option caption outside an edit form. Review English and Russian at desktop width and 375 px with pointer and keyboard. Reuse the existing field, input, badge, popover, button and tab primitives from the panel.

## Context

See the [proposal](./proposal.md) and the [config editor](./specs/config-editor/spec.md) and [MCP](./specs/mcp/spec.md) deltas. The current Zod renderer gets a small set of names from a frontend translation table. The MCP graph gets Go comments and runtime notes on a separate path. The fork pinned at `v1.14.3-extended-2.7.3` already ships English field descriptions under `docs/configuration`.

## Decisions

### Generate metadata from the same schema walk

Reflect the pinned fork once. Associate metadata with a field declaration and its applicable schema path and variant context. Use that identity to emit panel metadata and annotate the existing Go reference graph. Keep Zod as the source of form shape and validation. This keeps the generator and daemon boundary in [ADR-0063](../../../../docs/adr/ADR-0063-serve-mcp-agents-a-field-reference-generated-from-the-fork-schema.md) and the renderer in [ADR-0035](../../../../docs/adr/ADR-0035-render-node-forms-from-the-generated-schema.md). [ADR-0101](../../../../docs/adr/ADR-0101-generate-one-config-field-catalog-for-the-panel-and-mcp.md) records the catalog decision.

Reading descriptions solely from Zod comments would miss most of the fork documentation. A second handwritten table in the panel would let the panel and MCP descriptions drift. Generating two language-native artifacts from one catalog preserves the daemon's static graph and keeps the panel free to load field metadata with the form.

### Resolve content from the pinned sources

Use the first applicable description in this order.

1. The shared manual layer for the requested language. Move and retain the existing manual field reference notes and established human labels here. Use separate description and note slots where the existing MCP note supplies additional detail.
2. For Russian with no translated description, use the English resolution. English resolves a manual English description first, then the matching English fork Markdown field section, then meaningful Go field documentation. A bare deprecation marker supplies status, not descriptive prose.
3. With no description, keep the key in field help and omit the MCP description. For field names, prefer a localized curated name, then its English name, then a readable rendering of the key. Preserve acronyms where known.

Match Markdown by owning page and field heading, including shared option pages, grouped headings and variant-specific sections. Extract field-level status and platform markers along with source links to the pinned documents. Treat `schema:"omit"`, an explicit Go `Deprecated:` field comment or a field-level documentation deprecation mark as positive signals. A deprecated default, sibling field or value does not deprecate its field. Keep the existing reference data for fields that name a node tag. Fail generation on stale or ambiguous manual selectors. Leave unverified documentation matches empty.

The rule-set `download_detour` and provider `download_detour` need separate identities. In the pinned fork the former carries both an omit tag and a deprecated comment. The latter carries neither. Test the omit-tag and Go-comment inputs independently as well.

### Keep deprecation in presentation

Keep recognized legacy fields in the generated schema and lookup catalog. Filter only their form availability, using own-key presence in the current JSON node. Keep presence separate from rendered emptiness, defaults and validation. Use the existing per-path draft edit for a change or explicit removal. The same rule applies to the existing remote rule-set editor's `download_detour` row. Its replacement, `http_client`, remains reachable in JSON. Cataloging an old key does not change which configs the core accepts.

Preserve the MCP response keys for types, conditions, references, legacy comments and manual notes. Where an MCP lookup reaches several variants, return new metadata only when every applicable variant agrees. The panel has the concrete form context and can show the more specific metadata.

## Risks / Trade-offs

- The fork docs use shared pages, combined headings and admonitions. Cover those shapes, include a variant collision test and fail freshness checks when generated artifacts differ.
- The editor's empty-value normalization can collapse explicitly configured legacy values. Check own-key presence before layout, and exercise supported empty values through neighbouring edits and explicit removal.
- Fields accepted by the form schema can still be rejected by the running core. Use a compatible legacy fixture on the pinned core in a disposable stand and keep core validation authoritative.

## Migration Plan

Regenerate and commit the artifacts together with the generator. Existing configs and the draft format require no migration. Reverting the change restores the earlier display and reference output.
