## ADDED Requirements

### Requirement: AC-132 A rule condition suggests domains from active connections

The Domain and Domain and subdomains conditions SHALL offer distinct domains from the panel's current connection snapshot, using the existing chip autocomplete. Both fields SHALL continue to accept manual input and editing independently of the suggestion source.

#### Scenario: Open a domain condition directly from Routes Editor

- **GIVEN** the panel opens directly in Routes Editor and receives an active connection snapshot with named hosts
- **WHEN** the operator focuses either domain condition in a rule form
- **THEN** the field offers complete observed hostnames from that snapshot without requiring a visit to Connections
- **AND** duplicate hosts and values already added to that field are omitted

#### Scenario: Filter, select and edit a domain value

- **GIVEN** either domain condition has available suggestions
- **WHEN** the operator types part of a domain
- **THEN** the list narrows by case-insensitive substring
- **AND** the operator can select by keyboard, pointer or touch
- **AND** choosing an option adds the complete hostname as a chip to the focused condition in the draft
- **AND** the operator can still add a custom value and edit an existing chip with the field's normal controls

#### Scenario: A search fragment does not become a condition

- **GIVEN** the operator types a domain fragment to narrow the list
- **WHEN** the operator closes the list or moves focus without a selection or confirmation
- **THEN** the fragment stays editable in the field and the rule draft keeps its committed values
- **AND** a custom value reaches the draft after the operator confirms it with Enter or a separator

#### Scenario: Enter a domain when suggestions are absent

- **GIVEN** the active snapshot has no hosts, the source is unavailable, or the typed text has no match
- **WHEN** the operator enters a value manually
- **THEN** the field offers no stale or unrelated option
- **AND** manual entry, paste and editing are available

#### Scenario: A connection update arrives during editing

- **GIVEN** a domain condition is focused and its suggestion list is open
- **WHEN** a later connection snapshot arrives
- **THEN** its candidate set and order, typed text, chips, input focus and keyboard highlight are preserved
- **AND** a newly opened suggestion list uses the latest available snapshot

#### Scenario: Use a long domain on a narrow screen

- **GIVEN** a rule is expanded at 375 CSS pixels and its bounded list includes long domains
- **WHEN** the operator opens suggestions near the bottom of the editor
- **THEN** the field and the options are operable without horizontal scrolling the page
- **AND** at least three ordinary options are fully reachable by touch when enough matches exist and the viewport can fit them
- **AND** choosing a long domain stores its complete value

#### Scenario: Type while 5000 connections are active

- **GIVEN** the mock panel receives snapshots of 5000 active connections
- **WHEN** the operator types in an open domain condition while new snapshots arrive
- **THEN** filtering remains responsive within the main-thread budget of NFR-2 and the field offers a bounded number of results
