# Spec Delta

## ADDED Requirements

### Requirement: AC-130 The rule form previews fields removed by an action change

The rule form SHALL list the populated fields incompatible with the chosen action by the action picker. The draft retains its current action and fields until confirmation. Cancelling leaves the rule as it was. A confirmed removal offers Undo while it is the latest config edit. A change with no populated fields to remove follows the normal form flow (UX-2 and UX-3).

#### Scenario: Preview, cancel and confirm a change from route to reject

- **GIVEN** an open route rule with an outbound, routing options and matching conditions
- **WHEN** the operator chooses reject
- **THEN** the form lists only the populated action fields that would be removed and the draft text is unchanged
- **WHEN** the operator cancels
- **THEN** the form and draft still show the route rule and its outbound
- **WHEN** the operator chooses reject again and confirms
- **THEN** a single edit changes the action and removes the incompatible fields while preserving the conditions

#### Scenario: Undo restores the draft from before the action changed

- **GIVEN** a confirmed action change removed populated fields
- **WHEN** the operator chooses Undo while that edit is the latest config edit
- **THEN** the prior rule and removed fields return with their original text and earlier draft edits and their device base remain

#### Scenario: Undo cannot overwrite a later config edit

- **GIVEN** a confirmed action change and a later config text edit
- **WHEN** the operator tries to undo that action change
- **THEN** the current draft is retained and the form reports that the change can no longer be undone

#### Scenario: Change an action with no populated fields to remove

- **GIVEN** an open rule without populated fields specific to its current action
- **WHEN** the operator chooses another action
- **THEN** the form follows its normal write and validation flow without a removal warning

#### Scenario: An intervening JSON edit adds a field that would be removed

- **GIVEN** a change from reject to route is waiting for an outbound
- **WHEN** the operator adds a reject method in JSON and then selects an outbound in the form
- **THEN** the form lists the method for confirmation and the existing draft stays intact until confirmed

#### Scenario: Confirm and undo from an expanded rule on a phone

- **GIVEN** the Routes Editor on a phone with a route rule expanded in the list
- **WHEN** the operator chooses reject, confirms removal of the outbound and then uses Undo
- **THEN** the warning and its controls fit without horizontal scrolling and the expanded form returns to the original action and outbound
- **AND** an incomplete edit in the rule JSON stays in its editor
