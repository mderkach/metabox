## MODIFIED Requirements

### Requirement: AC-76 Config field reference for agents

The agent SHALL get a field reference for a config path written as in a real config (`route.rules.3.outbound`). It SHALL preserve the value type, allowed values, tag references, conditions, fork comments and localized hand-written notes. Names, descriptions, deprecation, platform restrictions and source links SHALL come from the same pinned-fork catalog as the panel. The tool SHALL omit a claim that does not hold for every applicable variant. The tool does not read the config on the router.

#### Scenario: A path written as in a real config resolves

- **GIVEN** the field reference
- **WHEN** the agent asks for `dns.rules.0.ip_cidr`, `route.rules.3.outbound` or `outbounds.*.type`
- **THEN** it gets the value type, the node kind a tag value names, the type or action that has the field, the values a discriminator allows, and the hand-written note where one exists

#### Scenario: Every note names a known path in both languages

- **GIVEN** the notes data file
- **WHEN** each note path is asked for in English and in Russian
- **THEN** the reference resolves the path and returns the note text of that language

#### Scenario: A manual entry names a known field

- **GIVEN** the shared manual metadata
- **WHEN** the catalog is generated
- **THEN** each entry resolves to a known field and a stale or ambiguous entry fails generation

#### Scenario: The reference matches the fork schema

- **GIVEN** the generator run on the fork schema, documentation and manual metadata
- **WHEN** its outputs are compared with the committed artifacts
- **THEN** they are the same, and the field reference retains the fork's comments

#### Scenario: Shared field metadata is localized

- **GIVEN** a field with an English fork description and a Russian manual description
- **WHEN** the tool looks up the path in English and Russian
- **THEN** each response gives the corresponding description and the same deprecation, platform and reference facts as the panel

#### Scenario: No translation and no description are distinct

- **GIVEN** a field with an English description only and a field without any description
- **WHEN** the tool looks up both paths in Russian
- **THEN** the first returns the English description and the second omits it

#### Scenario: Conditional metadata does not leak across variants

- **GIVEN** a field path whose variants differ in their description or deprecation status
- **WHEN** the tool looks up the path without a specific variant
- **THEN** it omits the disputed metadata and retains the applicable field conditions
