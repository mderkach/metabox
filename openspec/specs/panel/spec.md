# Panel Specification

## Purpose

Behaviour shared by the panel screens: filtering of lists, themes, narrow screens and keyboard shortcuts.

## Requirements

### Requirement: AC-38 Rule and connection lists are filtered by search and facets

Rule and connection lists SHALL be filtered by substring search and facets: for rules — action, outbound and LAN device, for connections — device, action, rule, chain and network, with multi-select and a row count for each value. The outbound facet of rules takes its value from the address parameter, so another screen can open the list already filtered by an outbound. Filtering affects only the display: it does not change the config, and a row the schema did not accept does not disappear from the list (AC-3).

#### Scenario: Search narrows the rule list

- **GIVEN** a list of three rules
- **WHEN** the user types a word into the rule search
- **THEN** only the matching rule is shown

#### Scenario: Search needs every word

- **GIVEN** connections and a query of several words
- **WHEN** the list is filtered
- **THEN** a connection is shown only when all words match

#### Scenario: Values of one facet add up

- **GIVEN** the action facet of the connections
- **WHEN** the user selects several values
- **THEN** rows of any selected value are shown

#### Scenario: Facets combine with each other and with the query

- **GIVEN** selections in two facets and a query
- **WHEN** the list is filtered
- **THEN** a row is shown only when it matches every facet and the query

#### Scenario: Each value has a row count

- **GIVEN** a connection list without a filter
- **WHEN** the facet values are listed
- **THEN** each value carries the number of rows it has

#### Scenario: The facet list allows multi-select

- **GIVEN** a facet filter
- **WHEN** the user opens it
- **THEN** several values can be selected

#### Scenario: The rule list opens filtered by an outbound

- **GIVEN** an address with an outbound parameter
- **WHEN** the rules list opens from it
- **THEN** the outbound facet holds that outbound and only the rules leading to it are shown

#### Scenario: The rule list filters by LAN device

- **GIVEN** rules matching a LAN device by exact host address or MAC, rules matching a shared subnet, and general rules without device conditions
- **WHEN** the user picks a LAN device in the device facet
- **THEN** exact and shared matching rules are shown, general and disjoint rules are hidden, and the device selection is kept in the address

#### Scenario: Rule search finds rules by device name

- **GIVEN** a rule matching a named LAN device by IP or MAC
- **WHEN** the user types the device name into rule search
- **THEN** the matching rule is shown

### Requirement: AC-41 The panel works in dark and light themes

The panel SHALL work in dark and light themes, the theme is switched from the interface, and the choice survives a page reload.

#### Scenario: The theme is switched and remembered

- **GIVEN** the theme switch
- **WHEN** the user picks the light theme
- **THEN** the document takes the light theme and the choice is saved

#### Scenario: A saved theme is applied on load

- **GIVEN** a saved dark or light theme
- **WHEN** the panel opens
- **THEN** the page takes that colour scheme

### Requirement: AC-42 The panel frame stays usable from 400 px

The panel frame SHALL stay usable at widths from 400 px. Opening the panel root SHALL show Overview at every viewport width. On a narrow screen navigation moves to a bottom bar with labels, tables with fixed columns scroll horizontally together with the header, and the page itself has no horizontal overflow.

#### Scenario: Navigation moves to a bottom bar

- **GIVEN** a phone screen
- **WHEN** the panel opens
- **THEN** there is no sidebar and the sections are in the bottom bar

#### Scenario: The bottom bar has labels

- **GIVEN** the bottom bar
- **WHEN** it is shown
- **THEN** it leads to the sections with labelled links

#### Scenario: The root opens the overview on a phone

- **GIVEN** a phone screen
- **WHEN** the panel root opens
- **THEN** the overview is shown

#### Scenario: The root opens the overview on desktop

- **GIVEN** a desktop screen
- **WHEN** the panel root opens
- **THEN** the panel navigates to `/overview` and shows Overview

#### Scenario: No horizontal overflow of the page

- **GIVEN** a width of 400 px
- **WHEN** a screen opens
- **THEN** the page is no wider than the screen

### Requirement: AC-90 The panel has keyboard shortcuts

The panel SHALL have keyboard shortcuts: `/` puts focus into the search field of the list on screen, `N` opens adding an item there (a rule, a rule set from the catalog, a section node), `Ctrl+S` or `⌘S` opens the Apply summary. A shortcut works only when its control is visible, enabled and not behind an open dialog; a letter typed into a text field stays a letter; the shortcut matches the physical key, so a Russian layout works too. On the Rule sets screen `Shift+N` opens adding an own list, while `N` keeps opening the catalog. `?` opens the list of shortcuts. The up and down arrows move between the rows of the rules list and of a section node list, and `Enter` opens the row in focus; on the title of an open section node they open the neighbouring node. Where there is a keyboard (a fine pointer is present, `any-pointer: fine`), the key is hinted next to the control at any width, and screen readers get it from `aria-keyshortcuts`.

#### Scenario: The shortcut list

- **GIVEN** any screen
- **WHEN** the user presses `?`
- **THEN** the list of shortcuts opens

#### Scenario: Arrows move through the rules

- **GIVEN** the rules list
- **WHEN** the user presses the arrows and `Enter`
- **THEN** focus moves between rule rows and `Enter` opens the rule in focus

#### Scenario: Arrows move through a section node list

- **GIVEN** a section node list
- **WHEN** the user presses the arrows and `Enter`
- **THEN** focus moves between node rows and `Enter` opens the row in focus

#### Scenario: `Shift+N` on the Rule sets screen

- **GIVEN** the Rule sets screen
- **WHEN** the user presses `Shift+N` or `N` outside the search field
- **THEN** `Shift+N` opens the own list form and `N` opens the catalog

### Requirement: AC-114 Visible panel transitions communicate the change

The panel SHALL animate navigation between screens and user-visible changes of view, including tab changes, the opening and closing of disclosures and contextual panels, and the appearance and dismissal of actionable notices. The transition preserves the surrounding layout and focus behavior. An in-flow disclosure may resize its own section. Background data refreshes and changes to individual values do not replay the surrounding transition.

#### Scenario: Navigation animates in both directions

- **GIVEN** a browser supporting screen transitions and a user who allows motion
- **WHEN** the user navigates between panel screens or follows browser history
- **THEN** outgoing and incoming content transition while persistent navigation stays in place

#### Scenario: Contextual changes animate in place

- **GIVEN** a panel screen is visible and the user allows motion
- **WHEN** a notice changes state, a tab changes, or the user opens or closes a disclosure, help popover or contextual panel
- **THEN** the changed content transitions, an anchored popover leaves neighboring content in place, and keyboard focus follows the control's normal behavior

#### Scenario: Reduced or unavailable motion leaves the panel usable

- **GIVEN** the user requests reduced motion or the browser lacks the transition API
- **WHEN** the user repeats the navigation and contextual actions
- **THEN** reduced motion removes non-essential animation, and unavailable animation leaves the final state, focus and navigation usable
