# Routing Rules Specification

## Purpose

The list of routing rules in the panel: what a rule refers to, its name, its hit count and its deletion.

## Requirements

### Requirement: AC-9 A rule references a connected rule set

A routing rule SHALL be able to reference any connected rule set, and this is reflected in the applied config.

#### Scenario: A rule set added in the form lands in rule_set

- **GIVEN** a rule open in the rule form
- **WHEN** a rule set is added
- **THEN** the rule set is in `rule_set` of the node and the rest of the rule is untouched

#### Scenario: A rule with a rule set reaches the runtime

- **GIVEN** a config whose rule references a local rule set, applied on the test bench
- **WHEN** the service restarts
- **THEN** the running sing-box lists the rule with the rule set

### Requirement: AC-46 A rule shows its hit count

A rule in the list SHALL show how many times it matched. The counter is kept by the daemon from the connection stream: neither sing-box nor its Clash API returns such a number. The counter lives as long as the daemon lives, and its restart resets the count — the panel says so directly rather than presenting zero as "the rule is dead".

#### Scenario: Each connection is counted once

- **GIVEN** the daemon reads the connection stream
- **WHEN** the same connection appears in several snapshots
- **THEN** its rule gets one hit

#### Scenario: A rule the core does not observe is not zero

- **GIVEN** rules that do not end the iteration or send no traffic to an outbound
- **WHEN** the daemon counts hits
- **THEN** such rules are marked as not observable

#### Scenario: The daemon serves the counts

- **GIVEN** a running counter
- **WHEN** the panel requests rule hits
- **THEN** the daemon returns the counts by rule

#### Scenario: The rules list shows the count

- **GIVEN** rule hits from the daemon
- **WHEN** the rules screen opens
- **THEN** the row shows the count of its rule

#### Scenario: An unobservable rule is "not visible"

- **GIVEN** a rule the core does not show in the connection list
- **WHEN** the rules screen opens
- **THEN** its row shows a dash with an explanation, not zero

#### Scenario: A daemon restart warns that counts start over

- **GIVEN** the daemon restart action
- **WHEN** the user starts it
- **THEN** the confirmation says that rule hit counts start over

#### Scenario: The rules list says how long hits are counted and that a restart resets them

- **GIVEN** rule hits from the daemon with how long the counter has been running
- **WHEN** the rules screen opens
- **THEN** the rules list footer states how long the hits have been counted and that a daemon restart resets the counters

### Requirement: AC-86 A routing rule has a name

A routing rule SHALL have a name: the line comment right above the rule object in `route.rules` (`// TV through VPN`), since the fork has no name field on a rule. The rule form has a "Name" field that writes, replaces and, when emptied, removes that comment without touching the rest of the text, and the name moves and is deleted together with its rule. A rule without a name is labelled by its content: the main condition (a source device by its device label) and the outbound or action, "geosite-ru → direct". The rules list, the rule panel and the Apply summary call a rule by its name or that label, the number going second. A rename alone is a change: the Apply summary reports it as its own item ("renamed from … to …") and the rules list marks the row as changed. Decision in [ADR-0070](../../../docs/adr/ADR-0070-name-route-rules-with-a-line-comment-above-the-rule.md).

#### Scenario: A rename alone is one summary item

- **GIVEN** a draft whose only change is a rule rename
- **WHEN** the Apply summary is shown
- **THEN** it reports the rename as one item of its own, with the old and the new name

### Requirement: AC-65 Deletion is confirmed

Deleting a rule or a rule set SHALL require confirmation or is cancelled.

#### Scenario: A rule is deleted after confirmation

- **GIVEN** a rule open in the editor
- **WHEN** the user deletes it and confirms
- **THEN** the rule is removed from the draft and the neighbours are untouched

#### Scenario: Cancelling keeps the rule

- **GIVEN** a rule deletion waiting for confirmation
- **WHEN** the user cancels
- **THEN** the rule stays

#### Scenario: A rule set is removed after confirmation

- **GIVEN** a rule set referred to by a rule
- **WHEN** the user removes it
- **THEN** the confirmation names the rules that refer to it, and confirming removes the set

