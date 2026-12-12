# Proposal

## Why

In the raw JSON text editor (`ConfigRawEditor` and `JsonTextarea`), `Tab` and `Shift+Tab` indent and outdent lines using the indent unit detected from the first indented line of the text ([#155](https://github.com/mderkach/metabox/pull/155)), while `Enter` inserts an unindented line break. When editing a brand-new configuration (`{}`), an unindented single-line object, or a file with inconsistent mixed indentation, the operator cannot choose the indent width (`2 spaces`, `4 spaces`, or `Tab`) or get matching `Enter` auto-indentation ([#242](https://github.com/mderkach/metabox/issues/242)).

## What Changes

- Add a compact indent-width control for raw JSON views supporting `Auto` (detected from the edited text by default, falling back to `2 spaces` when no indented line exists and showing the detected unit in the control label) plus explicit `2 spaces`, `4 spaces`, and `Tab` choices.
- Persist the selected indent mode per browser in `localStorage` (`metabox.rawEditor.indent`) as a non-sensitive personal interface preference that survives page reloads and explicit sign-out, like theme, interface language, and line wrapping.
- Apply the active indent unit consistently across both the whole-config JSON editor (`Routes → JSON`) and per-entry raw JSON editors (section entry `JSON` tabs, inline routing-rule `JSON` tabs, and unrecognized-entry raw blocks) for `Tab`, `Shift+Tab`, and `Enter` auto-indentation without reformatting untouched lines of the existing document.

## Capabilities

### New Capabilities

None.

### Modified Capabilities

- `json-editing`: add acceptance criterion `AC-158` specifying per-browser configurable raw JSON indentation (`Auto` with visible detected unit by default, `2 spaces`, `4 spaces`, and `Tab`), persistence across reloads and sign-out, and line-local `Tab`, `Shift+Tab`, and `Enter` auto-indentation without rewriting untouched lines.

## Impact

- Shared raw-editor indentation preference and editing helpers in `apps/web/src/shared/lib/` and `apps/web/src/shared/ui/` (`JsonTextarea.tsx`, `JsonTextarea.lib.ts`, `JsonDraftEntry.tsx`, `JsonIndentSelect.tsx`, `styles.ts`).
- Whole-config raw JSON editor toolbar in `apps/web/src/widgets/Config/ConfigRawEditor/ui/ConfigRawEditor.tsx` and per-entry raw JSON views (`apps/web/src/features/Config/ConfigNodeRaw`, `apps/web/src/features/Rule/RuleRaw` via `JsonDraftEntry`).
- Shared English and Russian interface dictionaries (`apps/web/src/shared/i18n/{en,ru}.json`), user documentation (`README.md`, `README.ru.md`), derived Russian specification translation (`apps/docs/ru/specs/json-editing.md`), and verification mappings (`docs/Verification.md`). No daemon API endpoints, generated schemas, or Apply wire payloads change.

## Out of scope

- Whole-file reformatting ("Format document") or rewriting untouched lines when the indent setting changes, which would distort comments, trailing commas, and diff lines against whole-config preservation (`AC-24`) and user-data preservation (`UX-3`).
- Overriding `detectIndent` inside form-driven `jsonc-parser` structural patches (`apps/web/src/entities/Config/model/Config.model.ts` and `ConfigDnsEdit.property.ts`), which continue matching the existing file's detected indentation so form edits never introduce mixed indentation into an existing config.
- Masking secret values in raw JSON editors and Apply diffs, covered by [#475](https://github.com/mderkach/metabox/issues/475) (`openspec/changes/mask-raw-json-secrets/`).
- Replacing the lightweight `jsonc-parser` overlay `textarea` with a heavyweight code-editor runtime such as CodeMirror or Monaco.

## Open questions

None.
