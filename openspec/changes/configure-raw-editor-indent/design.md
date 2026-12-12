# Design

## Design brief

- **Job.** An operator opens `Routes → JSON` (`RawConfigPage`) or an entry's `JSON` tab / raw block (`ConfigNodeRawEditor`, `RuleRawEditor`) to write a config from `{}` or edit a file whose indentation is mixed or uses 4 spaces or tabs. When file detection already matches, `Auto` stays out of the way while showing what unit was detected; when the file is empty, single-line, or inconsistent, the operator picks `2 spaces`, `4 spaces`, or `Tab` once and gets consistent `Tab`, `Shift+Tab`, and `Enter` indentation across every raw JSON view without rewriting untouched lines.
- **Whole-config JSON editor (`Routes → JSON`).** Keep the existing toolbar order in `ConfigRawEditor` (`SearchInput`, match counter and previous/next buttons on the left; view controls pushed right via `ml-auto` on `ConfigRawOutline`) and place the compact `JsonIndentSelect` control in the right-hand view-controls cluster between `Go to a section` (`ConfigRawOutline`) and `Wrap lines` (`WrapText`):
  - Render a compact `Select` (`SelectTrigger` with `size="sm"`, `min-w-36`, `tabular-nums`, `max-md:min-h-11` / `pointer-coarse:min-h-11` for `44 px` coarse-pointer touch targets) using the existing neutral `border-input` surface tokens ([ADR-0013](../../../docs/adr/ADR-0013-build-the-panel-palette-on-routing-semantics.md)).
  - Accessible name: `aria-label="Indentation"` (`Отступ`).
  - Trigger and menu labels (sentence case, English and Russian):
    - `Auto (2 spaces)` / `Auto (4 spaces)` / `Auto (N spaces)` / `Auto (Tab)` (`Авто (2 пробела)` / `Авто (4 пробела)` / `Авто (N пробелов)` / `Авто (табуляция)`), always reflecting the unit `detectIndent` resolves from the current editor text.
    - `2 spaces` (`2 пробела`)
    - `4 spaces` (`4 пробела`)
    - `Tab` (`Табуляция`)
  - Keeping a reserved minimum width (`min-w-36`) prevents neighboring toolbar buttons (`Go to a section`, `Wrap lines`, and any trailing secret-reveal control from `mask-raw-json-secrets`) from shifting horizontally when the detected unit or user choice changes.
- **Per-entry raw JSON views (`ConfigNodeRawEditor` and `RuleRawEditor` via `JsonDraftEntry`).**
  - Render a compact single-row bar (`flex flex-wrap items-center justify-end gap-2`) directly above `JsonTextarea` in `JsonDraftEntry` holding the same `JsonIndentSelect` (`size="sm"`).
  - When combined with the per-entry header bar from `mask-raw-json-secrets`, `JsonIndentSelect` sits on the trailing view-controls side of that same bar (disabled while `JsonTextarea` is `readOnly`, while still displaying the detected or selected unit) so per-entry editors never stack two header rows.
- **Visual alignment, keyboard, and assistive behavior.**
  - Add `tab-4` (`tab-size: 4`) to `JSON_CODE` (`apps/web/src/shared/ui/styles.ts`) so the line-number gutter, `<pre>` syntax-highlight layer, and transparent `<textarea>` render `\t` characters at an identical 4-column width instead of the browser default 8 columns, keeping caret and selection overlay alignment exact across font sizes and `200%` text zoom.
  - Inside `JsonTextarea`, `Tab`, `Shift+Tab`, and plain `Enter` (without `Ctrl`, `Alt`, `Meta`, `Shift`, or active input-method editor (`IME`) composition) apply edits through `replaceText` so browser Undo (`Ctrl+Z` / `Cmd+Z`) reverts each indentation or auto-indented line break in a single step.
  - `Escape` followed by `Tab` or `Shift+Tab` continues to move keyboard focus out of `JsonTextarea` to the next or previous control (`JsonIndentSelect` above or the next action below), and closing the `JsonIndentSelect` popup with `Escape` returns focus to its trigger without dismissing an enclosing side sheet or dialog.
