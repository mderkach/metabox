# ADR-0099. Edit routing rules inline beneath their row in the Routes Editor

- Status: Accepted
- Date: 2026-11-30
- Deciders: repository owner
- Supersedes: [ADR-0037](./ADR-0037-edit-nodes-in-a-panel-beside-the-list.md) and [ADR-0049](./ADR-0049-slide-side-panels-and-float-the-apply-bar-with-css-transitions.md), solely for rule-editor placement and its associated motion in the Routes Editor

## Context and problem statement

In the Routes Editor (`apps/web/src/pages/Editor`), routing rules are evaluated top to bottom, so the operator needs to see a rule's position and its neighbours while editing it. Under [ADR-0037](./ADR-0037-edit-nodes-in-a-panel-beside-the-list.md) and [ADR-0049](./ADR-0049-slide-side-panels-and-float-the-apply-bar-with-css-transitions.md), editing a rule opens a side panel (`SidePanelLayout`) at `lg` and wider and a bottom sheet (`RulePanelSheet`) below `lg`.

- At desktop widths, the side panel separates the form from the row being edited and narrows or covers the list's right columns.
- At phone widths, the bottom sheet covers the rule list entirely, hiding the rule's index and neighboring order.

This decision covers only editing an existing routing rule in the Routes Editor (`AC-120`). Other surfaces (`RuleSets`, `Section`, `Connections`), the floating apply bar (`ConfigApplyBar`), creating a new rule before it has a row, and Simple mode stay outside this change.

## Decision drivers

1. **Keep rule order and neighbours visible** at both desktop and phone widths while editing a rule.
2. **Preserve virtualized list geometry and scroll context** when an expanded rule changes height (opening, closing, switching between Form and JSON, or adding/removing conditions).
3. **Preserve stable rule identity and local draft state** across keystrokes, view switches (`Form` / `JSON`), and rule reorders.
4. **Guarantee predictable keyboard access and focus return** even when a long filtered list scrolls, or when a filter, delete, or reorder removes the original trigger.
5. **Respect `ADR-0098` motion constraints**: no CSS transitions on layout properties (`height`, `grid-template-rows`); remain operable under `prefers-reduced-motion: reduce`.
6. **Keep ADR-0037 and ADR-0049 intact** for all other screens and for the floating apply bar.

## Considered options

1. **Keep the side panel and bottom sheet (ADR-0037 / ADR-0049).**
   - Pros: zero list reflow or row-height measurement changes; shared `SidePanelLayout` and `RulePanelSheet` across all screens.
   - Cons: separates the rule from its row at desktop widths and hides the list completely on phones. **Rejected** for the Routes Editor.
2. **Expand the rule editor inline beneath its row inside the virtualized list.**
   - Pros: keeps the numbered row, its conditions, action, active filters, and neighboring rules visible in one scroll context on both desktop and phone; removes the need for a separate sheet on phones.
   - Cons: requires dynamic row measurement in `@tanstack/react-virtual`, careful key stability so virtualizer recycling or keystrokes do not drop focus, and explicit focus-return handling when the opener disappears. **Chosen.**
3. **Separate route or modal dialog per rule.**
   - Pros: full-screen space for the form.
   - Cons: removes neighboring rules and filter context entirely (driver 1). **Rejected.**

## Decision outcome

In the Routes Editor, editing an existing rule opens an inline disclosure directly beneath that rule's row at both desktop and phone widths:

- **Placement and scope**: `RuleTable` renders the inline editor inside the expanded row's virtualized item container, below the summary row (`RuleRow`), spanning the row width and stacking cleanly at narrow widths without horizontal page overflow. `ADR-0037` and `ADR-0049` remain in effect for `RuleSets`, `Section`, `Connections`, and the floating `ConfigApplyBar`.
- **Measured expanded row heights**: the virtualized item wrapper uses `virtualizer.measureElement` (`ResizeObserver`), so opening, closing, switching between `Form` and `JSON`, validation messages, or dynamic field changes update the item's measured height automatically. Adjacent rows are positioned by the virtualizer's measured offsets and never overlap.
- **Stable row identity**:
  - `sing-box` rules have no built-in ID; each row is identified by its 0-based `rule.id` in `route.rules` while `selection.key` tracks the active editor session across reorders (`onMoved`) without remounting.
  - Inside the inline editor, `Form` and `JSON` edit the same canonical draft in `ConfigDocumentStore` (keyed by `revision` only when external document changes occur, not on local edits that would steal focus), preserving entered text and validation feedback across tab switches.
