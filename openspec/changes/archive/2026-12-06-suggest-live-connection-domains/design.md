# Live domain suggestions in the rule form

## Context

The Routes Editor opens Form and JSON beneath the selected rule row under [AC-120](../../../specs/routing-rules/spec.md). The v11 `#v2rule` design shows that disclosure and the whole-config link. The running panel supplies the visual and interaction reference for this change through the existing port and local address suggestions. The desktop and mobile lists use the same TokenInput popover. [Inline editing decision](../../../../docs/adr/ADR-0099-edit-routing-rules-inline-beneath-their-row.md) · [Mobile suggestions review](https://github.com/mderkach/metabox/issues/317)

## Design brief

- **Operator task.** A site is taking the wrong route. Open the rule, choose a host seen on a current connection and keep editing in the same form. The fields retain their existing labels, Domain and Domain and subdomains. Selecting a suggestion changes one condition in the draft.
- **Open, narrow and choose.** Focusing a domain field opens the existing list below the field and its hint, headed “From current connections” (RU “Из текущих соединений”). Typing narrows the list by case-insensitive substring. Click or tap adds the shown value as a chip. Arrow keys highlight, Enter or Tab accepts a highlighted option, and Escape closes the list. With nothing highlighted, Enter commits typed text. A comma, space or pasted list also adds values. A search fragment remains local when the operator closes the list or moves focus. Backspace on an empty input edits the last chip without replacing its stored value until confirmation.
- **Matching scope.** Both fields present and insert the complete observed host. Choosing `video.cdn.example.org` as a Domain matches that host. Under Domain and subdomains, the same value also matches descendants such as `eu.video.cdn.example.org`. To also match `audio.cdn.example.org`, the operator can type `cdn.example.org` or edit the selected chip. [sing-box route conditions](https://sing-box.sagernet.org/configuration/route/rule/#domain)
- **Empty and changing data.** With no usable snapshot or no match, the popup is absent and the manual-entry hint is still visible. The visible set and keyboard highlight stay stable while the list is open. Closing and reopening uses the latest snapshot. The field still accepts text and shows the first available results if the source becomes ready while it has focus and no list is open.
- **Desktop and phone.** Reuse the layout under the rule row, the chip field and the list under its hint. Keep the field and three ordinary choices with 44 px touch targets visible where the viewport allows. Use the scroll-room pattern from #317. The nested scrollers in the inline editor also need to reveal the field label and keep the popup above the draft bar and bottom navigation. On narrow screens, long options should remain distinguishable and readable without sideways scrolling. The committed chip carries the full value and can be opened for editing.

## Goals and scope

The interaction works when Routes Editor is the first page opened. A source update stays independent of the form draft, selection, and focus. See the [proposal](proposal.md) for product scope.

## Decisions

- **Source and lifetime.** Read the host from the active connection snapshot in the Connection entity. Register interest through the existing reader lifecycle when a rule form can offer domain suggestions. Keep stream ownership in the application shell. Connections that have ended belong to the closed list and are omitted. An IP-only connection contributes no candidate. [Runtime stream decision](../../../../docs/adr/ADR-0010-stream-runtime-to-the-panel-over-sse.md)
- **Order and bound.** Offer up to 50 distinct hosts, ordered by the start time of the newest active connection for each host, with an alphabetical tie-breaker. Normalize case and a trailing DNS root dot for comparison. Omit exact equivalents already committed in the target field while preserving the spelling of existing chips. Filter the bounded candidates through the existing autocomplete so keypresses do work proportional to the suggestion list.
- **Freshness and selection.** Derive bounded candidates when a usable snapshot changes or an interaction opens, then reuse that bounded result during typing. Invalidate the source after a transport error, an invalid snapshot, or eight seconds without a valid snapshot. The Connections screen keeps its existing history and stale display. Keep selection tied to the value the input currently offers.
- **Narrow layout.** Compare with the existing source-address suggestions at 375 px and check both the last field in the expansion and the draft bar. Test long sibling domains that differ at the end. [UI workflow and responsive guidance](../../../../apps/web/docs/guides/Design.md#ui-workflow)

## Risks and trade-offs

A busy router can have more distinct hosts than the cap; candidates outside it remain available by typing or pasting the domain. Holding the open list stable allows a connection that ended during the interaction to be selected from that open list. Measure typing while snapshots arrive as well as candidate derivation, because snapshot processing shares the main thread with the form.
