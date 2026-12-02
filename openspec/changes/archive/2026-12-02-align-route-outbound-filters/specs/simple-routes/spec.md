## ADDED Requirements

### Requirement: AC-129 Routes carries compatible outbound filters between Simple and Editor

Switching between Simple and the rules in Editor SHALL carry a single outbound selection if the Editor facet has no rule-set or device selection and does not select a standalone action. Simple SHALL show its available outbound tiles with counts of supported rules and place the selected outbound and a reset together near the rule list. Editor SHALL offer one control that clears query text and all active facets.

#### Scenario: Carry a single outbound between Routes views

- **GIVEN** Simple is filtered by one outbound
- **WHEN** the user switches to Editor and then returns to Simple
- **THEN** each view keeps the outbound selected and the configuration draft remains unchanged

#### Scenario: Explain an Editor filter that Simple cannot represent

- **GIVEN** the Editor filter includes multiple targets, a standalone action, a rule set, or a LAN device
- **WHEN** the user switches to Simple
- **THEN** Simple shows the unfiltered list and explains which facet could not transfer
- **AND** the notice offers a link back to the original Editor facets

#### Scenario: Clear all rule filters in one action

- **GIVEN** the user has filtered a rule list
- **WHEN** they use the reset beside the filters
- **THEN** the view shows all rules and removes the filter parameters from the address
