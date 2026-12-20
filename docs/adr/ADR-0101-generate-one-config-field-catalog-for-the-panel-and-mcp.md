# ADR-0101. Generate one config field catalog for the panel and MCP

- Status: Accepted
- Date: 2026-12-06
- Deciders: repository owner

## Context and problem statement

The node editor has a small list of translated field names. The read-only Model Context Protocol (MCP) field reference uses Go field comments and its own notes. Many pinned-fork descriptions exist only in Markdown. A field can be deprecated for one owner and current for another, as with the remote rule set and subscription provider forms of `download_detour`. The editor needs enough information to mark an existing legacy field without discarding data that the schema recognizes.

[ADR-0035](./ADR-0035-render-node-forms-from-the-generated-schema.md) owns how Zod schemas become forms. [ADR-0063](./ADR-0063-serve-mcp-agents-a-field-reference-generated-from-the-fork-schema.md) owns the static, read-only reference graph and its path lookup. This decision covers the catalog shared by those consumers.

## Decision drivers

- Tie documentation and deprecation to the same fork pin as the config schema.
- Keep localized descriptions and corrections in one editable source.
- Distinguish declarations and variants with the same key. Preserve legacy values and existing MCP clients.
- Keep the daemon independent of the fork module and its documentation.

## Considered options

1. **Keep the frontend strings and the daemon notes separately.** Each consumer stays small, but copy and deprecation rules drift. The pinned documentation would need to be matched twice.
2. **Read Zod comments in the panel and reuse the current Go graph.** This preserves both runtime architectures. Go comments do not supply most descriptions or consistently distinguish fields omitted from the fork's generated schema.
3. **Build a catalog once and emit data for both consumers.** The generator can combine declaration identity, schema context, Markdown and curated localization. This adds a generated panel artifact and requires checks for matching Markdown to schema fields. **Chosen.**

## Decision outcome

- `make schema` uses the existing reflected schema and reads English configuration Markdown from the pinned Go module. Metadata is associated with the declaring Go field and projected into registry and variant context for the panel. MCP gets static metadata on its reference graph, along with the existing hand-written notes.
- `tools/schemagen/fieldnotes.json` holds shared labels, declaration-specific corrections and translations, and supplemental MCP notes. A per-language manual description overrides the corresponding source text. English falls back to the field section in the fork documentation, then relevant Go field prose. Russian falls back to English. A missing description leaves the JSON key available in the panel's help and omits description data from the MCP response.
- The generator recognizes omit tags and explicit field deprecation markers. The panel checks key presence in the document independently from metadata, so the status can drive visibility without changing schema validation. The MCP tool reports new properties only where the applicable variants agree.
- The panel keeps the schema-driven renderer of ADR-0035. The daemon keeps the static reference and existing response of ADR-0063. Neither consumer parses Markdown at runtime.

## Consequences

### Positive

- Updates to the fork and to curated field descriptions feed both consumers.
- The panel can preserve legacy values while keeping unused options out of the form.
- The MCP receiver can distinguish a documented field with missing translation from a field without documentation.

### Negative

- The catalog increases generated data and the amount of documentation a fork update can change.
- Some fork pages match several option structures. Fields with no verified match have fewer details until the source mapping or manual layer is updated.

## Compatibility, migration and rollback

Existing configurations need no migration. The validation schema retains supported deprecated keys. The MCP response retains its previous keys and adds optional metadata. Reverting the generator inputs and outputs together restores the earlier presentation and reference.

## Validation

- `make schema` and `make test-schemagen` exercise sources and freshness in [the generator](../../tools/schemagen/fieldmetadata.go).
- MCP contract tests exercise [the consumer](../../apps/metaboxd/internal/mcp/fields.go), including variant agreement, localized fields and the existing notes.
- The panel resolves contextual metadata in [Config.fieldMetadata.ts](../../apps/web/src/entities/Config/model/Config.fieldMetadata.ts). [The config field browser scenario](../../apps/web/src/features/Config/ConfigNodeForm/__tests__/ConfigNodeForm.browser.test.tsx) exercises help and lossless edits.

## Links

- [#263](https://github.com/mderkach/metabox/issues/263)
- [ADR-0035](./ADR-0035-render-node-forms-from-the-generated-schema.md)
- [ADR-0063](./ADR-0063-serve-mcp-agents-a-field-reference-generated-from-the-fork-schema.md)
