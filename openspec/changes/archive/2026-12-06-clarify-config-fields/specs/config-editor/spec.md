## ADDED Requirements

### Requirement: AC-133 Config fields have readable names and accessible help

The panel SHALL show concise, readable names for configuration options and put explanatory details in contextual help. When exposing an option’s JSON key, the panel SHALL put it in a labeled row inside contextual help, below the title and above any description. The help SHALL remain available for key-only options. Descriptions SHALL use the interface language with English as the fallback.

#### Scenario: A described field has help at its label

- **GIVEN** a field with a localized name and description
- **WHEN** the operator opens the form and activates help by pointer, touch or keyboard
- **THEN** the form shows the readable field name and help opens next to the trigger
- **AND** the exact key appears inside the help under its title, followed by the localized description
- **AND** Escape closes help and returns focus to the trigger

#### Scenario: A field has partial metadata

- **GIVEN** a field with an English description only and another field with no description
- **WHEN** the operator opens the form in Russian
- **THEN** the English description is available for the first field
- **AND** the second field’s help contains its JSON key and omits the description

#### Scenario: Panel captions use a consistent help pattern

- **GIVEN** the panel shows configuration options in schema-generated and hand-written views
- **WHEN** the operator reads an option's caption
- **THEN** the caption uses the concise readable name and the contextual help shows any exposed JSON key and available explanation
- **AND** the JSON editor, Apply diff and diagnostic references retain the actual keys and paths

### Requirement: AC-134 The editor preserves explicitly set deprecated fields

The config form SHALL show deprecated fields only when their keys are present and mark them as deprecated. An explicitly set field SHALL remain editable and removable from the draft. Opening the form, switching tabs and editing other fields SHALL preserve its value and keep it out of the Apply diff (UX-3).

#### Scenario: Unset deprecated fields stay out of the form

- **GIVEN** a node without configured deprecated fields
- **WHEN** the operator opens the form, including the advanced fields
- **THEN** the deprecated fields cannot be added through the form

#### Scenario: Explicit zero and false remain visible through a neighbouring edit

- **GIVEN** a compatible config with deprecated fields explicitly set to zero and false
- **WHEN** the operator edits a neighbouring field and switches between Form and JSON
- **THEN** the deprecated fields remain visible and marked in Form and retain their values in JSON
- **AND** the Apply diff contains the intended edit and no change to the deprecated fields

#### Scenario: Explicit empty values retain their presence

- **GIVEN** deprecated fields with explicitly set empty values accepted by the schema
- **WHEN** the operator opens the form or edits a neighbouring field
- **THEN** those fields are still present and marked, with the same values in the draft

#### Scenario: An operator can change or remove one old field

- **GIVEN** an explicitly set deprecated field
- **WHEN** the operator edits its value in Form
- **THEN** the new value is visible in JSON
- **WHEN** the operator activates the field's remove action
- **THEN** that key disappears from the form and JSON, its removal is shown in the Apply diff and the other values are preserved

#### Scenario: The same key can have a different status in another type

- **GIVEN** a remote rule set with `download_detour` and a provider with its own `download_detour`
- **WHEN** the editor displays their settings
- **THEN** the rule-set field is marked as deprecated and the provider field is presented as a current setting
