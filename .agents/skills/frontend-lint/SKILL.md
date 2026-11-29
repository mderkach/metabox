---
name: frontend-lint
description: Choose, run or extend frontend lint checks in Metabox. Use for Oxlint, Tailwind class restrictions, CSS declaration checks, or regression tests for project lint rules.
---

# Metabox frontend lint

Read [the frontend guide](../../../apps/web/docs/guides/Architecture&Style.md#tools) and the section that owns the rule under review. Run checks from the repository root.

| Work                                                    | Tool and guidance                                                                                                                                                                                                                                                                                                                                                   |
| ------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| React, TypeScript, hooks, accessibility and FSD imports | `pnpm lint` uses Oxlint and the project rules in [the frontend config](../../../apps/web/.oxlintrc.json). For FSD use the [project import rules](../../../apps/web/docs/guides/Architecture&Style.md#public-api) and consult official FSD docs via Context7 when needed. For React performance use [React best practices](../vercel-react-best-practices/SKILL.md). |
| Tailwind classes in JSX                                 | Extend the existing `tailwind/no-restricted-classes` rule for restrictions that can be expressed as class patterns. Use the project tokens, responsive variants and vendor exceptions.                                                                                                                                                                              |
| UI design review                                        | Run `pnpm --filter web check:design` for the Impeccable source detector. Use [web-design-guidelines](../web-design-guidelines/SKILL.md) for source review and the [design workflow](../../../apps/web/docs/guides/Design.md#работа-над-интерфейсом) for browser verification.                                                                                       |
| Raw CSS declarations and keyframes                      | Run `pnpm --filter web lint:css`. Stylelint loads [the panel configuration](../../../apps/web/stylelint.config.mjs) and [the motion rule](../../../apps/web/tools/cssMotionRule.js).                                                                                                                                                                                |

For motion rules, check Tailwind transition properties in Oxlint and declarations in Stylelint. Use explicit compositor or color properties. Keep test cases for `transition-all`, layout-changing properties, prefixed Tailwind classes and valid compositor transitions. An animation shorthand names a keyframe sequence. Inspect its declarations and use browser traces for runtime cost. [Motion policy](../../../apps/web/docs/guides/Design.md#стоимость-анимации) · [Performance guide](../../../apps/web/docs/guides/Performance.md)

Exercise a new Oxlint rule on valid and invalid samples with the existing RuleTester and Vitest tooling project. Run `pnpm --filter web exec vitest run --project tooling --maxWorkers=1` for that suite. Check the actual source with `pnpm lint`. [Tooling decision](../../../docs/adr/ADR-0072-test-lint-rules-with-oxlint-in-a-vitest-node-project.md)
