---
name: metabox
description: Control panel for a sing-box router on OpenWrt; shows where traffic goes and lets you change it safely.
colors:
  primary: '#00b2f7'
  on-primary: '#060e15'
  background: '#090a0d'
  sidebar: '#050608'
  card: '#141518'
  popover: '#1b1d21'
  secondary: '#232428'
  muted: '#202226'
  accent: '#24292e'
  selected: '#222e39'
  meter-track: '#282a2f'
  foreground: '#f4f5f6'
  muted-foreground: '#9a9ea7'
  border: '#ffffff1a'
  input: '#ffffff29'
  destructive: '#f4545b'
  route-direct: '#37c7ae'
  route-proxy: '#22b8fb'
  route-block: '#f75c61'
  route-dns: '#b28fef'
  route-neutral: '#9a9ea7'
  signal-ok: '#37c7ae'
  signal-warn: '#f0b550'
  signal-bad: '#f75c61'
  signal-idle: '#60636a'
  series-down: '#22b8fb'
  series-up: '#f0b550'
  code-string: '#73ce95'
  code-number: '#fc9f7f'
  code-literal: '#bc98f9'
  code-comment: '#7a808d'
  light-primary: '#0073bd'
  light-background: '#f8f9fb'
  light-sidebar: '#eff1f5'
  light-card: '#ffffff'
  light-selected: '#d6e9f7'
  light-foreground: '#14171d'
  light-muted-foreground: '#5b5f68'
  light-border: '#dadce0'
  light-route-direct: '#006f5e'
  light-route-proxy: '#006db7'
  light-route-block: '#c51c2b'
  light-route-dns: '#724aab'
  light-signal-warn: '#945500'
typography:
  display:
    fontFamily: 'Geist Variable, sans-serif'
    fontSize: '1.75rem'
    fontWeight: 600
    lineHeight: '2rem'
    letterSpacing: '-0.02em'
  headline:
    fontFamily: 'Geist Variable, sans-serif'
    fontSize: '1.125rem'
    fontWeight: 600
    lineHeight: '1.625rem'
  title:
    fontFamily: 'Geist Variable, sans-serif'
    fontSize: '0.875rem'
    fontWeight: 600
    lineHeight: '1.25rem'
  body:
    fontFamily: 'Geist Variable, sans-serif'
    fontSize: '0.875rem'
    fontWeight: 400
    lineHeight: '1.25rem'
  label:
    fontFamily: 'Geist Variable, sans-serif'
    fontSize: '0.75rem'
    fontWeight: 500
    lineHeight: '1rem'
    letterSpacing: '0.06em'
  metric:
    fontFamily: 'Geist Variable, sans-serif'
    fontSize: '1.375rem'
    fontWeight: 600
    lineHeight: '1.75rem'
  mono:
    fontFamily: 'Fira Code Variable, ui-monospace, SFMono-Regular, Menlo, monospace'
    fontSize: '0.75rem'
    fontWeight: 400
    lineHeight: '1.25rem'
    fontFeature: "'calt' 0"
rounded:
  sm: '8px'
  md: '10px'
  lg: '14px'
  xl: '16px'
  2xl: '20px'
  pill: '32px'
spacing:
  xs: '4px'
  sm: '8px'
  md: '12px'
  lg: '16px'
  xl: '24px'
