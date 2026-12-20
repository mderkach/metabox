# ADR-0100. Slide detail panels over lists below section toolbars

- Status: Accepted
- Date: 2026-12-02
- Deciders: repository owner
- Supersedes: [ADR-0049](./ADR-0049-slide-side-panels-and-float-the-apply-bar-with-css-transitions.md) for desktop detail panel placement outside the inline Routes Editor

## Context and problem statement

[ADR-0049](./ADR-0049-slide-side-panels-and-float-the-apply-bar-with-css-transitions.md) chose a desktop column that narrowed the list when opened. The shared layout instead places the panel across the right edge while keeping the list at full width. The overlay covers right-aligned actions when a toolbar is part of its positioning area. At 1280 CSS pixels an open outbound editor can cover **Add node**. Existing routing rules already open beneath their rows under [ADR-0099](./ADR-0099-edit-routing-rules-inline-beneath-their-row.md), as shown in the v11 Routes design.

## Decision drivers

- Keep the list width and row positions stable when opening, changing or closing a detail panel.
- Keep actions that affect the full list reachable while a detail panel is open.
- Preserve the shared motion, focus return and phone sheet behavior.

## Considered options

1. **Use a column that narrows the list.** A column leaves every cell and toolbar action visible. It makes wrapped rows change height when the column appears or collapses. Rejected for the remaining shared desktop panels.
2. **Overlay the list rows with the toolbar above the overlay.** The list retains its width. A detail panel can cover cells in other rows, and the section needs to place its toolbar outside the panel's positioning area. Chosen.
3. **Keep the overlay over the entire list card.** Geometry stays stable, but toolbar actions can be pointer-inaccessible. Rejected.

## Decision outcome

The desktop detail panel covers the right edge of the list with the existing translation and opacity. Its containing area starts below the node list toolbar. The toolbar and list can share one card surface. Keep new-rule creation reachable from the Routes toolbar while a rule is expanded inline.

The panel can extend past the last visible row. The surrounding view scrolls the entire form. Keep the sheet and floating Apply bar behavior from the earlier decision.

## Consequences

### Positive

- Opening a detail panel keeps the list width and row heights.
- A user can switch directly from editing an existing node to opening the new-node form.

### Negative

- The overlay can obscure right-side cells while open. Operators can close it to read the underlying list.

## Compatibility, migration and rollback

There is no configuration or storage migration. To roll back the visual change, move the node toolbar into the list card within the shared panel layout.

## Validation

- Run `pnpm --filter web exec vitest run --project browser SectionPage.browser EditorPage.browser -t "desktop add action"`. At 1280 CSS pixels [SectionPage.browser.test.tsx](../../apps/web/src/pages/Section/__tests__/SectionPage.browser.test.tsx) and [EditorPage.browser.test.tsx](../../apps/web/src/pages/Editor/__tests__/EditorPage.browser.test.tsx) click the add action with a node or inline rule editor open and check that merely opening the new form leaves the draft clean.
- Governed files: `apps/web/src/shared/ui/SidePanelLayout.tsx`, `apps/web/src/shared/ui/SidePanelLayoutPanel.tsx`, `apps/web/src/pages/Section/ui/SectionNodes.tsx` and `apps/web/src/pages/Editor/ui/EditorPage.tsx`.
- Run `make trace-check` to check the decision links.

## Links

- [Panel motion guide](../../apps/web/docs/guides/Styles.md#transition-animation)
- [Issue #251](https://github.com/mderkach/metabox/issues/251)