#### Scenario: Cancelling keeps the rule set

- **GIVEN** a rule set removal waiting for confirmation
- **WHEN** the user cancels
- **THEN** the rule set stays

### Requirement: AC-103 Rule names reach the daemon, MCP and connections

The daemon SHALL read rule names from the applied config comments (AC-86) and index them like `route.rules`. A connection keeps the core’s observed condition and action. It gets a name only after the daemon confirms the loaded config revision and matched position. MCP returns names with versions and connections, masks URLs as in the log tail, removes invisible and control characters, and strips other comments.

#### Scenario: Names come indexed like the rules

- **GIVEN** an applied config with three rules, the second one named
- **WHEN** the daemon reads the rule names
- **THEN** it returns three entries, a name only in the second

#### Scenario: A connection carries its rule's name

- **GIVEN** a live connection matched by a named rule at a confirmed position in the revision loaded by the core
- **WHEN** the agent lists connections through MCP
- **THEN** the connection carries the rule's name next to the matched rule text

#### Scenario: MCP gets names but not other comments

- **GIVEN** a config version with a named rule and another comment
- **WHEN** the agent reads that version
- **THEN** the result carries the rule names and no other comment

#### Scenario: A name that looks like a secret is masked

- **GIVEN** a rule named with a URL that holds a password
- **WHEN** the agent reads the rule names
- **THEN** the password in the name is masked

#### Scenario: Invisible characters are removed from a name

- **GIVEN** a rule name with a zero-width character and a control character
- **WHEN** the agent reads the rule names
- **THEN** the name comes back without them

#### Scenario: The rules on disk are reordered at the same length

- **GIVEN** the core loaded a revision with rules A and B and a live connection matched A
- **AND** the on-disk config has the same number of rules in order B, A and its revision cannot be matched to the running core
- **WHEN** the agent lists connections through MCP
- **THEN** the connection keeps the condition and action reported by the core and carries no rule name

#### Scenario: The matched position is unconfirmed

- **GIVEN** the core's loaded config revision is confirmed and a connection whose matched position is unknown or ambiguous
- **WHEN** the agent lists connections through MCP
- **THEN** the connection keeps the condition and action reported by the core and carries no rule name

### Requirement: AC-120 The Routes Editor opens a rule editor under its row

The Routes Editor SHALL expand the selected rule immediately below its row at desktop and phone widths. The expansion offers the schema Form and the rule's JSON over the same draft. It also links to the same rule in the whole-config JSON editor. Editing retains the existing validation, lossless writes and separate Apply operation.

#### Scenario: Open and close a rule in the list

- **GIVEN** a rule is visible in the Routes Editor, whether the list is filtered or unfiltered
- **WHEN** the operator opens the rule with its row control
- **THEN** the editor expands below that row and exposes its expanded state to assistive technology
- **AND** the rule's identity, list order and active filters remain visible or available in the same list
- **WHEN** the operator closes the expansion from within it
- **THEN** keyboard focus returns to the opening control and the list retains its scroll context

#### Scenario: Form and JSON edit one draft rule

- **GIVEN** the rule is expanded
- **WHEN** the operator switches between Form and JSON
- **THEN** valid edits refer to the same draft rule and unrelated config text remains unchanged
- **AND** validation feedback stays associated with its input, and switching views preserves the entered rule text
- **AND** neither view applies the draft to the router

#### Scenario: Open the same rule in the whole-config editor

- **GIVEN** the rule is expanded and exists in the draft
- **WHEN** the operator activates the whole-config link
- **THEN** the text editor reveals the corresponding rule in that draft, using the current document location
- **AND** the whole-config editor retains the raw-text behavior of AC-24 and AC-66

#### Scenario: Expanded content stays usable in a long list

- **GIVEN** a rule list long enough to scroll and an expansion with multiple fields
- **WHEN** the operator expands and edits the rule on a phone or desktop
- **THEN** the form can be reached and used without horizontal scrolling of the page
- **AND** the expansion is measured as part of the list, so scrolling keeps its content with the selected rule and does not cover adjacent rows
