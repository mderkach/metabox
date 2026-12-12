# Config Editor Spec Delta

## ADDED Requirements

### Requirement: AC-151 Deprecated field help opens its replacement setting

When help for a configured deprecated field has a replacement setting on the same entry, it SHALL offer an action that reveals collapsed disclosures and focuses the replacement form control, even when unset. If the replacement is editable only in JSON, help SHALL name the key to add and jump to that key or its containing object in JSON. Without a reachable target, help SHALL show plain guidance. Navigating SHALL leave the draft unchanged (UX-1 and UX-3).

#### Scenario: Follow a replacement link to an unset form control

- **GIVEN** an entry opened in Form with an explicitly set deprecated field whose replacement has a form control inside a collapsed group or advanced section and is unset
- **WHEN** the operator opens help on the deprecated field and activates the replacement action by pointer, touch, or keyboard
- **THEN** the help popover closes, every enclosing group or advanced disclosure expands, and focus moves to the replacement control for that same entry
- **AND** the draft text and Apply diff remain unchanged

#### Scenario: Open a JSON-only replacement when the key is unset

- **GIVEN** a remote rule set opened for editing with `download_detour` set and `http_client` absent while `http_client` is edited in JSON
- **WHEN** the operator opens help on the deprecated download outbound field
- **THEN** the help names the exact key `http_client` and offers the action to open HTTP client settings
- **WHEN** the operator activates that action
- **THEN** the help popover closes, the rule-set editor switches to JSON for that same rule set, and focus moves to an insertion site inside that rule set's JSON object
- **AND** the draft text, including `download_detour` and existing comments, remains unchanged

#### Scenario: Jump to an already configured JSON-only replacement key

- **GIVEN** a remote rule set with both `download_detour` and `http_client` present in the draft while `http_client` is edited in JSON
- **WHEN** the operator opens help on the deprecated download outbound field and activates the action to open HTTP client settings
- **THEN** the rule-set editor switches to JSON for that same rule set, focuses the JSON editor, and selects the existing `http_client` key
- **AND** the draft text remains unchanged

#### Scenario: Show plain guidance when no single-entry target is reachable

- **GIVEN** a configured deprecated field with no single-entry replacement target, or a deprecated field caption shown in a read-only summary outside an entry editor
- **WHEN** the operator opens help for that field
- **THEN** the help shows the JSON key and available deprecation guidance as plain text without a replacement link or disabled action control

#### Scenario: Setting the replacement and removing the old field stay separate actions

- **GIVEN** the operator followed the replacement action from a deprecated field's help and configured the replacement value in Form or JSON
- **WHEN** the operator views Form without removing the deprecated field
- **THEN** both the replacement value and the marked deprecated field remain in the draft
- **WHEN** the operator activates the deprecated field's remove action
- **THEN** only the deprecated key is deleted and the replacement value stays intact