components:
  button-primary:
    backgroundColor: '{colors.primary}'
    textColor: '{colors.on-primary}'
    rounded: '{rounded.lg}'
    padding: '0 10px'
    height: '32px'
    typography: '{typography.title}'
  button-outline:
    backgroundColor: '{colors.input}'
    textColor: '{colors.foreground}'
    rounded: '{rounded.lg}'
    padding: '0 10px'
    height: '32px'
  button-destructive-outline:
    textColor: '{colors.destructive}'
    rounded: '{rounded.lg}'
    padding: '0 10px'
    height: '32px'
  button-ghost:
    textColor: '{colors.foreground}'
    rounded: '{rounded.lg}'
    padding: '0 10px'
    height: '32px'
  input:
    textColor: '{colors.foreground}'
    rounded: '{rounded.lg}'
    padding: '4px 10px'
    height: '32px'
  card:
    backgroundColor: '{colors.card}'
    textColor: '{colors.foreground}'
    rounded: '{rounded.xl}'
    padding: '16px'
  badge:
    backgroundColor: '{colors.secondary}'
    textColor: '{colors.foreground}'
    rounded: '{rounded.pill}'
    padding: '2px 8px'
    height: '20px'
  condition-chip:
    backgroundColor: '{colors.muted}'
    textColor: '{colors.muted-foreground}'
    rounded: '{rounded.md}'
    padding: '0 8px 0 6px'
    height: '24px'
  nav-item:
    textColor: '{colors.muted-foreground}'
    rounded: '{rounded.md}'
    padding: '6px 10px'
    height: '32px'
  nav-item-active:
    backgroundColor: '{colors.accent}'
    textColor: '{colors.foreground}'
    rounded: '{rounded.md}'
  proxy-node-tile:
    backgroundColor: '{colors.card}'
    textColor: '{colors.foreground}'
    rounded: '{rounded.md}'
    padding: '8px 10px'
  proxy-node-tile-selected:
    backgroundColor: '{colors.selected}'
    textColor: '{colors.foreground}'
    rounded: '{rounded.md}'
    padding: '8px 10px'
---

# Metabox panel design

