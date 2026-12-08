# simple-routes Specification

## Purpose

Help users configure common routes from one screen without learning the core schema, while keeping the same configuration draft available to advanced editors.

## Requirements

### Requirement: AC-115 Simple Routes shares a draft with Editor and JSON

Routes SHALL offer Simple, Editor, and JSON views of the same configuration draft. Simple SHALL lead with the ordered route list for a configured document or the next setup action for an empty document. Interception, DNS, and Outbounds SHALL be reachable through configured summaries and named actions within Simple. Creating or changing an item SHALL stage the edit for review through the existing Apply flow.

#### Scenario: Change views without losing edits

- **GIVEN** a user staged a supported edit in Simple
- **WHEN** the user opens Editor or JSON and then returns to Simple
- **THEN** each view shows the same draft and the staged edit remains pending
- **AND** switching views does not apply the draft or reorder unrelated configuration

#### Scenario: Set up an empty editable configuration

- **GIVEN** Routes is open with an empty editable configuration
- **WHEN** the user follows the next available setup action or selects a suggested service
- **THEN** the corresponding contextual form opens on Simple
- **AND** the service form uses the same catalog as it does for an existing configuration and names the available or staged outbounds
- **AND** the user can see when a staged outbound depends on a subscription becoming available after Apply

#### Scenario: Return from a contextual form

- **GIVEN** a user opens a form from a filtered list or a scrolled section
- **WHEN** the user cancels it or stages a valid edit
- **THEN** the user returns to the same section, filter, and scroll context, with focus returned to the invoking control when it still exists
- **AND** cancellation adds no edit, while successful staging shows the actual changes in the draft diff

#### Scenario: Contextual help and history use distinct interactions

- **GIVEN** Simple is open
- **WHEN** the user opens short help, the route explanation, or version history
- **THEN** short help opens by its control without moving neighboring content, the route explanation expands in place, and the history action opens the existing version list

#### Scenario: Open Simple with configured routes

- **GIVEN** the current document contains configured routes
- **WHEN** the user opens Simple
- **THEN** the ordered route list and its add action appear before the supporting settings
- **AND** the user can see summaries of configured interception, DNS, and outbounds and open their settings through named actions
- **AND** the route for traffic matching no earlier rule is distinguished from an ordinary rule when the default can be established, and its state is identified as unknown otherwise

### Requirement: AC-116 Simple Routes exposes the effective order of editable rules

Simple SHALL show supported rules in their effective order with each rule’s site or service, device scope and traffic path. Users SHALL be able to narrow the list by rule type or outbound and inspect and edit effective order. It SHALL show where a new rule will be inserted and which devices it covers before staging the edit. Adding a catalog service SHALL stage a supported pair of routing and DNS rules together.

#### Scenario: Filter by an outbound without renumbering

- **GIVEN** the current draft contains rules for multiple outbounds
- **WHEN** Simple receives an outbound-specific link or the user selects an outbound tile or uses the rule filter
- **THEN** it shows rules for that outbound with their original positions and identifies the selected tile when present
- **AND** clearing the filter restores all rules without affecting the draft

#### Scenario: Inspect a service from its rule row

- **GIVEN** a rule refers to a catalog set
- **WHEN** the user expands the service in its row
- **THEN** Simple shows the source and the actual references from routing and DNS rules under AC-109, with an explicit state when the information is unavailable
- **AND** it does not promise or offer to inspect, list, or search entries inside a downloaded set

#### Scenario: Add a service, custom site, or device exception

- **GIVEN** the user opens a contextual rule form from the route list or an existing entry point
- **WHEN** the user chooses a catalog service, supported custom site or address, its device scope, and a supported path, then previews the edit
- **THEN** Simple shows the intended position, selected path, and device scope from the current draft
- **AND** a preselected device or outbound is visible and can be changed where that entry point permits
- **AND** an exception to an existing general rule is shown ahead of that rule before staging
- **AND** if Simple cannot determine or represent the edit safely, it explains the limit and leaves the existing rules intact

#### Scenario: Stage a catalog route and its matching DNS rule together

