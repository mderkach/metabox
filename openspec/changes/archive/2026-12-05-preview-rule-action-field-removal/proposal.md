# Proposal

## Why

Changing a routing rule action can remove settings as soon as an option is picked. The operator needs to see which settings will be lost and decide before the draft changes ([#270](https://github.com/mderkach/metabox/issues/270)).

## What Changes

- List the populated fields that the new action cannot use next to the action picker. Let the operator confirm or cancel.
- Offer Undo for the confirmed draft edit. An action that removes no populated fields follows the normal form flow.

## Capabilities

### New Capabilities

None.

### Modified Capabilities

- `routing-rules` gains a preview and recovery for destructive changes to the action.

## Impact

The routing rule form, draft editing and English and Russian UI text.

## Out of scope

- Editing action-specific settings in the form. These remain editable in the rule JSON.
- General draft history and changes to the history of applied versions.

## Open questions

None.
