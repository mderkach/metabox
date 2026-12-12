## ADDED Requirements

### Requirement: AC-147 Raw JSON views mask secrets until revealed

The whole-config JSON editor and per-entry raw JSON views SHALL display credentials masked and read-only by default whenever the source contains secrets, unclassifiable fields, or syntax errors, and SHALL unlock editing only after an explicit reveal action (UX-1, UX-3). Masking and revealing SHALL preserve the underlying source and draft bytes and SHALL NEVER write masked placeholders into the draft or applied document.

#### Scenario: Whole-config and per-entry raw views open masked and read-only when secrets are present

- **GIVEN** a configuration containing catalogued secret keys, `tls.reality.short_id`, `plugin_opts`, HTTP `headers` values, subscription `providers` URLs, or credential-bearing URLs or share links
- **WHEN** the user opens the whole-config JSON editor or the `JSON` view of an entry carrying one of those values
- **THEN** the editor renders in read-only mode with those credentials replaced by `••••••` (or `scheme://host/••••••` after the host of a masked URL), while non-secret fields including `public_key` and line numbers remain visible
- **AND** the underlying applied configuration and draft remain untouched

#### Scenario: Secret-free valid entries remain editable immediately

- **GIVEN** a valid JSON entry or configuration with no secrets, no unclassifiable or unknown fields, and no credential-bearing comments
- **WHEN** the user opens its raw JSON view
- **THEN** the text is editable immediately without a reveal step
- **AND** typing a new secret field during that active editing session keeps the field editable without locking mid-keystroke while making the hide action available

#### Scenario: Revealing unlocks editing and hiding re-masks without altering the draft

- **GIVEN** a masked raw JSON view
- **WHEN** the user activates `Show secrets`
- **THEN** the editor displays the exact underlying source text and becomes editable in place
- **WHEN** the user edits the text and activates `Hide secrets`, leaves the `JSON` tab, closes the entry panel, or reloads the page
- **THEN** the view returns to the masked read-only state while the draft retains the exact unmasked edits, comments, and formatting

#### Scenario: Moving, switching views, or replacing an entry never writes masked placeholders

- **GIVEN** a configuration with masked secrets open or previously opened in raw JSON views
- **WHEN** the user switches between `Simple`, `Editor`, `Form`, and `JSON`, reorders or renames a rule or entry, or resolves an entry conflict
- **THEN** no `••••••` placeholder is written into the draft or sent on Apply

#### Scenario: Unknown and unclassifiable fields fail closed in masked mode

- **GIVEN** an unrecognized node type, an entry with vendor keys absent from the generated schema, or a JSONC comment containing a URL with path or query credentials or a commented-out secret key-value pair
- **WHEN** the raw JSON view opens in masked mode
- **THEN** known structural identity keys (`type`, `tag`), rule-name comments, and known non-secret fields remain readable while every non-empty string value under unknown keys, unrecognized variants, and credential-bearing comment spans is masked with `••••••`
- **AND** the editor indicates that unknown or hidden values are masked in read-only mode until revealed

#### Scenario: Invalid or incomplete JSONC fails closed while preserving the unparsed text

- **GIVEN** a whole-config file, restored browser draft, or in-progress entry buffer with a JSONC syntax error such as a missing comma or unclosed string
- **WHEN** it is shown in masked mode
- **THEN** the view opens read-only, preserves line breaks, punctuation, and closed property names so the syntax error line can be located, and masks every non-empty value string, unclosed string, and unquoted unknown token with `••••••`
- **WHEN** the user activates `Show secrets`
- **THEN** the exact unparsed characters appear for repair without data loss

### Requirement: AC-148 Masked and revealed JSON views govern search, selection, copy, diff preview, and assistive output

While a raw JSON view is masked, selection, clipboard copy, search, navigation, assistive technology, and forced-colors output SHALL expose only the masked text, and revealed views SHALL expose the full source text. The Apply diff preview and change summary SHALL mask credentials by the same rules by default, offer an explicit reveal toggle on the diff text (UX-6), send the unmasked draft bytes on Apply (UX-2), and block newly pasted mask placeholders.

#### Scenario: Selection and clipboard copy expose only masked text until revealed

- **GIVEN** a raw JSON view in masked read-only mode
- **WHEN** the user selects text and copies it to the clipboard, or attempts to cut, paste, or type
- **THEN** the copied text contains the masked placeholders rather than the hidden credentials, and cut, paste, and typing make no change
- **WHEN** the user reveals secrets and selects, copies, cuts, or pastes
- **THEN** clipboard and editing operations act on the unmasked source text