- **Prototype and review states.** Exercise four states on the mock stand (`make dev-mock`) in English and Russian, dark and light themes, forced colors, pointer and keyboard, at `1280x800`, `375x812`, and `320 px` with `200%` text zoom:
  1. `Routes → JSON` on a 2-space config (`Auto (2 spaces)`), a 4-space config (`Auto (4 spaces)`), a tab-indented config (`Auto (Tab)`), and a minimal `{}` config (`Auto (2 spaces)` fallback).
  2. Switching `JsonIndentSelect` to `4 spaces` and `Tab` on an existing 2-space config with comments and trailing commas: confirming untouched lines stay unchanged, then pressing `Enter` inside `{}` / `[]` and `Tab` / `Shift+Tab` across multi-line selections, followed by browser Undo.
  3. Opening an outbound `JSON` tab, an inline routing-rule `JSON` tab, and an unrecognized `services` raw block (unrecognized-node preservation `AC-25`): confirming `JsonIndentSelect` reflects the shared browser setting and updates `Routes → JSON` immediately when changed.
  4. Reloading the page and signing out / signing back in on a password-protected mock stand: confirming the indent choice persists while `metabox.config.draft` is cleared on sign-out ([ADR-0065](../../../docs/adr/ADR-0065-keep-the-draft-text-in-localstorage-and-clear-it-on-logout.md)).

## Context

See [`proposal.md`](./proposal.md) for motivation and [`specs/json-editing/spec.md`](./specs/json-editing/spec.md) (`AC-158`) for behavior requirements.

Currently:

- `detectIndent(text)` in `apps/web/src/shared/lib/jsonc.ts` inspects the first indented line (`/\n([\t ]+)\S/`), returning `{ tabSize: indent.length, insertSpaces: !indent.startsWith('\t') }` or falling back to `{ tabSize: 2, insertSpaces: true }` when no indented line exists.
- `JsonTextarea` (`apps/web/src/shared/ui/JsonTextarea.tsx`) hardcodes `indentUnit(input.value)` inside `onKeyDown` for `Tab` and `Shift+Tab`, and does not intercept `Enter`.
- `ConfigRawEditor` (`apps/web/src/widgets/Config/ConfigRawEditor/lib/ConfigRawEditor.wrap.ts`) already persists `metabox.rawEditor.wrap` in `localStorage` with Zod validation and `try / catch` fallback for restricted browser storage.
- `JsonDraftEntry` (`apps/web/src/shared/ui/JsonDraftEntry.tsx`, in `shared/ui`) wraps `JsonTextarea` for both `ConfigNodeRawEditor` (`features/Config/ConfigNodeRaw`) and `RuleRawEditor` (`features/Rule/RuleRaw`). Under Feature-Sliced Design (`FSD`), `shared/ui` cannot import from `widgets`, `features`, or `entities`, while `widgets/Config/ConfigRawEditor` and `shared/ui/JsonDraftEntry` both consume `shared/lib`, `shared/ui`, and `SHARED_NS` ([ADR-0019](../../../docs/adr/ADR-0019-keep-interface-texts-in-the-slice-and-load-them-over-the-network.md), [ADR-0045](../../../docs/adr/ADR-0045-split-document-and-server-state-and-keep-a-folder-per-project.md)).

## Goals / Non-Goals

**Goals:**

- Keep one source of truth for the browser's raw-editor indent preference across `ConfigRawEditor` and `JsonDraftEntry` without adding a fourth global Zustand store (`apps/web/docs/guides/StateManagement.md`) or new runtime dependencies.
- Preserve pixel-identical metrics between `JsonTextarea`'s `<pre>` highlight overlay and `<textarea>` for both space and tab indentation.
- Guarantee that changing the setting never mutates `ConfigDocumentStore` or marks a clean config dirty ([ADR-0043](../../../docs/adr/ADR-0043-treat-manual-json-as-a-feature-and-split-save-from-apply.md)).

**Non-Goals:**

- Changing how `Config.model.ts` (`formatOf`) or `ConfigDnsEdit.property.ts` serialize form edits via `jsonc-parser` `modify`.
- Auto-reindenting pasted multi-line blocks or closing brackets typed by hand (`}` outdent-on-type).

## Decisions

### 1. Shared browser preference in `shared/lib/rawIndent.ts` synchronized via `useSyncExternalStore` and kept across sign-out

**Chosen:** Store the mode under `STORAGE_KEY = 'metabox.rawEditor.indent'` validated by `z.enum(['auto', '2', '4', 'tab'])`, defaulting to `'auto'` when unset, invalid, or when `localStorage` throws. Expose `useRawEditorIndent()` in `apps/web/src/shared/lib/rawIndent.ts` backed by `useSyncExternalStore` over an in-module listener set plus the window `storage` event, writing to `localStorage` only when the user selects a mode. Do not clear `metabox.rawEditor.indent` in `useLogout`.

