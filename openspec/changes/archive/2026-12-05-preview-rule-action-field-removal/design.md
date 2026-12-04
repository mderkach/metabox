# Design

## Design brief

- Keep the Form and JSON tabs in the expanded rule row. Put the warning directly under the action picker so the operator can still see the current action and outbound.
- Name the proposed action and list the populated fields that would disappear. Use the same label as the outbound picker and show the config keys. Keep the copy and buttons readable at 375 px and reachable by keyboard.
- Use the existing warning color, buttons and draft feedback. Cancel returns focus to the action picker. Once the edit reaches the draft, the feedback offers Undo.

## Decisions

Use the strict action schema to derive both the preview and the fields removed during the write. An empty string or list has no populated value. A boolean or number can be explicitly set to false or zero.

Follow [the inline rule editor](../../../docs/adr/ADR-0099-edit-routing-rules-inline-beneath-their-row.md) for placement and [in-place config editing](../../../docs/adr/ADR-0004-edit-config-text-in-place-on-the-client.md) for writes. The choice remains in component state until confirmation and then goes through the normal form validation and draft write. If the editable fields change before validation completes, compare the removal list again at the write boundary.

The draft store has a discard operation and separate history for applied versions. Use one reversible draft edit for the confirmed change. Its Undo restores the previous draft text and its original device base only if the resulting draft and document revision still match. This preserves existing draft edits and avoids overwriting later work or restoring text over a device reload. Undo resets the action and outbound fields of the form so they show the restored values. The JSON editor keeps pending text.
