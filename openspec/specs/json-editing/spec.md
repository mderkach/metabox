# JSON Editing Specification

## Purpose

Editing a node or the whole config as text: the raw mode, the text editor, the draft that holds unapplied edits and survives a reload.

## Requirements

### Requirement: AC-23 A node is edited as JSON

Any config node SHALL be able to be opened in raw mode and edited as JSON; the changes go back into the model without losing other data. The criterion is closed by forms for an existing `remote` set and the `route` and `dns` scalars (`final`, `strategy` and neighbors); the rest stays in raw mode (OQ-21, 2026-10-09).

#### Scenario: A node edit by text lands precisely

- **GIVEN** an outbound open on the JSON tab
- **WHEN** its text is edited
- **THEN** the draft gets the edit and the comment and the neighbouring node are intact

#### Scenario: Form input survives a switch to JSON

- **GIVEN** a node with a field typed in the form
- **WHEN** the user switches to JSON and back
- **THEN** the typed value is still there

#### Scenario: A remote rule set is edited by its form

- **GIVEN** an existing remote rule set
- **WHEN** its tag is edited in the form
- **THEN** one line of the file changes and the address and other fields remain

#### Scenario: route.final is edited by the form

- **GIVEN** the route scalars form
- **WHEN** `route.final` is changed
- **THEN** one line changes and the rules and rule sets are untouched

#### Scenario: dns.strategy is edited by the form

- **GIVEN** the dns scalars form
- **WHEN** `dns.strategy` is changed
- **THEN** one line changes and the comment and servers are kept

### Requirement: AC-24 The whole config is edited as JSON

There SHALL be a mode for editing the JSON of the whole config in the web.

#### Scenario: The file is shown as is

- **GIVEN** a config on the device
- **WHEN** the config text screen opens
- **THEN** it shows the file as it is on the device

#### Scenario: An edit goes to the draft

- **GIVEN** the config text screen
- **WHEN** the text is edited
- **THEN** the draft gets the edit and the file on the device is not touched

#### Scenario: A config the schema rejects still opens as text

- **GIVEN** a config the schema did not accept
- **WHEN** the config text screen opens
- **THEN** the text is editable while forms are unavailable

### Requirement: AC-25 An unrecognized node is a raw block

A node the model did not recognize SHALL be shown as a raw block marked "not covered by the UI" and saved without distortion; a form for this node is unavailable, the rest of the config is edited normally.

#### Scenario: A node with an unknown field opens as text

- **GIVEN** an outbound with a field the schema does not know
- **WHEN** it is opened
- **THEN** it is marked as unknown to the panel, the form tab is disabled and the JSON tab holds the node

#### Scenario: An unrecognized rule is edited as text

- **GIVEN** a routing rule the schema does not recognize
- **WHEN** it is opened from the rules list
- **THEN** it is marked "not covered by the UI", has no form and is edited as text

#### Scenario: Unknown nodes are saved without distortion

- **GIVEN** a config with unknown nodes
- **WHEN** a neighbouring field is edited
- **THEN** the unknown nodes are in the text as before

### Requirement: AC-26 Edits go to the draft and Apply needs sing-box check

An edit SHALL go into the draft even with warnings, without a separate save step; Apply is rejected if `sing-box check` did not pass, and shows the binary output.

#### Scenario: An edit with a warning goes into the draft

- **GIVEN** a rule open as text
- **WHEN** it is edited into a shape the panel does not recognize
- **THEN** the draft gets the rule as typed and the panel shows a warning

#### Scenario: An edit needs no save step

- **GIVEN** a loaded config
- **WHEN** an edit is made
- **THEN** it is in the draft and the applied config stays as it was

#### Scenario: A failed check writes nothing

- **GIVEN** a config that `sing-box check` rejects
- **WHEN** it is applied
- **THEN** the apply stops before anything is written

#### Scenario: The binary output reaches the client

- **GIVEN** a config that `sing-box check` rejects
- **WHEN** Apply is sent to the daemon
- **THEN** the response carries the binary output verbatim

#### Scenario: The panel shows the binary output

- **GIVEN** an Apply the binary rejected
- **WHEN** the result is shown
- **THEN** the apply bar shows the sing-box output

### Requirement: AC-70 The draft survives a reload

The draft SHALL survive a page reload: it is stored in the browser and restored on the next opening; if the config on the device changed in the meantime, the panel says so rather than silently applying the draft over it. Leaving the page with an unsaved draft requires browser confirmation.

#### Scenario: Edits survive a reload

- **GIVEN** a draft on an unchanged device config
- **WHEN** the page is reloaded
- **THEN** the edits are restored silently

#### Scenario: A changed device config is reported

- **GIVEN** a stored draft whose base differs from the device config
- **WHEN** the page is reloaded
- **THEN** the panel warns that the config on the device changed

#### Scenario: A restored draft is applied against the device config

- **GIVEN** a restored draft
- **WHEN** Apply is pressed
- **THEN** the panel waits for the device config and sends its fingerprint as the base

#### Scenario: The daemon refuses a stale base

- **GIVEN** an Apply whose base differs from the file on disk
- **WHEN** the daemon starts the apply
- **THEN** it refuses the apply as made over a changed config

#### Scenario: Leaving with a draft asks the browser

- **GIVEN** unapplied edits
- **WHEN** the page is left
- **THEN** the browser asks to confirm leaving

### Requirement: AC-40 The config text editor numbers lines, highlights and searches

The screen for editing the whole config as text (AC-24) SHALL show line numbers, JSON highlighting and search with navigation between matches. Highlighting and search do not change the text: Apply sends the same bytes the user sees.

#### Scenario: Line numbers

- **GIVEN** the text editor with line wrapping off
- **WHEN** it is shown
- **THEN** the lines are numbered

#### Scenario: Highlighting keeps the text

- **GIVEN** a config text
- **WHEN** it is highlighted
- **THEN** the highlighted text repeats the source verbatim

#### Scenario: Search finds every match

- **GIVEN** a config text and a query
- **WHEN** the user searches
- **THEN** every non-overlapping match is found, case-insensitive

#### Scenario: Apply sends the bytes as they are

- **GIVEN** a config with comments and a trailing comma
- **WHEN** it is sent to the daemon
- **THEN** it goes out byte for byte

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