**Alternatives considered and rejected:**

- _Clearing `metabox.rawEditor.indent` on sign-out_: [ADR-0065](../../../docs/adr/ADR-0065-keep-the-draft-text-in-localstorage-and-clear-it-on-logout.md) clears `metabox.config.draft` on sign-out because the draft holds router credentials and configuration bytes. Like `theme`, `metabox.language`, `metabox.sidebar.collapsed`, `metabox.connections.view`, and `metabox.rawEditor.wrap` (`apps/web/docs/guides/Tables.md#the-view-survives-a-reload`), `'auto' | '2' | '4' | 'tab'` carries zero configuration data; wiping personal interface settings on every sign-out forces the operator to reconfigure the editor repeatedly. Lazy write-on-change also preserves existing `useLogout` storage assertions when no preference was changed.
- _Independent `useState(readIndent)` per mounted component (copying `useRawEditorWrap`)_: On `Routes → Editor`, an entry's `JSON` tab stays mounted inside `<Activity>` (`ConfigNodeEditor`, `RulePanel`); independent local state would go stale across mounted raw editors or open tabs until remount. `useSyncExternalStore` synchronizes every mounted raw JSON view in a dozen lines without introducing a global Zustand store.
- _Storing the indent width in daemon settings or `ConfigDocumentStore`_: Multiple people or devices can open the router panel with different preferences, and `ConfigDocumentStore` is reset on sign-out and scoped to the config document lifecycle.

### 2. Shared `JsonIndentSelect` primitive in `shared/ui` with `SHARED_NS` keys

**Chosen:** Place `JsonIndentSelect` in `apps/web/src/shared/ui/JsonIndentSelect.tsx` (re-exported from `apps/web/src/shared/ui/index.ts`) with localization keys under `jsonTextarea.indent.*` in `apps/web/src/shared/i18n/{en,ru}.json`. `JsonIndentSelect` receives `text: string` (to compute and display `detectIndent(text)` inside the `Auto (...)` label using i18next `_one`/`_other` and Russian `_one`/`_few`/`_many` plurals), `mode: RawEditorIndentMode`, `onModeChange`, and optional `disabled?: boolean`.

**Alternatives considered and rejected:**

- _Placing the control only in `ConfigRawEditor` (`Routes → JSON`)_: Per-entry raw JSON editors (`ConfigNodeRawEditor` and `RuleRawEditor`) edit unrecognized nodes (`AC-25`) and raw rule or outbound blocks (per-entry JSON editing `AC-23`) in side panels; forcing the operator to navigate to `Routes → JSON` to see or change the active indent width breaks workflow continuity and hides why `Tab` or `Enter` inserts a given width.
- _Duplicating control markup and translation keys in `widgets/Config/ConfigRawEditor` and `shared/ui`_: Violates the single-key localization rule (`One text, one key` in `apps/web/docs/guides/Architecture&Style.md#localization`) and duplicates select item mapping.

### 3. Token-aware `Enter` auto-indentation, resolved indent unit prop on `JsonTextarea`, and `tab-4` layer parity

**Chosen:**

1. Add pure helpers in `apps/web/src/shared/ui/JsonTextarea.lib.ts`:
   - `resolveIndentUnit(text: string, mode: RawEditorIndentMode = 'auto'): string` returning `'  '` for `'2'`, `'    '` for `'4'`, `'\t'` for `'tab'`, and `indentUnit(text)` for `'auto'`.
   - `newlineIndent(text: string, start: number, end: number, unit: string): TextEdit` computing the replacement for plain `Enter`:
     - Preserve the document's line-break sequence (`const eol = text.includes('\r\n') ? '\r\n' : '\n'`).
     - Copy the current line's actual leading horizontal whitespace (`/^[\t ]*/` from line start up to `start`) as `baseIndent` so untouched outer lines with tabs or spaces keep their prefix on continuation lines.
     - Scan only the current line (`text.slice(lineStart, lineEnd)`) with `jsonc-parser`'s `createScanner(lineText, false)` (already used in `JsonTextarea.lib.ts`) to find the last non-whitespace, non-comment token ending at or before `start - lineStart` and the first non-whitespace, non-comment token starting at or after `end - lineStart`. Using the token scanner ensures `{` or `[` inside a string literal or `// line comment {` never triggers an extra indent step.
     - If the preceding token is `{` (`TOKEN.OpenBrace`) or `[` (`TOKEN.OpenBracket`) and the immediately following token on the same line (across horizontal whitespace only) is the matching `}` or `]`, replace `start` through the horizontal whitespace before the closing bracket with `${eol}${baseIndent}${unit}${eol}${baseIndent}` and place the caret after `${eol}${baseIndent}${unit}`.
     - Otherwise, if the preceding token is `{` or `[`, replace `start..end` with `${eol}${baseIndent}${unit}` and place the caret at the end of the inserted text.
     - Otherwise, replace `start..end` with `${eol}${baseIndent}` and place the caret after `${baseIndent}`.
