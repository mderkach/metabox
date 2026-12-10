# Proposal

## Why

While node forms, read-only Model Context Protocol (`MCP`) responses, and subscription diagnostics hide credentials under acceptance criteria `AC-66`, `AC-73`, and `AC-119`, the whole-config raw JSON editor (`AC-24`) and per-entry raw JSON views (`AC-23`, `AC-25`, `AC-120`) display passwords, universally unique identifiers (`UUID`s), private keys, tokens, and Uniform Resource Locator (`URL`) credentials in plain text as soon as the view opens. In addition, the Apply diff preview masks only a small subset of outbound and subscription fields while scalar setting summaries print secret values directly, leaving router credentials exposed on screen and unable to fail closed when JSON with comments and trailing commas (`JSONC`) is incomplete or contains vendor fields outside the generated secret field catalogue ([#475](https://github.com/mderkach/metabox/issues/475)).

## What Changes

- Mask credentials by default in a read-only view across both the whole-config raw JSON editor and per-entry raw JSON editors (section entry `JSON` tabs, inline routing-rule `JSON` tabs, and unrecognized-entry raw blocks), using an explicit reveal-to-edit toggle that unlocks editing of the underlying source without ever writing masked placeholders into the draft or applied configuration.
- Extend shared client-side secret classification beyond the generated secret field catalogue so unclassifiable inputs fail closed in masked views: unknown or vendor fields outside the generated schema, free-form Hypertext Transfer Protocol (`HTTP`) `headers` maps, Shadowsocks `plugin_opts`, REALITY `short_id`, URLs or proxy share links carrying credentials, credential patterns inside JSONC comments, and invalid or incomplete JSONC documents.
- Define consistent masked and revealed behavior for text selection, clipboard copy, search, section and issue navigation, Apply diff preview and change summaries (defaulting to masked with an explicit reveal toggle on the diff text while sending exact unmasked draft bytes on Apply), assistive technology, and forced-colors rendering, plus a paste guard preventing copied `••••••` placeholders from replacing real credentials.

## Capabilities

### New Capabilities

None.

### Modified Capabilities

- `json-editing`: add `AC-147` (default masked read-only presentation, explicit reveal-to-edit, placeholder-leakage prevention, and fail-closed masking for broken JSONC and unclassifiable fields) and `AC-148` (selection, copy, search, navigation, Apply diff preview, export boundaries, and accessible output across masked and revealed states), and align `AC-24` and `AC-40` so masking does not alter stored bytes or Apply payloads.
- `access`: update `AC-66` to remove the historical exception that left per-entry and whole-config raw JSON unmasked and align form secret masking with masked-by-default Apply diff previews (`AC-148`).

## Impact

- Shared JSONC masking and placeholder-guard helpers in `apps/web/src/entities/Config` (consolidating `Config.secrets.ts`, `Config.preview.ts`, and `Config.schemaShape.ts` over `SECRET_FIELD_KEYS` from `apps/web/src/shared/api/generated.ts`).
- Shared text editor primitives (`apps/web/src/shared/ui/JsonTextarea.tsx`, `JsonTextarea.lib.ts`, `JsonDraftEntry.tsx`), whole-config raw editor (`apps/web/src/widgets/Config/ConfigRawEditor`), per-entry raw editors (`apps/web/src/entities/Config/model/Config.rawEntry.ts`, `apps/web/src/features/Config/ConfigNodeRaw`, `apps/web/src/features/Rule/RuleRaw`, `apps/web/src/widgets/Config/ConfigNode`, `apps/web/src/widgets/Rule/RulePanel`), and Apply diff preview and summaries (`apps/web/src/features/Config/ConfigApply`).
- English and Russian slice dictionaries (`i18n/{en,ru}.json`), user documentation (`README.md`, `README.ru.md`), derived Russian specification pages (`apps/docs/ru/specs/`), and verification mappings (`docs/Verification.md`). No daemon HTTP routes, configuration file formats, or Apply/rollback wire protocols change.

## Out of scope

- Server-side diagnostic bundle redaction and non-restorable troubleshooting exports, covered by [#559](https://github.com/mderkach/metabox/issues/559) (`openspec/changes/export-diagnostic-bundle/`).
- Full installation backup and restore archives in `Settings → System`, covered by [#558](https://github.com/mderkach/metabox/issues/558) (`openspec/changes/backup-and-restore-installation/`).
- Read-only `MCP` redaction (`AC-73`), where secrets stay permanently masked with no reveal action.
- Replacing the lightweight `jsonc-parser` overlay textarea with a third-party code-editor framework such as CodeMirror or Monaco.
- Changing the daemon Apply transaction, `sing-box check` validation, confirmation window, or version-history rollback protocol (`AC-13`, `AC-15`).

## Open questions

None.