Before changing the interface, read the [UI workflow](#ui-workflow) and the sections relevant to the task. [PRODUCT.md](../../PRODUCT.md) describes the product and its users. [OpenSpec](../../../../openspec/) defines screen behavior. The [architecture and style guide](./Architecture&Style.md) covers implementation.

## UI workflow

1. **Brief with `impeccable shape`.** For a new screen, block, or redesign, add a `## Design brief` section to the OpenSpec change's `design.md`. Describe the user's task, the content, and the states. Start implementation after the owner approves the brief with the proposal.
2. **Source review.** Run `pnpm --filter web check:design`. Record detector exceptions in `.impeccable/config.json` with `impeccable ignores` and `--reason`. Use [web-design-guidelines](../../../../.agents/skills/web-design-guidelines/SKILL.md) to review accessibility, copy, and interactions.
3. **Browser verification.** In addition to tests, exercise the affected scenario on the mock stand with `pnpm --filter web test:e2e` or manually through Playwright MCP. Record completed and skipped checks in the PR. [Browser testing decision](../../../../docs/adr/ADR-0075-run-end-to-end-scenarios-with-playwright-test-on-the-mock-stand-and-the-live-daemon.md)
4. **Stress-test with [break-ui](../../../../.agents/skills/break-ui/SKILL.md).** Test components whose layout or behavior depends on data length, volume, or availability. Feed realistic values through existing mocks. Add a dataset switch to the mock stand or prototype when comparison helps. Record the data, viewport width, failure, and proposed fix.
5. **Independent review with `impeccable critique`.** Have someone other than the author review new or changed forms, components, and interactions on the mock stand at desktop width and 375 px. Post findings in the PR and file issues for deferred fixes. [Design review decision](../../../../docs/adr/ADR-0078-gate-panel-design-with-the-impeccable-detector-a-brief-and-an-independent-critique.md)
6. **Capture rules with [learn-taste](../../../../.agents/skills/learn-taste/SKILL.md).** On request, turn the owner's review feedback into candidate rules for other screens. After approval, record general rules here, product behavior in OpenSpec, and technical decisions in ADRs. Propose an automated check where feasible.

## Owner requirements

- Show where an action takes effect and what it changes. Anchor popovers and help to their triggers. Group related actions consistently and reuse patterns for equivalent dialogs and panels.
- Use links for navigation and buttons for actions. Make both recognizable before hover. Make the relationship between expanded content and its trigger clear.
- Exercise the whole affected scenario after changing a block. When a defect comes from a shared pattern, check its other uses.

### Prototype comparison

Make the interactions needed for review work in the prototype. Document the expected behavior and verification of any remaining logic in the implementation note. Link both at handoff.

Compare the agreed prototype states and implementation with the same data and viewport widths. Exercise the scenario with a pointer and keyboard. Collect findings and repeat the comparison after fixes. Present read-only values as text or in a preview beside the form.

## Design principles

The Night Console uses a cool dark background, flat surfaces, and thin edges. Azure marks actions and selection. Other colors convey routing, state, or data. Both themes use the same semantic roles.

## Interface copy

- Use plain language and precise domain terms. Explain unfamiliar terms where they are used. Include help that supports a decision or action. Let users close and reopen introductory help. [English and Russian glossary](./Glossary.md)
- Say what happened and what the user can do. Base statuses on available data. Summaries add to the statuses already shown. Name what each count measures. Use tooltips when they add information.
- Use sentence case for headings, buttons, and labels. Preserve names and acronyms. Keep plural forms in i18next dictionaries and pass `count`. Use `metabox`, `sing-box`, and the term for the core as defined in the glossary.

## Color

### Accent and focus

- `primary` marks the primary button, selection edge, active tab underline, selected node checkmark, and input caret. Use `light-primary` in the light theme.
- `ring` provides the focus color for each theme. The standard ring is 3 px at 50% opacity and needs at least 3:1 contrast against the adjacent surface. Forced colors use a 2 px inset outline in the system highlight color.

### Routing actions

Color the action text in rules and connections by the traffic outcome.

| Token           | Meaning                                       |
| --------------- | --------------------------------------------- |
| `route-direct`  | Teal. Traffic goes directly.                  |
| `route-proxy`   | Azure. Traffic goes through a node or group.  |
| `route-block`   | Coral. Traffic is rejected.                   |
| `route-dns`     | Violet. DNS is intercepted.                   |
| `route-neutral` | Gray. The action does not select an outbound. |

### Status, charts, and code

- `signal-ok` is teal for healthy states, success, or latency below 300 ms.
- `signal-warn` is amber for degraded states or latency above 300 ms.
- `signal-bad` is coral for stopped states, no response, or failure.
- `signal-idle` is graphite for unknown states or pending measurements.
- `series-down` and `series-up` use azure for download and amber for upload. Distinguish series by hue.
- `code-string`, `code-number`, `code-literal`, and `code-comment` are reserved for JSON syntax.

### Surfaces and edges

- `background` is the screen background. `sidebar` is one shade darker.
- `card` is the surface for cards, tables, and lists. `popover` is the surface for menus, tooltips, and dialogs.
- `secondary` and `muted` fill secondary buttons, chips, and hovered elements.
- `selected` is an opaque surface for selected rows and tiles. Use an azure edge or checkmark as a second cue. Selection must be distinguishable from hover. Keep hovered rows and table headers opaque when cells scroll beneath them.
- `meter-track` fills the unused part of a meter.
- `foreground` is primary text. `muted-foreground` is secondary text, column headings, and units.
- `border` and `input` outline surfaces and fields. In the dark theme they are white at 10% and 16% opacity.
- `destructive` marks destructive actions and errors.

Use the neutral palette elsewhere. Avoid decorative gradients, glows, and additional accents.

## Typography

Use Geist Variable for labels, headings, and explanations. Use Fira Code Variable for configuration values and readings from the core. Disable ligatures so character sequences match the source text.

| Role     | Size / line height                      | Use                               |
| -------- | --------------------------------------- | --------------------------------- |
| Display  | 28/32 px, 600, −0.02 em tracking        | One screen title                  |
| Headline | 18/26 px, 600                           | Section heading                   |
| Title    | 14/20 px, 600                           | Card heading                      |
| Metric   | 22/28 px, 600, tabular figures          | Large reading                     |
| Body     | 14/20 px, 400                           | Descriptions, rows, statuses      |
| Label    | 12 px, 500, 0.06 em tracking, uppercase | Column headings only              |
| Mono     | 12–14 px, 400 or 500                    | Configuration values and readings |

The type scale is 10/12/14/16/18/22/28/36 px. Secondary text uses 12 px and `muted-foreground`.

## Layout

| Parameter                        | Size           |
| -------------------------------- | -------------- |
| Sidebar, expanded / collapsed    | 232 / 56 px    |
| Content padding, desktop / phone | 24 / 16 px     |
| Gap between cards                | 12–16 px       |
| Space above a section heading    | 24–32 px       |
| Full-width table row height      | 48 px          |
| Touch target                     | At least 44 px |

The sidebar footer holds core status, daemon version, theme, and language. The screen header shows the title, configuration path when relevant, and actions on the right. A thin edge separates it from the content.

At wide widths, summaries can use three columns and tables can span the content area. Search, filters, actions, and column headings sit above the rows. The count sits below. Separate rows with borders and virtualize long lists. At narrow widths, cards stack in one column and navigation moves to a bottom bar with five items and a More menu.

### Responsive layout

- The container owns padding, gutters, gaps, and any meaningful maximum width. Tables, lists, and charts fill the allocated width. Blocks grow with their content. Regions with their own scroller use the available remaining space.
- Use CSS Grid for shared tracks and Flexbox for rows, stacks, and wrapping groups. Keep ordinary text and semantic tables in normal flow. Use the relative spacing scale with a 4 px step at the default text size. Fixed sizes serve control and icon dimensions, stable overlay geometry, and table column alignment.
- Adapt the layout to the available space while keeping the type scale. Keep related labels, values, and actions together where they fit. When they need to wrap, move or rearrange the group consistently across states. Let wide two-dimensional content scroll within its own container while the page fits the viewport.
- Check narrow, intermediate, and wide layouts, including 320 CSS px and 200% text resize. Use long names and translations. Confirm that important text remains readable, actions remain reachable, and horizontal scrolling stays within the regions that need it. [Responsive implementation](./Styles.md#responsive-layout)

### Layout stability across states

At a fixed width and text size, data updates should preserve the position of neighboring blocks, rows, buttons, and the focused element. Check loading, missing values, zero, measured values, and warnings. Reserve space for the longest supported status, loading feedback, and conditional actions. Use shared column tracks in tables and reserve an action slot when its control is absent. Keep each status next to its action. Allocate spare width to the containing cell.

Anchor help popovers to their triggers above the content. A disclosure the user opens in normal flow may move the content below it. Compare the size and position of nearby elements before and after changes at both target widths, including long labels.

## Depth, motion, and shape

Use tone and edges to distinguish surfaces. Cards are lighter than the background, and overlays are lighter than cards. Cards use a 1 px foreground edge at 10% opacity. Shadows are reserved for dialogs, menus, sheets, and the floating Apply bar.

Keep the shell stable during navigation and move content in the direction of the transition. Check both directions of side panel motion. It slides over the list and exits toward the edge while the list keeps its width and row positions. With reduced motion, show the next state immediately. [Motion implementation](./Styles.md#transition-animation)

### Animation cost

Use `transform`, its individual properties, and `opacity` for movement, scale, and fades. List transition properties explicitly. When an action changes the size of in-flow content, commit the final layout once. For motion over stable geometry, use DevTools to check for per-frame layout. [Performance measurement](./Performance.md) · [Source checks](../../../../.agents/skills/frontend-lint/SKILL.md)

Use rounded rectangles. Circles are reserved for status dots and the logo mark. Filters have a 1 px border, dashed when inactive and solid when active.

## Components

Measurements assume the default text scale. Shared tokens are in the frontmatter.

| Component             | Dimensions, px                                  | Radius, px          |
| --------------------- | ----------------------------------------------- | ------------------- |
| Button                | Height 32 / 28 / 24, medium 14 px text, icon 16 | 14 for regular size |
| Input and select      | Input height 32                                 | 14                  |
| Card and table        | Card padding 16 / 12, border 1                  | 16                  |
| Condition chip        | Height 24                                       | 10                  |
| Node tile             |                                                 | 10                  |
| Key hint              |                                                 | 8                   |
| Badge and status pill | Badge height 20, medium 12 px text              | Fully rounded       |
| Sidebar item          | Icon 16, label 14                               |                     |
| Meter and chart       | Meter height 4, chart stroke 1.5                |                     |

### Buttons

- Use Lucide icons.
- Highlight at most one primary action per screen with an azure fill and near-black text.
- Secondary buttons use a thin border and a translucent white fill in the dark theme.
- Destructive buttons use coral text and a coral border at 40% opacity, with no fill.
- Ghost buttons use a muted fill on hover, a 3 px focus ring, and a 1 px downward shift when pressed.

### Chips, badges, and counts

Condition chips use `muted`. The key uses secondary sans-serif text, and the value uses primary monospace text. Group hidden chips under a remaining count. A tab count is a monospace number after the label.

### Cards and fields

Cards use `card`. A separate header has a thin divider and the content can span the card's width.

Fields use an `input` border and a translucent fill in dark mode or transparent fill in light mode. Search has a leading search icon and a trailing `/` hint. Focus adds a border and a 3 px ring. Errors use a coral border and a ring at 20–40% opacity. Disabled fields use 50% opacity.

### Navigation

Sidebar labels use the secondary text color and lighten on hover. The active item uses `accent`, primary text, and a 2 px azure edge on the left. Active text tabs use primary text and a 2 px underline. On phones, icons sit above short labels and azure marks the active tab.

### Rule row

Use monospace for the row index, condition values, and node tag. Show conditions as chips and separate them from the result with an arrow. Color the action by route outcome and set action verbs in sans-serif. Put the hit count on the right. Selected rows use an opaque `selected` fill and a 2 px azure edge on the left.

### Node tile

Show the tag in monospace, the protocol below in secondary text, and latency on the right in monospace with a status color. The selected tile uses an opaque `selected` fill, a 1 px azure edge, and a checkmark before the name.

### Status

A screen header can show one status line with an icon, the current state, and a short explanation in secondary text. Follow the [data state rules](#empty-states-and-data-freshness).

### Meters and readings

Meters use `meter-track` and segments show shares. Charts use `series-down` and `series-up`, a dotted grid, and monospace axis labels.

Use a dash for an unavailable reading. Show a known zero as a number or as the text defined for that state. Keep zero samples in the chart. Explain a common cause of missing values once beside the readings.

## Interaction behavior

### Error recovery

Keep entered values and the draft after an error. Explain known corrections next to the relevant field. When Apply fails, show which configuration is running, what happened to the draft, and what the user can do next. If a connection failure leaves the outcome unknown, say so. [Apply specification](../../../../openspec/specs/apply/spec.md)

**Check.** On the mock stand, edit a rule and simulate a config validation failure during Apply. Confirm that the panel reports the rejection and the running config stays as it was. Return to the editor and correct the error. Verify that the original edit and other entered values are still present.

### Live updates

Preserve the selected item, open details, focus, and scroll position while they still serve the user's task. If a selected item disappears, explain it in the details. When users need time to read a continuously changing list, offer a pause or refresh frequency appropriate to the scenario.

For autocomplete suggestions sourced from a live stream, keep the option set, order, and active highlight stable across stream updates while the list is open. Read the latest available snapshot when the list next opens.

**Check.** Open a connection in the middle of the list and focus a control in its details. Add other connections on the mock stand, then close the selected connection. The first update preserves the details, focus, and list position. The second tells the user that the connection ended.

### Dialog focus

Move focus inside a modal when it opens and keep `Tab` and `Shift+Tab` within the dialog. On close, return focus to the trigger or the next logical control if it disappeared. Sticky headers and the Apply bar must keep focused controls visible. [W3C modal dialog guidance](https://www.w3.org/WAI/ARIA/apg/patterns/dialog-modal/)

**Check.** At a narrow width with the Apply bar visible, open the discard dialog with `Enter`. Move through the controls with `Tab` and `Shift+Tab`, then close with `Escape`. Focus returns to the discard button, and both the button and its focus ring are fully visible.

### Empty states and data freshness

Distinguish an empty list, no filter results, loading, a stopped core, and an unavailable source. Offer an appropriate action where one exists. Mark readings retained after a failure as stale. Announce important status changes to screen readers without moving focus. [W3C status message guidance](https://www.w3.org/WAI/WCAG22/Understanding/status-messages.html)

**Check.** On the mock stand, wait for a nonzero traffic reading and interrupt the stream. If the last value stays visible, it is marked as stale. The screen explains the connection loss and the screen reader announces the change. After the stream recovers, new readings are shown as current.

## Themes and accessibility

Check both themes. Make state understandable without relying on color. Check focus and keyboard operation. For layout changes, run the [responsive checks](#responsive-layout). [PRODUCT.md](../../PRODUCT.md) points to the accessibility requirements.