- **Keyboard focus return**:
  - The row's opening control exposes `aria-expanded` and `aria-controls` pointing to the inline editor region.
  - Closing the editor from within (close button or `Escape`) returns focus to the opening row control if it is still in the document, while preserving the list's scroll position.
  - If a filter change, deletion, or reorder removes the original opener from the DOM, focus moves to an available list control (such as the list container or toolbar search/action) rather than dropping to `document.body`.
- **Motion**: per `Styles.md` ("Transition animation") and [ADR-0098](./ADR-0098-lint-panel-motion-in-css-and-tailwind-utilities.md), the in-flow row expansion commits its final geometry once without animating `height` or `grid-template-rows`, and any enter opacity/transform transition uses compositor-only properties with `motion-reduce:transition-none`.

### Scope and boundaries

Applies to `apps/web/src/pages/Editor`, `apps/web/src/widgets/Rule/RuleTable`, and `apps/web/src/widgets/Rule/RulePanel` (inline rule editor). Does not change `RuleSets`, `Section`, `Connections`, `SidePanelLayout`, or `ConfigApplyBar`.

## Consequences

### Positive

- Operators always see which rule they are editing and where it sits in the evaluation order, on both desktop and phone.
- Phone and desktop share one interaction model (inline disclosure) instead of diverging into a side panel and a bottom sheet.
- Active filters, list order, and scroll position stay intact during editing.

### Negative

- Expanded rows vary significantly in height, so `@tanstack/react-virtual` relies on `ResizeObserver` re-measurement during form interactions.
- Adding a brand-new rule that is not yet in `route.rules` still needs a dedicated creation surface (or temporary placeholder) outside an existing row.

### Neutral or deferred

- `SidePanelLayout` and `RulePanelSheet` remain unchanged for `Connections`, `RuleSets`, and `Section`.

## Compatibility, migration and rollback

No daemon API or `sing-box` config format changes. The change is isolated to the Routes Editor UI (`pages/Editor`, `widgets/Rule/RuleTable`, `widgets/Rule/RulePanel`). Rollback: restore `SidePanelLayout` and `RulePanelSheet` in `EditorPage.tsx` and remove the inline expansion slot from `RuleTable`.

## Validation

- `pnpm --filter web test`: unit and component tests for `RuleTable`, `RuleRow`, `RulePanel`, and `EditorPage` covering inline expansion, `Form`/`JSON` cross-view draft sync, invalid input retention, lossless writes, draft-vs-Apply boundary, and keyboard focus return.
- `pnpm --filter web test:e2e`: Playwright end-to-end scenarios at desktop and phone widths in both themes, including reduced motion, reserved draft bar, whole-config link, and a long filtered list.
- `pnpm --filter web check:design`: source design and motion lint checks pass.
- `make trace-check`: verifies ADR and requirement traceability.
- Governed files: `apps/web/src/pages/Editor/ui/EditorPage.tsx`, `apps/web/src/widgets/Rule/RuleTable/ui/RuleTable.tsx`, `apps/web/src/widgets/Rule/RuleTable/ui/RuleRow.tsx`, `apps/web/src/widgets/Rule/RulePanel/ui/RulePanel.tsx`.

## Links

- AC-120 in [`openspec/specs/routing-rules/spec.md`](../../openspec/specs/routing-rules/spec.md) ([`2026-12-01-routes-editor`](../../openspec/changes/archive/2026-12-01-routes-editor/specs/routing-rules/spec.md))
- [ADR-0037](./ADR-0037-edit-nodes-in-a-panel-beside-the-list.md)
- [ADR-0049](./ADR-0049-slide-side-panels-and-float-the-apply-bar-with-css-transitions.md)
- [ADR-0098](./ADR-0098-lint-panel-motion-in-css-and-tailwind-utilities.md)
- `apps/web/docs/guides/Styles.md`, section "Transition animation"