#### Scenario: Whole-config search and jumps respect the displayed mask state

- **GIVEN** the whole-config JSON editor in masked mode with a secret value and visible keys, tags, hosts, and comments
- **WHEN** the user searches for the hidden secret text
- **THEN** search reports no match without revealing whether the secret exists, and notes that hidden secrets are excluded while masked
- **WHEN** the user searches for visible text or jumps via the section outline, a rule link, or a schema remark
- **THEN** the editor scrolls to and selects the target in the masked projection without revealing hidden secrets, and revealing secrets re-evaluates the active search query over the full text

#### Scenario: Apply diff preview and change summary mask secrets by default with a reveal toggle

- **GIVEN** a draft that changes a credential, subscription or download URL, unknown vendor field, or secret scalar setting such as `experimental.clash_api.secret`
- **WHEN** the user opens the Apply review dialog
- **THEN** both the change summary and the line-by-line diff mask credentials by the same shared rules as raw JSON views, and closing the dialog resets the diff back to masked
- **WHEN** the user activates `Show secrets` on the diff text and confirms Apply
- **THEN** the diff text reveals the exact unmasked lines for inspection, and Apply sends the exact unmasked draft bytes regardless of whether the diff remained masked or revealed

#### Scenario: Pasted mask placeholders cannot overwrite real credentials

- **GIVEN** a revealed raw JSON view where the user pastes or types the `••••••` mask placeholder into a credential, URL, or unknown field whose base value did not contain `••••••`
- **WHEN** the edit is evaluated for the entry draft or before Apply
- **THEN** the panel reports the placeholder at its line or field, keeps the buffer editable so the user can enter the real value, and blocks writing the placeholder into the applied configuration

#### Scenario: Masked views expose no unmasked export bypass

- **GIVEN** a masked whole-config or per-entry raw JSON view
- **WHEN** the user inspects available editor actions or saves visible page text from the browser
- **THEN** no raw-editor download action bypasses masking, and only the masked projection is present in the document tree

#### Scenario: Screen readers, keyboard traversal, and forced colors reflect masked and revealed states

- **GIVEN** a masked raw JSON view navigated by keyboard, screen reader, or forced-colors mode
- **WHEN** focus moves through the toolbar and editor field and the user toggles `Show secrets` and `Hide secrets`
- **THEN** the field exposes its read-only state and only masked characters in the accessible value, `Tab` and `Shift+Tab` move focus past the read-only field without trapping for indentation, a polite status message announces each state transition without moving focus away from the toggle button, and forced-colors mode renders the single masked text layer without duplicate overlay glyphs

## MODIFIED Requirements

### Requirement: AC-24 The whole config is edited as JSON

There SHALL be a mode for editing the JSON of the whole config in the web.

#### Scenario: The file is shown as is

- **GIVEN** a config on the device
- **WHEN** the config text screen opens on a valid secret-free file, or the user activates `Show secrets` on a masked file (AC-147)
- **THEN** it shows the file verbatim as it is on the device

#### Scenario: An edit goes to the draft

- **GIVEN** the config text screen in editable mode
- **WHEN** the text is edited
- **THEN** the draft gets the edit and the file on the device is not touched

#### Scenario: A config the schema rejects still opens as text

- **GIVEN** a config the schema did not accept
- **WHEN** the config text screen opens
- **THEN** forms are unavailable while the text screen opens masked fail-closed under AC-147 and becomes editable as raw text once revealed

### Requirement: AC-40 The config text editor numbers lines, highlights and searches

The screen for editing the whole config as text (AC-24) SHALL show line numbers, JSON highlighting and search with navigation between matches. Highlighting, masking and search SHALL NOT change the stored text: Apply sends the exact draft bytes, matching what the user sees verbatim whenever nothing is masked or secrets are revealed (AC-147, AC-148).

#### Scenario: Line numbers

- **GIVEN** the text editor with line wrapping off
- **WHEN** it is shown
- **THEN** the lines are numbered

#### Scenario: Highlighting keeps the text

- **GIVEN** a config text in revealed mode or without masked values
- **WHEN** it is highlighted
- **THEN** the highlighted text repeats the source verbatim

#### Scenario: Search finds every match

- **GIVEN** a displayed config text and a query
- **WHEN** the user searches
- **THEN** every non-overlapping match in the displayed text is found, case-insensitive

#### Scenario: Apply sends the bytes as they are

- **GIVEN** a config with comments, secrets and a trailing comma
- **WHEN** it is sent to the daemon
- **THEN** it goes out byte for byte with its unmasked source values intact