- **GIVEN** the user adds a catalog service and Simple can prove an eligible DNS mapping for the selected outbound
- **WHEN** the user reviews the proposed addition
- **THEN** Simple previews the effective route and DNS rule for the same service and device scope, including their positions, selected outbound and resolver
- **AND** staging prepares the whole pair in one draft operation, and the diff before Apply shows each actual edit
- **AND** existing unrelated routing and DNS rules remain intact

#### Scenario: Choose a catalog source and resolver before staging

- **GIVEN** multiple sources publish the same named service
- **WHEN** the user searches the catalog and picks a source and an outbound
- **THEN** Simple uses that source’s definition and limits the resolver choices to verified entries for the selected outbound
- **AND** a compatible service assignment is shown when available. Otherwise the user selects a resolver explicitly
- **AND** the user can cancel without adding a set, changing shared DNS assignments or modifying the draft

#### Scenario: Reuse a rule that already covers the service

- **GIVEN** an effective rule already covers the requested service and scope with the selected outbound or resolver
- **WHEN** the user previews the pair
- **THEN** Simple identifies the reused rule in the preview and keeps it in its original position without a duplicate or a diff entry
- **AND** only the missing part appears in the diff. Repeating a complete pair makes no edit

#### Scenario: A catalog set shares a cache key with a profile

- **GIVEN** a new or existing remote catalog set would use the effective tag of a WARP endpoint or a MASQUE outbound
- **WHEN** the user previews the service in Simple
- **THEN** the form identifies the conflicting tag and leaves the entire draft unchanged

#### Scenario: Separate one service from a shared DNS rule

- **GIVEN** a plain DNS rule matches several service sets and the selected service needs a different eligible resolver
- **WHEN** Simple previews a service-specific split
- **THEN** it offers the split only for proven disjoint sets when two adjacent rules at the original position preserve the other services' effective scope
- **AND** the diff shows the dedicated DNS rule, the selected set's removal from the shared rule, and any required route change
- **AND** if the sets may overlap or the rule contains conditions or options Simple cannot preserve, it names the shared rule and leaves the entire draft intact

#### Scenario: A catalog addition has no verified DNS mapping

- **GIVEN** the intended pair cannot be proven valid for the current core and draft, for example because the selected path has no eligible resolver or an imported rule would conflict
- **WHEN** the user attempts to stage the catalog service
- **THEN** Simple identifies the missing resolver, unsupported path or conflicting rule and its position when known, and leaves both the routing and DNS draft unchanged
- **AND** it does not guess a fallback or silently rewrite imported DNS rules

#### Scenario: Put an exception ahead of a broad rule

- **GIVEN** a draft contains editable rules and the order explanation is visible in Simple
- **WHEN** the user moves a rule in the ordered view with a pointer or keyboard
- **THEN** the displayed positions and the draft reflect the same effective order
- **AND** Simple distinguishes a demonstrable overlap from an uncertain match without claiming that it evaluated the core's full rule sequence
- **AND** rules that Simple cannot reorder or represent remain preserved and are identified as editable in Editor or JSON

### Requirement: AC-117 Simple Routes configures DNS through inventory and assignments

Simple SHALL let users add supported resolvers to an inventory and separately assign them to direct connections, proxied connections, or specific outbounds. DNS controls SHALL reflect core capabilities and preserve imported settings that cannot be edited safely in Simple. The DNS settings view SHALL show the effective configured default before the inventory when the default is known and explain an unknown default otherwise.

#### Scenario: Add a resolver before assigning it

- **GIVEN** a user needs a resolver that is absent from the inventory
- **WHEN** the user stages a valid resolver entry
- **THEN** the entry appears as unassigned and can be selected independently for each supported assignment
- **AND** adding it does not replace any existing assignment

#### Scenario: Assign a resolver to a particular path

- **GIVEN** the inventory contains an eligible resolver
- **WHEN** the user changes the resolver for direct connections, proxied connections, or a selected outbound
- **THEN** Simple identifies the affected assignment and stages its supported change
- **AND** unrelated assignments and unsupported fields stay intact

#### Scenario: A compatible resolver is explicitly configured for a catalog service