2. Accept optional `indentUnit?: string` on `JsonTextarea` (defaulting to `indentUnit(value)` when omitted so standalone callers remain backward-compatible), pass the resolved unit to both `indentLines` (`Tab` / `Shift+Tab`) and `newlineIndent` (`Enter`), and apply both via `replaceText(input, edit)`.
3. Add `tab-4` to `JSON_CODE` in `apps/web/src/shared/ui/styles.ts` so `<pre>`, `<textarea>`, and the line-number gutter share identical `tab-size: 4` metrics.

**Alternatives considered and rejected:**

- _Regex check `/[{[]\s*$/` before the caret for `Enter` step-in_: Mis-indents after `// comment {` or `"pattern": "a{b"` split mid-string. Scanning the single current line with `createScanner` costs microseconds, adds zero dependencies, and handles JSON with comments and trailing commas (`JSONC`) accurately.
- _Changing CSS `tab-size` dynamically between `2` and `4` when the user toggles `2 spaces` vs `4 spaces`_: Shifting the rendered width of existing `\t` characters in untouched lines makes the whole document appear to jump horizontally when changing a typing preference for spaces. Fixed `tab-4` keeps existing tab-indented lines visually stable while keeping `<pre>` and `<textarea>` aligned.

## Risks / Trade-offs

- **[Toolbar crowding on `320–375 px` phone widths when search match controls are visible]** → `ConfigRawEditor`'s toolbar already uses `flex-wrap items-center gap-2`; grouping `ConfigRawOutline`, `JsonIndentSelect`, and `WrapText` keeps view controls together when wrapping, and `break-ui` verification checks `320 px` and `200%` text zoom in both English and Russian ([ADR-0078](../../../docs/adr/ADR-0078-gate-panel-design-with-the-impeccable-detector-a-brief-and-an-independent-critique.md), [ADR-0081](../../../docs/adr/ADR-0081-keep-behaviour-specs-and-changes-in-openspec.md)).
- **[Merge ordering with `mask-raw-json-secrets` (`#475`)]** → Both changes touch `JsonTextarea`, `JsonDraftEntry`, and `ConfigRawEditor`. Keeping `JsonIndentSelect` self-contained in `shared/ui`, skipping `Enter`/`Tab` interception whenever `readOnly` is true, and avoiding overlapping `MODIFIED` blocks on `AC-24` and `AC-40` keeps the merge mechanical in either landing order.
- **[Mixed whitespace when user forces `4 spaces` inside a `\t`-indented block]** → `Enter` copies the current line's existing leading prefix (`baseIndent`) and appends `unit` only for the newly opened nesting level, avoiding silent rewriting of outer indentation while honoring the user's explicit choice for new indentation steps (whole-config preservation `AC-24`, user-data preservation `UX-3`).

## Migration Plan

Frontend-only behavior and documentation update: no daemon API, configuration file, or existing `localStorage` key changes. Browsers without `metabox.rawEditor.indent` default to `'auto'`, preserving current `detectIndent` behavior on existing files while adding `Enter` auto-indentation and explicit overrides; reverting the change leaves any stored `metabox.rawEditor.indent` key harmlessly unread. Verification covers Vitest unit, component, and browser suites, Playwright mock-stand end-to-end (`e2e`) checks ([ADR-0075](../../../docs/adr/ADR-0075-run-end-to-end-scenarios-with-playwright-test-on-the-mock-stand-and-the-live-daemon.md)), `impeccable detect` and independent `impeccable critique` ([ADR-0078](../../../docs/adr/ADR-0078-gate-panel-design-with-the-impeccable-detector-a-brief-and-an-independent-critique.md)), and VitePress Russian spec translation checks ([ADR-0104](../../../docs/adr/ADR-0104-build-the-docs-site-with-vitepress-and-verify-spec-translations.md)).
