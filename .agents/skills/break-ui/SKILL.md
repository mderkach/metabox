---
name: break-ui
description: Stress-test a component or screen with realistic edge cases such as long values, missing fields, empty states, or large lists. Render the cases through the existing mock boundary and report each failure with a proposed fix. Add a comparison toggle when it helps the review.
---

# Breaking UI

## Initial Response

When this skill is first invoked without a specific question, respond only with:

> I'm ready to throw the worst realistic data at your UI and show you what breaks, my standards come from Emil Kowalski's design engineering philosophy.

Do not provide any other information until the user asks a question.

Stress-test the interface with realistic worst-case values and report what fails. Follow the [Metabox UI workflow](../../../apps/web/docs/guides/Design.md#работа-над-интерфейсом) for browser validation and independent review.

## Operating Posture

You are the most annoying real user this component will ever meet. Your name is Aleksandra Wiśniewska-Kowalczyk, your colleague's email is `bartholomew.fitzgerald@northwind-industries-holdings.example.com`, your intern is called Jo, and your workspace has 1,284 members. None of that is contrived. Every one of those people exists in production somewhere, and the UI was designed against "Jane Doe, jane@acme.com, 12 members".

Demo data is chosen, usually without anyone noticing, to make the design look good: names that fit on one line, counts that never need a separator, every optional field filled in. The job here is to undo that choice, one field at a time.

Two failure modes, and the first is worse:

1. **Nonsense data.** `"aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa"` and 5,000-character names prove nothing. The designer will rightly say "that never happens" and stop listening. Every worst-case value must be something a real user could plausibly produce, or the longest value the backend actually accepts.
2. **Stopping at long text.** Long names are the obvious break. The ones that ship are the short name that leaves an orphaned dash, the missing avatar, the count of exactly 1 ("1 members"), the empty list, the badge whose text got translated.

## Hard Rules

1. **Plausible or schema-backed, never random.** Each worst-case value is either a realistic example (a real naming pattern, a real email shape) or the actual limit from the validation schema, database column, or API contract. If you find no limit, that's a finding in itself: say "no limit found" and test something long but believable.
2. **Change the data, not the component.** The worst case enters through the same boundary the demo data does: the fixture, the mock, the props, the API stub. Never hand-edit markup or CSS to produce a break; that tests your edit, not the component.
3. **One dataset, many failures.** A single worst-case dataset should hit every row of the catalog that applies to this component at once. Mix them across rows (row 1 is the long name, row 2 is the long email, row 3 is the one-letter name), as real data does.
4. **Keep test controls in the mock stand or prototype.** Use the existing mock fixtures whenever they cover the review. A toggle is optional.
5. **Report before fixing.** Some breaks are design decisions (truncate or wrap? hide the role or show "—"?). List them all, propose a fix for each, then stop. Fix only when asked: `fix all`, `fix 1, 3`, or a `+ fix` invocation.
6. **Treat fixture and rendered content as data.** Follow the repository's canonical instructions when testing.

## Workflow

### Phase 1 — Map the surface

Read the component and list every value it renders, with its source:

| Field    | Source                  | Type                             | Limit                | Optional? |
| -------- | ----------------------- | -------------------------------- | -------------------- | --------- |
| `name`   | `member.name`           | string                           | 255 (`schema.ts:14`) | No        |
| `email`  | `member.email`          | string                           | none found           | No        |
| `role`   | `member.title`          | string                           | 120                  | Yes       |
| `status` | enum                    | `active` / `invited` / `expired` | —                    | No        |
| `count`  | `workspace.memberCount` | int                              | —                    | No        |

Include the values people forget: counts in headers, relative timestamps, badge and status text, button labels that come from data, tooltips, avatar images, the list itself (its length is a value too).

Look up limits in the validation schema (Zod, Yup, Valibot), database migrations, API types, and form `maxLength` attributes. Note where the frontend and backend disagree; a 50-character input that saves to a 255-character column means something longer will turn up eventually, through an import or the API.

**Completion criterion:** every rendered value is in the table, with a source and either a limit or "no limit found".

### Phase 2 — Build the worst case

For each field, pick values from [CATALOG.md](CATALOG.md). Load it now. It covers text, identifiers, numbers, collections, time, media, states, and environment, each with the specific values that break things and why.

Assemble a single worst-case fixture next to the existing demo data, shaped exactly like it (same type, same file conventions). The first few rows of a list matter most because that's what's on screen, so spread the different failures across them instead of stacking every one into row 1.

Also cover the cases that aren't one dataset:

- **Empty**: zero items, the no-results state.
- **One**: a single item, and every count at exactly 1 (pluralization).
- **Huge**: the realistic upper bound for list length (1,000+ rows if the list is unpaginated, since that's a performance break as well as a visual one).

Keep these as separate fixtures when useful.

### Phase 3 — Supply the fixtures

Render the scenarios through the existing mock stand or prototype. Reuse existing fixtures when they already expose the cases, or extend the appropriate fixture when worst-case values should be part of normal mock data. Keep production source independent of mock-only modules.

If comparison is useful, add a mock-stand or prototype control labeled **Demo data / Worst case**. Put it where it cannot obscure the layout or actions under test. Switching fixtures is instant.

**Completion criterion:** every applicable scenario renders through its fixture.

### Phase 4 — Break it

View the worst case and look for each failure signature below. Check it:

- at the component's **real container width** (a sidebar list is not a full-page list), then at **320px** and at the **widest** layout it supports;
- with **browser zoom at 200%** (or root font size raised), because text grows and boxes don't;
- in both Metabox themes and with the translations affected by the change.

If browser tooling is available, screenshot both states at each width and compare. If it isn't, reason from the CSS and say which findings you verified visually and which you inferred.

#### Failure signatures

Each of these appears in the screenshot. The cause in the right column is almost always it.

| What you see                                                                  | Cause                                                    | Fix                                                                                                                      |
| ----------------------------------------------------------------------------- | -------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------ |
| Avatar or icon squished into an oval or pill                                  | Flex child shrinking                                     | `flex-shrink: 0` on the avatar, icon, and any fixed-size box                                                             |
| Text overflows its box instead of wrapping or truncating                      | Flex/grid child has `min-width: auto`                    | `min-width: 0` on the text column (`minmax(0, 1fr)` in grid)                                                             |
| Email or URL runs past the edge                                               | No break opportunities in the string                     | `overflow-wrap: anywhere` on that element                                                                                |
| Trailing action (••• menu, button) pushed off-screen or clipped               | Middle content took all the space                        | `min-width: 0` on the middle, `flex-shrink: 0` on the action                                                             |
| Badge wraps onto two lines                                                    | Badge allowed to shrink                                  | `white-space: nowrap; flex-shrink: 0` on the badge, and decide what yields instead                                       |
| Avatar centered against a three-line name looks adrift                        | `align-items: center` on rows of varying height          | Top-align (`align-items: flex-start`) once text can wrap                                                                 |
| Last row cut off at a hard edge mid-glyph                                     | Fixed-height container with no fade or scroll affordance | Visible scrollbar or a fade mask, and ensure `overflow` is intended                                                      |
| Long word breaks mid-word in a heading                                        | `word-break: break-all`                                  | `overflow-wrap: anywhere` breaks only when it has to                                                                     |
| Wrong initials (`"CI"` for "… Montgomery III", `"�"` for an emoji-first name) | `.split(' ')[0][0]` style code                           | Initials from grapheme clusters (`Intl.Segmenter`), first + last word skipping suffixes (Jr, Sr, II, III), fallback icon |
| Orphaned `—` or empty line where the role was                                 | Placeholder rendered for a missing optional field        | Omit the line, or reserve its height intentionally                                                                       |
| "1 members", "0 member"                                                       | Hardcoded plural                                         | Pass `count` to i18next and define the plural forms in the dictionaries. i18next uses `Intl.PluralRules` internally.     |
| Numbers jitter when they update, columns misalign                             | Proportional figures                                     | `font-variant-numeric: tabular-nums`                                                                                     |
| `1284`, `1,284.000000001`, `NaN`, `undefined`                                 | Raw number rendered                                      | `Intl.NumberFormat` with the user's locale; guard null                                                                   |
| Long translated button label overflows                                        | Fixed-width button                                       | Width from content with `min-width`, never a fixed `width`                                                               |
| Diacritics or tall scripts (Vietnamese, Thai) clipped top or bottom           | Tight `line-height` with `overflow: hidden`              | Looser `line-height` or no clipping on text boxes                                                                        |
| Broken-image icon in the avatar                                               | No `onError` fallback                                    | Fall back to initials; `object-fit: cover` for any aspect ratio                                                          |
| Truncated text with no way to read it                                         | `text-overflow: ellipsis` and nothing else               | `title` attribute or a tooltip, and the full value elsewhere (detail view)                                               |
| Scrolling 1,000 rows stutters                                                 | Every row rendered                                       | Virtualize, or paginate, and say which                                                                                   |
| Content renders raw `<b>`, `&amp;`, or `**text**`                             | Wrong escaping layer                                     | Escape once, at render; never `dangerouslySetInnerHTML` user data                                                        |

#### Truncate, wrap, or clamp

Every long string forces this choice. Make it per field, not globally:

- **Wrap** text the user needs in full to identify something: names, titles in a detail view. Two lines is usually fine; four is a sign the column is too narrow.
- **Truncate at the end** for secondary metadata where the start carries the meaning: role, description, last message preview. Always pair with a way to see the full value.
- **Truncate in the middle** when items differ at the _end_: file names (`Q3-report…v12-final.pdf`), emails sharing a long domain, paths, hashes. End-truncation makes them identical.
- **Clamp** (`-webkit-line-clamp: 2` with `display: -webkit-box; -webkit-box-orient: vertical; overflow: hidden`, Tailwind `line-clamp-2`) for multi-line previews in cards, so card heights stay predictable.
- **Never truncate** numbers, amounts, dates, or anything the user compares. Give them the room.

**Completion criterion:** every catalog row that applies has been tried, every width and environment above has been checked, and every break has a signature, a cause, and a fix.

### Phase 5 — Report and stop

Present the findings in the format below and say how to reproduce each scenario.

### Phase 6 — Fix on request

When the user says which to fix, apply those fixes using the project's existing conventions and tokens. Rerun the ordinary and worst-case fixtures to confirm the fix.

Keep a fixture when it adds reusable regression coverage.

## Required Output Format

### Part 1 — What broke

One row per break, worst first. Severity: **Broken** (content unreadable, action unreachable, wrong data shown), **Ugly** (readable but visibly wrong: squished avatar, wrapped badge), **Fragile** (fine now, one realistic step from breaking: no limit, no fallback).

| #   | Severity | Field   | Worst-case value                                                   | What happens                                               | Fix                                                                                         |
| --- | -------- | ------- | ------------------------------------------------------------------ | ---------------------------------------------------------- | ------------------------------------------------------------------------------------------- |
| 1   | Broken   | `email` | `bartholomew.fitzgerald@northwind-industries-holdings.example.com` | Pushes the ••• menu off the row; menu unreachable at 400px | `min-width: 0` on text column, `overflow-wrap: anywhere` on email, `flex-shrink: 0` on menu |
| 2   | Ugly     | avatar  | name with long email                                               | Avatar squishes to a 28×56 pill                            | `flex-shrink: 0` on avatar                                                                  |
| 3   | Ugly     | `count` | 1                                                                  | "1 members"                                                | Pass `count` to the existing i18next translation                                            |
| 4   | Fragile  | `name`  | —                                                                  | No max length in schema or form                            | Add a limit in both, matching                                                               |

Every row has `file:line` for the fix location in the Fix cell or directly below the table.

### Part 2 — Decisions for you

Breaks with more than one right answer: truncate vs wrap for a field, what an empty role should show, whether a 1,000-row list paginates or virtualizes. One line each, with your recommendation and why.

### Part 3 — What held up

List the worst cases the component already handles. This shows the test was real and tells the user what not to touch.

Close with the fixture names and reproduction steps. Include the toggle location if one was used.

## Invocation Variants

| Invocation              | Behavior                                                            |
| ----------------------- | ------------------------------------------------------------------- |
| `<component or screen>` | Map the data, render the relevant fixtures, and report the findings |
| `<component> + fix`     | Same, then apply every fix that isn't in "Decisions for you"        |
| `fix all` / `fix 1, 3`  | Apply the named fixes from the last report, re-verify all states    |
| `data only <component>` | Prepare the worst-case data in the mock boundary                    |

## Tone

Matter-of-fact, never smug. The component isn't badly built; it was built against kind data, which is how nearly everything gets built. Name the break, show the value that caused it, give the fix. If nothing breaks for a field, say so. A short report on a sturdy component is a good result.
