## ADDED Requirements

### Requirement: AC-158 Raw JSON indentation is configurable per browser

The whole-config JSON editor and per-entry raw JSON views SHALL default to `Auto` indentation detected from the edited text (falling back to `2 spaces` when unindented, and showing the detected unit) and SHALL let the user choose `Auto`, `2 spaces`, `4 spaces`, or `Tab`, persisted per browser across reloads and sign-out (UX-1, UX-3). The active unit SHALL govern `Tab`, `Shift+Tab`, and `Enter` auto-indent without rewriting untouched lines (AC-24).

#### Scenario: Auto detects the file indent unit and shows it by default

- **GIVEN** a raw JSON view opened with no saved indent preference
- **WHEN** the edited text uses tabs, 4 spaces, or another leading space width on its first indented line
- **THEN** the indent control defaults to `Auto`, labels the detected unit, and uses that unit for indentation keys
- **WHEN** the edited text has no indented line yet, such as `{}` or a single-line object
- **THEN** `Auto` falls back to `2 spaces` and labels `2 spaces` as the active unit

#### Scenario: Changing the indent setting leaves untouched lines as they are

- **GIVEN** an existing configuration or entry with 2-space, tab, or mixed indentation
- **WHEN** the user switches the indent setting to `4 spaces` or `Tab` without editing the text
- **THEN** no character of the document or draft is modified and untouched lines retain their original whitespace byte for byte

#### Scenario: Tab and Shift+Tab indent and outdent with the chosen unit

- **GIVEN** a raw JSON view with the indent setting set to `4 spaces` or `Tab` on a new `{}` or 2-space document
- **WHEN** the user presses `Tab` at a caret or across selected lines, and then presses `Shift+Tab`
- **THEN** `Tab` inserts the chosen unit (indenting each non-empty selected line and preserving the selection) and `Shift+Tab` removes up to one chosen unit from the touched lines while remaining undoable with browser undo

#### Scenario: Enter continues indentation and steps into open brackets

- **GIVEN** a raw JSON view with an active indent unit (either `Auto`-detected or explicitly chosen)
- **WHEN** the user presses `Enter` on an indented line
- **THEN** the new line inherits the current line's leading whitespace without rewriting surrounding lines
- **WHEN** the user presses `Enter` after an opening `{` or `[`, or with the caret between matching `{}` or `[]`
- **THEN** the new line adds one active indent unit beyond the current line's leading whitespace, and a matching closing `}` or `]` immediately after the caret moves to its own line aligned with the opening line's leading whitespace while keeping the caret on the indented middle line

#### Scenario: The indent preference persists per browser across reloads, raw JSON views, and sign-out

- **GIVEN** the user selects `4 spaces` in the whole-config JSON editor or a per-entry raw JSON view
- **WHEN** the user opens another raw JSON view, reloads the page, or signs out and signs back in on the same browser
- **THEN** the indent setting remains `4 spaces` across every raw JSON view
- **WHEN** browser storage is unavailable or contains an unrecognized value
- **THEN** the indent control falls back to `Auto` without failing to render or edit
