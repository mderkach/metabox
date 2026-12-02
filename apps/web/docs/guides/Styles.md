# Styles

Tailwind v4, the entry is `src/app/styles/index.css`: global styles live in the `app` layer. Theme tokens are declared in `@theme inline`. Component styles use Tailwind classes; `src/widgets/ProxyGroups/ui/ProxyNodeLayout.module.css` is the one narrow exception for container-query grid rules, not a precedent for adding new CSS Modules.

- Classes are written in `className`; sorting is done by `oxfmt` (`sortTailwindcss`).
- Conditional classes go through `cn()` from `@shared/lib/utils`, no manual string concatenation.
- Component variants go through `cva`, not through a set of boolean props with branching inside.
- Arbitrary values (`w-[137px]`) by exception only; look for a scale token first.
- Units:

  | Unit  | Where                                                                                   | Why                                                                                                          |
  | ----- | --------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------ |
  | `rem` | font size, spacing, control minimums, intentional widths and `max-width`                | these dimensions scale with the browser's default text size                                                  |
  | `em`  | what is tied to the element's own font size: `letter-spacing`, spacing inside a variant | the `sm` button variant gets proportional spacing without a separate set of values                           |
  | `px`  | border width, focus ring, shadow offsets and blur                                       | physical quantities: a hairline grown to 1.5px together with the font size reads as a defect, not as a theme |

  Use the Tailwind spacing scale for gaps, padding and margins. Prefer the standard 4 CSS px steps at the default root size. A local adjustment uses a multiple of 2 CSS px expressed as a relative unit. Use a unitless multiplier when setting a line height proportional to the text. The restricted Tailwind classes are checked by `tailwind/no-restricted-classes`.

- Step 10 is only for a service mark: "soon", "always". A value that is read is 12 and above, because below eleven functional text cannot be read at working distance; the same argument explains the choice of 12px in `shared/ui/styles.ts`.
- Sizes are multiples of two: font sizes 10/12/14/16/18/22/28/36, control heights 32/24/20, radii 8/10/14/16/20/24/32. An odd step between 12 and 14 is indistinguishable, and an odd control size breaks the vertical alignment of neighbours. The exception is the same physical quantities as above: a 1px border, the focus ring and the vendor sizes of `shared/ui` primitives set by shadcn.
- Font size and radius steps are listed in `@theme inline` as explicit values, not computed by a multiplier from a base: the shadcn multiplier gave 6/8/10/14/18/22 and broke the multiple-of-two rule. `--radius` stays though: `sonner.tsx` reads it as a variable.
- Fonts are files in `src/app/styles/fonts/` and are connected with `@font-face` in `index.css`. We do not install `@fontsource-*` packages: the panel must open while sing-box is not working, and the build must run without a network. Only the needed subsets are kept: Latin, Latin Extended, Cyrillic and Cyrillic Extended; Greek and Vietnamese glyphs do not appear in the panel.

## Palette

Semantic domain tokens are declared on top of the base shadcn roles. A Tailwind palette literal (`bg-emerald-400`) in a component is a sign of a missing token, not a solution:

| Group     | Tokens                                                                                  | What they encode                                                            |
| --------- | --------------------------------------------------------------------------------------- | --------------------------------------------------------------------------- |
| action    | `--route-direct`, `--route-proxy`, `--route-block`, `--route-dns`, `--route-neutral`    | the packet's fate: out directly, through a proxy, blocked, DNS interception |
| state     | `--signal-ok`, `--signal-warn`, `--signal-bad`, `--signal-idle`                         | node delay, service state, apply result                                     |
| selection | `--selected`, `--selected-edge`                                                         | the selected row and its edge                                               |
| series    | `--series-down`, `--series-up`                                                          | inbound and outbound traffic on charts                                      |
| meters    | `--meter-track`                                                                         | the bar track: a surface, not alpha over the background                     |
| row       | `--row-hover`, `--table-head`                                                           | hover and the table header; opaque, content slides under them               |
| code      | `--code-string`, `--code-number`, `--code-literal`, `--code-comment`                    | JSON highlighting in text mode                                              |
| log       | `--log-trace`, `--log-debug`, `--log-info`, `--log-notice`, `--log-warn`, `--log-error` | log line level; fatal and panic use the error tone in bold                  |

Rules:

- **Selection is a separate surface, not alpha over the background.** `bg-muted/60` over `bg-card` in the dark theme gives a lightness difference of 0.038, which is indistinguishable.
- **A selected state carries two signs**, and one of them is not color: an edge plus a check mark, an edge plus a fill.
- **The "action string → tone" mapping is a substring table**, not an `if` chain: a new node kind is added by an entry (`ConnectionAction.ts`, `RuleTargetTone.ts`).
- **Both themes declare `color-scheme`.** Without it a browser with auto dark mode recolors the light theme itself and draws native elements according to the system setting.
- The light palette is in `:root`, the dark one in `.dark`: the `dark:` variant of shadcn primitives is bound to this class, and the reverse order would break it. The default theme is dark: `ThemeProvider` sets it, not the block order.

## Responsive layout

Follow the [responsive layout rules in the design guide](./Design.md#responsive-layout). Font size follows the type scale at every viewport width.

- Tailwind responsive variants start from the narrow layout. Use a container query when a reusable block must adapt to the space allotted by its parent. [Tailwind responsive design](https://tailwindcss.com/docs/responsive-design)
- Compose using flexible tracks and intrinsic sizing. Use `min-w-0` or `minmax(0, 1fr)` where a track must shrink.
- Preserve keyboard order, focus visibility, contrast in both themes and touch target size during reflow. [WCAG reflow](https://www.w3.org/WAI/WCAG22/Understanding/reflow.html), [WCAG resize text](https://www.w3.org/WAI/WCAG22/Understanding/resize-text.html), [WCAG focus visibility](https://www.w3.org/WAI/WCAG22/Understanding/focus-not-obscured-minimum.html)
- At 48rem or narrower (`NARROW_SCREEN` in `shared/lib/media.ts`) there is no side panel: sections move to a bottom bar with labels under the icons, and the sidebar footer (service state, theme and language) moves to the sheet of its "More" item («Ещё»). A strip of icons on the side would take width from the content and give no labels. The bottom bar sits in the layout flow, not `fixed`: the screen above it gets the remaining height and does not go under it. It has an `env(safe-area-inset-bottom)` bottom padding, the touch target is at least 44px. The page declares `viewport-fit=cover`, otherwise the browser reports safe-area insets as zero; side cutouts in landscape orientation are covered by the shell root padding. Width is tracked by a `matchMedia` subscription, not measured once on mount.
- A touch target under a finger is at least 44px, and this is held by `@media (pointer: coarse)` in `index.css`, not by screen classes: buttons, tabs, dropdowns and fields grow to 44px there, the switch and the checkbox extend their hit area with their `::after`. The pointer decides, not the width: a narrow window under a mouse stays dense, a tablet under a finger does not. Our own interactive element outside the primitives gets the same size with the `pointer-coarse:` variant.
- Opening `/` shows Overview at every viewport width. The Configuration menu opens Simple Routes.
- Tables with fixed columns scroll horizontally as a whole, together with the header. Shrinking columns is forbidden: address, rule and chain get truncated beyond recognition. At the width where the table stops being readable, a row unfolds into a "label — value" list; rules and limits are in [Tables.md](./Tables.md).

## Transition animation

Use the [View Transitions skill](../../../../.agents/skills/vercel-react-view-transitions/SKILL.md) for the transition type described here. The router owns URL navigation and React owns eligible local state transitions. For the performance policy and browser check, see the [design guide](./Design.md#animation-cost).

Animate each change of screen, tab or visible interface state, including opening and closing disclosures and floating layers. Match the motion to what enters, leaves or moves. Keep it short and interruptible, apply it to explicit properties, and prefer `transform` and `opacity` for floating layers. Keep frequent telemetry and text input immediate. Reduced motion and unavailable View Transition support take the user to the same end state without waiting for animation. [Vercel Web Interface Guidelines](https://vercel.com/design/guidelines), [WCAG animation from interactions](https://www.w3.org/WAI/WCAG22/Understanding/animation-from-interactions.html)

Each kind of change has one mechanism. Screen changes and stateful tabs go through the browser's View Transitions ([ADR-0026](../../../../docs/adr/ADR-0026-animate-screen-changes-with-the-router-and-in-page-changes-with-react.md)), side panels, sheets and bars through CSS layout transitions:

- **Screen change: the router.** The router's `defaultViewTransition` passes the transition type to CSS (`page-forward`, `page-backward`, `page-fade`, `page-hold`: `app/router/Router.transition.ts`), the direction follows the order of menu items. A transition inside a section (when the addresses share the first segment) gets `page-hold`: the shell there is held by a layout route, and it stays, only the content changes. Do not put a `<ViewTransition>` boundary around `Outlet`: the router subscription goes through `useSyncExternalStore`, and React renders a route change synchronously, outside a Transition, so the boundary would not fire.
- **Stateful tabs**: `<Activity>` on top of `keepMounted`, a `<ViewTransition enter exit default='none'>` boundary right under `Activity`, before the first DOM node, switching in `startTransition`. An update from a Zustand store or Query does not trigger the boundary: React renders such updates synchronously. `document.startViewTransition` is not called by hand. [React ViewTransition reference](https://react.dev/reference/react/ViewTransition)
- **Side panel over a list**: `SidePanelLayout` from `shared/ui`: `Root` with `open`, `Main` with the list, `Panel` with the panel content. The panel slides in from the right over the right edge of the list with translation and opacity, and the list keeps its width: a column that appeared or collapsed would reflow the table and rewrap its rows at the start of opening and at the end of closing. Place section-wide actions above the overlay so they remain available with the panel open. A panel taller than the list goes on below it; the panel is clipped only horizontally, for the slide. What the panel covers in the list is reachable from the panel itself: the connection explanation carries the close button of its row. A closed panel leaves the accessibility tree immediately, but keeps its content until the end of the slide-out; a content change of an open panel (by `key` inside `Panel`) does not restart the slide. Focus into the panel and back is handled by the panel itself (`useFocusReturn`): it returns when the content is removed, that is, after the slide-out. A screen does not build its own "list + panel" markup, and `startTransition` is not needed to open the panel.
- **Bottom sheet** (below `lg` the panel opens as a sheet): `SheetContent side='bottom'` with the `SHEET_BOTTOM` classes from `shared/ui/styles.ts`: the sheet slides in whole, from the bottom edge, overriding the vendor 2.5rem shift; `cn` in the primitive gives priority to the passed classes. A sheet whose content comes from a query gets a fixed height, not `max-h`: otherwise it grows in the middle of the slide-in. The sheet is mounted permanently and controlled by `open`, not by conditional rendering, otherwise it disappears without an exit. The blur under the overlay is removed by a rule in `index.css`: the overlay primitive is closed to `className`.
- **The apply bar** floats above the bottom edge of the screen and does not move the layout: it appears with a shift from below and opacity, and keeps the outgoing text until `transitionend`. The space under it is freed by the shell: the bottom padding of `<main>` equal to the bar height, which the bar reports through `onSpaceChange` while visible. The bar carries `view-transition-name: apply-bar` for layer order: without a name, on a screen change the `page` group would cover it for the whole transition.
- **In-flow size changes** such as the daemon unavailability strip, sidebar collapse and proxy diagnostic disclosure commit their final geometry once. Keep the live region and disclosure controls available to assistive technology. Use compositor motion only when the surrounding layout can stay stable.
- **Other disclosures and overlays** use the existing shadcn primitive's open and closed states where available, with CSS for local motion. Anchor popovers to their triggers without reflowing the surrounding layout. Give an in-flow disclosure room to expand. Verify keyboard dismissal and focus return where the component moves focus. [shadcn and Tailwind v4](https://ui.shadcn.com/docs/tailwind-v4)
- **Pinned elements.** `view-transition-name` is carried by the shell's `<main>`, `PageHeader`, the config tab strip and the apply bar. A named element is animated only in a router transition; outside it is shown live, without a snapshot and fade. A new name is added to the shared branch of rules in `index.css`, where the group has zero duration, and, if it is animated, to the `:active-view-transition-type()` branch under which it is animated: there are three: content under all four types, the header under all except `page-hold`, and the header without a pair under `page-hold`. The carrier of a name must not render twice.
- **Durations and curves** are variables in `index.css`: `--view-transition-*` for View Transitions, `--motion-*` for CSS transitions (enter 240 ms, exit 180 ms, sheet 280 and 200 ms, curve `--motion-ease-out`). Exit is faster than enter. Keyframes live there too. The `prefers-reduced-motion: reduce` rule zeroes View Transitions by itself; CSS transitions are removed with `motion-reduce:transition-none` on each one, and code that waits for `transitionend` checks the setting itself: with the transition removed there will be no event.

## Layout stability across states

See [layout stability across states in the design guide](./Design.md#layout-stability-across-states).
