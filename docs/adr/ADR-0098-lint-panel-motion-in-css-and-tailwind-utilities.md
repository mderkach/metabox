# ADR-0098. Lint panel motion in CSS and Tailwind utilities

- Status: Accepted
- Date: 2026-11-29
- Deciders: repository owner

## Context and problem statement

The panel has a responsiveness target under live traffic. A width transition on the sidebar and grid-track transitions on the daemon banner and proxy diagnostics changed the geometry of adjacent content on each intermediate frame. The route help disclosure also animated its block size in CSS. The existing frontend linter checks React code and Tailwind classes. It does not check properties inside authored CSS declarations and keyframes.

## Decision drivers

- Keep control over layout and paint work in both stylesheets and Tailwind classes.
- Keep every disclosure operable and preserve status announcements and reduced motion.
- Test valid and invalid inputs with the actual lint engines.
- Preserve the existing route and local transition owners.

## Considered options

1. **Use Oxlint alone.** Extend the existing Tailwind restrictions and review authored CSS manually. There is no new dependency, but CSS shorthands and keyframes remain unchecked. **Rejected.**
2. **Use Oxlint for Tailwind and Stylelint for CSS.** Each engine checks the source it can parse. The CSS rule handles transition shorthand and keyframe declarations. This adds development dependencies and two sets of fixtures. **Chosen.**
3. **Keep the existing lint rules and profile motion changes during review.** Browser traces show actual runtime work, but they only cover interactions that someone exercises. **Rejected** as the enforcement mechanism. Runtime profiling remains useful alongside lint.

## Decision outcome

- Run `pnpm lint` for Tailwind motion classes and `pnpm --filter web lint:css` for authored frontend CSS. Run both on pre-push and in continuous integration.
- Allow explicit compositor properties for movement and opacity. Allow local color transitions for feedback. Reject broad transition lists and unresolved property values, as well as layout-changing or costly paint properties. Check the properties declared inside keyframes.
- Commit the final layout once when the sidebar changes width, the daemon banner appears or disappears, or proxy diagnostics expand or collapse. The route help disclosure keeps native layout and fades in after opening.
- Screen transitions still follow the router and local interaction policy in [ADR-0026](./ADR-0026-animate-screen-changes-with-the-router-and-in-page-changes-with-react.md).

## Consequences

### Positive

- Source checks catch accidental layout transitions before review.
- Expanding an in-flow region updates its geometry once. The browser can still animate an overlay over stable geometry.

### Negative

- The three in-flow interactions lose their continuous size interpolation. Their neighbours can move once as the layout changes.
- Dedicated checks maintain separate coverage for CSS and Tailwind utilities. Passing lint does not prove a runtime frame budget.

## Compatibility, migration and rollback

The changes preserve the existing controls, application state and daemon protocol. To remove the CSS gate, remove its command from the hook and continuous integration, then remove the Stylelint configuration, rule and development dependencies. The Tailwind rule and visual changes can be reverted independently.

## Validation

- `pnpm lint` and `pnpm --filter web lint:css` pass on the panel.
- `pnpm --filter web exec vitest run --project tooling --maxWorkers=1` exercises accepted and rejected source samples for both checkers.
- On the mock stand, compare frame-by-frame geometry on sidebar collapse, daemon recovery and proxy diagnosis disclosure. Check that the final state is reachable and the disclosure still responds to the keyboard.
- Governed files: [frontend lint configuration](../../apps/web/.oxlintrc.json), [Stylelint configuration](../../apps/web/stylelint.config.mjs), [CSS motion rule](../../apps/web/tools/cssMotionRule.js), [CSS tests](../../apps/web/tools/cssMotionRule.test.js), [Tailwind tests](../../apps/web/tools/tailwindMotion.test.js), [pre-push hook](../../lefthook.yml) and [continuous integration](../../.github/workflows/ci.yml).

## Links

- [Frontend responsiveness requirements](../../openspec/specs/non-functional/spec.md)
- [ADR-0072 on testing Oxlint rules](./ADR-0072-test-lint-rules-with-oxlint-in-a-vitest-node-project.md)
- [Stylelint plugins](https://stylelint.io/developer-guide/plugins/)
- [Rendering costs of animations](https://web.dev/articles/animations-guide#avoid_properties_that_trigger_layout_or_paint)