- **GIVEN** the selected path has no eligible resolver and the user explicitly configures one
- **WHEN** that server is available in the candidate configuration and the user selects it for the service
- **THEN** Simple checks the transport and dial settings against the [verified outbound mapping](../../changes/archive/2026-11-29-routes-simple/design.md#catalog-route-and-dns-mapping) and checks effective rule order before it can offer the pair
- **AND** an unassigned inventory entry alone never changes a route, a DNS rule or a shared assignment

#### Scenario: Edit a supported sequential fallback

- **GIVEN** the active core and draft support editing a sequential fallback chain
- **WHEN** the user adds, removes, or reorders a backup resolver
- **THEN** Simple shows the actual ordered chain and stages the change using controls operable with a pointer and by keyboard
- **AND** the primary stays fixed, backup choices come from earlier registered transports and only the selected fallback transport’s member list changes
- **AND** Simple explains when the core advances to another member and when a successful or nonexistent-domain response ends the search

#### Scenario: Preserve an unsupported imported DNS configuration

- **GIVEN** the active core does not support the requested DNS edit, or Simple cannot represent an imported chain losslessly
- **WHEN** the user opens the DNS section or edits an unrelated assignment
- **THEN** available inventory and assignments remain usable, the unsupported edit is explained and unavailable, and the imported chain and its original strategy stay intact

#### Scenario: Change supported DNS options

- **GIVEN** the active core and draft support changing an IPv6 option or static DNS entry
- **WHEN** the user sets the IPv6 option or adds, edits, or removes a static entry
- **THEN** Simple validates the supported change and stages it without altering other DNS settings
- **AND** the address-family field distinguishes the default, both family preferences and each single-family strategy, preserving equivalent imported representations when no change is requested
- **AND** a static entry belongs to a named or indexed hosts transport and can have one or more literal IPv4 or IPv6 addresses; its external files, other entries, server order, default resolver and DNS rules retain their configuration
- **AND** the user can inspect the edits in the shared document and in the existing diff before Apply

#### Scenario: Show a confirmed DNS and traffic path mismatch

- **GIVEN** an existing diagnostic reports a DNS and traffic path mismatch
- **WHEN** the user opens DNS in Simple
- **THEN** the confirmed mismatch appears separately from informational help and is linked from the affected route when the relationship can be established
- **AND** the summary distinguishes findings from rules the diagnostic could not check
- **AND** any offered correction shows the affected configuration in the draft before Apply

#### Scenario: Inspect the configured DNS default

- **GIVEN** the draft establishes a resolver for DNS requests that match no earlier DNS rule
- **WHEN** the user opens DNS settings in Simple
- **THEN** the configured policy and its scope appear before the server inventory
- **AND** a configured fallback chain shows its member order without claiming which member served a request
- **AND** the configured value remains visible when Simple cannot edit it safely, alongside the reason editing is unavailable

### Requirement: AC-118 Simple Routes lets users choose managed interception in context

Simple SHALL let users choose the devices included in supported managed interception. It SHALL distinguish that behavior from an optional proxy address for applications that explicitly use one and from imported advanced settings.

#### Scenario: Choose the devices to intercept

- **GIVEN** the current router and core support managed interception
- **WHEN** the user chooses all devices explicitly or selects specific devices in Simple
- **THEN** the proposed scope is shown in context and staged for the existing confirmation and rollback flow
- **AND** unrelated inbound and DNS settings stay intact

#### Scenario: Review the router change with an existing configuration draft

- **GIVEN** Simple, Editor or JSON contains unapplied edits
- **WHEN** the user opens the device picker, changes a selection, reviews it or cancels
- **THEN** the router receives no write and the shared configuration draft retains its edits
- **AND** review identifies the current and proposed scope, including configured selectors absent from the inventory
- **WHEN** the user applies the reviewed scope
- **THEN** Simple sends the reviewed dataplane model with its section ETag and shows the existing confirmation window
- **AND** explicit confirmation keeps the change while expiration restores the previous model and its interception rules

#### Scenario: Refresh or conflict during selection

- **GIVEN** a user has chosen devices and the inventory refreshes, the section changes or another Apply is in progress
- **WHEN** Simple receives the updated state or the daemon refuses the write
- **THEN** it retains the user's choices, preserves unedited selectors and requires review against the current section before another write
- **AND** an empty list never selects all devices

#### Scenario: Inspect an optional or unsupported configuration

- **GIVEN** a configuration includes an application proxy, an imported inbound outside managed interception, or an unsupported setup
- **WHEN** the user opens Interception in Simple
- **THEN** it distinguishes the application proxy from managed interception and explains what is unavailable for editing
- **AND** Simple preserves imported settings and presents configured state separately from any observed traffic status
- **AND** the app proxy disclosure identifies saved listener bindings and known configuration limits, and reports when client access and reachability have not been verified

### Requirement: AC-119 Simple Routes stages server and subscription additions in context

Simple SHALL use one contextual flow for adding a server or subscription to the shared draft. It SHALL show what it recognizes, which options the active core supports, and what will be added before Apply.

#### Scenario: Add a recognized server link

- **GIVEN** the user provides a supported server link
- **WHEN** Simple recognizes the link
- **THEN** it shows the proposed server settings and any omission warning required by AC-111
- **AND** it offers only eligible group choices and stages the user's confirmed choices without exposing credentials in warnings or summaries

#### Scenario: Add a recognized subscription link

- **GIVEN** the user provides a supported subscription link
- **WHEN** Simple recognizes it
- **THEN** it shows the subscription name, available grouping, preset or custom refresh interval, and supported User-Agent settings. Groups can use an explicit subscription list or include all subscriptions automatically
- **AND** choosing a browser profile supplies editable User-Agent header text for the core to send when fetching the subscription
- **AND** staging the subscription leaves the actual fetch to the router's existing Apply flow

#### Scenario: Open the shared import from Outbounds or empty setup

- **GIVEN** the Simple view is open with an empty or populated configuration
- **WHEN** the user opens “Server or subscription” from Outbounds, or from the guided setup when shown
- **THEN** the same dialog opens while preserving the current view, filter, and scroll position
- **AND** the Routes header stays free of a duplicate import action, keeping the common view tabs, routing mode, and version history across Simple, Editor, and JSON
- **AND** closing the dialog returns focus to the opener or to the remaining Outbounds action when the starter disappears

#### Scenario: Keep common Routes controls in place across views

- **GIVEN** the user opens Simple, Editor, or JSON
- **THEN** the title, view tabs, draft indicator, and version history use the same header layout
- **AND** on a narrow screen the three tabs divide the available row equally and each outbound control in Simple occupies one full-width row
- **AND** the document path in Editor and JSON appears below the common controls

#### Scenario: An unverified HTTPS link opens the subscription form

- **GIVEN** a pasted HTTPS URL is eligible as a subscription address but its contents are unknown
- **WHEN** Simple evaluates the URL
- **THEN** it opens the subscription form in place and indicates that the link has not been verified
- **AND** evaluating the pasted URL neither fetches it nor stages a subscription
- **AND** the user can review the fields and explicitly stage or cancel the proposed subscription
- **AND** the address is masked in the form and its credentials are excluded from feedback and previews

#### Scenario: Credentials stay out of subscription diagnostics and previews

- **GIVEN** the subscription address contains credentials in its authority, path, query, or fragment
- **WHEN** the panel shows the address field, the draft diff, a validation message, or core output in its journal
- **THEN** it obscures the address in the field and hides the credentials in the displayed feedback
- **AND** the configured address sent on Apply is preserved

#### Scenario: Add a subscription at an existing URL

- **GIVEN** the full URL matches a subscription in the configuration or draft, and the new subscription has a provider tag that is unique across both
- **WHEN** the user stages the subscription from the standard form
- **THEN** Simple adds it as a separate draft entry with its own User-Agent, refresh interval, and group assignment
- **AND** the existing subscription stays intact, and the new subscription may use the same User-Agent
- **AND** Simple may show a non-blocking notice with a shortcut to the existing subscription and keeps URL credentials out of the notice
- **AND** fetching remains part of the existing Apply flow

#### Scenario: A subscription tag is already in use

- **GIVEN** the proposed provider tag is already in use in the configuration or draft
- **WHEN** the user attempts to stage the subscription
- **THEN** Simple asks for a unique tag in the same form and preserves the entered settings
- **AND** the draft is unchanged

#### Scenario: An import cannot be completed as entered

- **GIVEN** the input is ambiguous, invalid, unsupported, or is identified as a duplicate manually added server
- **WHEN** Simple evaluates it
- **THEN** it explains the issue and presents any supported next choice in the same context
- **AND** it does not overwrite an existing entry or stage an unresolved import automatically

### Requirement: AC-129 Routes carries compatible outbound filters between Simple and Editor

Switching between Simple and the rules in Editor SHALL carry a single outbound selection if the Editor facet has no rule-set or device selection and does not select a standalone action. Simple SHALL show counts of supported rules for available outbounds and place the selected outbound and a reset together near the rule list. Editor SHALL offer one control that clears query text and all active facets.

#### Scenario: Carry a single outbound between Routes views

- **GIVEN** Simple is filtered by one outbound
- **WHEN** the user switches to Editor and then returns to Simple
- **THEN** each view keeps the outbound selected and the configuration draft remains unchanged

#### Scenario: Explain an Editor filter that Simple cannot represent

- **GIVEN** the Editor filter includes multiple targets, a standalone action, a rule set, or a LAN device
- **WHEN** the user switches to Simple
- **THEN** Simple shows the unfiltered list and explains which facet could not transfer
- **AND** the notice offers a link back to the original Editor facets

#### Scenario: Clear all rule filters in one action

- **GIVEN** the user has filtered a rule list
- **WHEN** they use the reset beside the filters
- **THEN** the view shows all rules and removes the filter parameters from the address

### Requirement: AC-131 Simple starts a verified managed configuration from an empty document

On a supported managed OpenWrt instance whose listed model covers no devices, Simple SHALL let a user import a compatible VLESS server, stage the first routing and DNS settings, add a catalog service with rules for both paths, and keep the changes through the existing confirmation flows.

#### Scenario: Stage the first managed configuration

- **GIVEN** the applied configuration started as an empty editable object, managed IPv4 interception is configured in listed mode with no sources and the core is stopped or managed, and the draft contains only a compatible first server
- **WHEN** the user reviews the first setup and supplies an IPv4 DNS upstream
- **THEN** Simple stages the managed listeners, bypass mark, direct default and both DNS paths in one draft operation
- **AND** the server link alone and the setup stage make no device writes
- **AND** stale, unsupported or populated configurations keep their existing content

#### Scenario: Choose devices and add a service through the first server

- **GIVEN** the first managed setup is staged and the user has chosen devices
- **WHEN** the user selects a catalog domain set and the first server
- **THEN** Simple previews the paired route and DNS rules and the Apply diff shows both entries with its confirmation action reachable while the text is expanded at 375 px
- **AND** the catalog stops offering this pairing when the ingress, bypass mark, server or DNS mapping departs from the verified profile
- **AND** Simple identifies that managed DNS can apply to the entire LAN, while the device selection controls traffic routing
- **AND** device selection can be reviewed and applied after the core config is kept. If interception is off, this second preview identifies the action as enabling it for the proposed scope

#### Scenario: Confirm the managed setup on OpenWrt

- **GIVEN** the core config has been kept and the device scope confirmed on the disposable OpenWrt bench
- **WHEN** an intercepted device requests a matching domain and resolves it, and makes the same requests for an unmatched domain
- **THEN** the matching traffic and DNS requests use the same VLESS server, and the unmatched requests reach their receivers directly

#### Scenario: Understand the next action before importing

- **GIVEN** the user opens Simple with an empty editable configuration
- **WHEN** the user reviews the next setup action and considers importing a server or subscription
- **THEN** Simple explains the prerequisites for the verified managed setup before import
- **AND** if a valid import does not enable that guided setup, Simple explains the reason and offers the relevant manual editor
- **AND** the displayed step makes no router write before the existing confirmations
