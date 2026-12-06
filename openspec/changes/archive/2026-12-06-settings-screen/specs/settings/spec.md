# Settings Specification

## Purpose

Give the router owner one place to manage panel access, agent access, the service and global traffic interception.

## ADDED Requirements

### Requirement: AC-77 A Settings screen with access, agents and system sections

The navigation SHALL open Settings. Access manages the panel password and sessions. Agents manages MCP access, its token and permission. System shows panel and core versions, service state and traffic interception settings. Each section works without the first-run wizard. Password and MCP actions have the same effect as AC-69 and AC-71. The sidebar footer keeps theme, language, logout and service state.

#### Scenario: A section works without the wizard

- **GIVEN** the first-run wizard was never opened
- **WHEN** the user opens a section of Settings
- **THEN** the section is reachable and complete on its own

#### Scenario: Session list identifies the current browser

- **WHEN** the user views the session list with password protection enabled
- **THEN** the panel shows each session's address, sign-in age and time since last activity, and marks the current session
- **AND** the card advises changing the password when a session is unfamiliar

#### Scenario: Another session is ended

- **GIVEN** a password is set and two sessions are signed in
- **WHEN** the user ends the other session
- **THEN** its open event and log streams close and the daemon log records the addresses of the ended session and the caller
- **AND** the current session can only be ended by logging out

#### Scenario: A session change cannot be saved

- **WHEN** the daemon ends a session but cannot write its session file
- **THEN** the panel says the session ended but may return after a daemon restart

#### Scenario: Without a password there are no sessions

- **GIVEN** no password is set
- **WHEN** the user opens the session list and a request ends a session
- **THEN** the list is empty and the request answers not found

#### Scenario: The owner edits global interception settings

- **GIVEN** the daemon can read and manage the dataplane
- **WHEN** the owner opens Settings → System
- **THEN** the panel shows the configured interception state separately from the observed router rules
- **AND** the owner can edit interception enablement, DNS redirection and the set of local LAN interfaces, preserving device scope and source lists
- **AND** the owner can open Routes → Simple for scope and Devices for device and subnet membership

#### Scenario: Networks are discovered from OpenWrt

- **WHEN** the owner edits the LAN interface set
- **THEN** the panel offers discovered local networks by logical name and Linux device, with one choice per resolved L3 device
- **AND** it does not offer known uplinks or loopback for selection and explains unavailable choices
- **AND** a saved interface absent from the inventory stays visible and is preserved unless the owner explicitly removes it
- **AND** when discovery fails, changes to the interface list are unavailable while other valid edits preserve the original list

#### Scenario: Interception settings cannot be changed on this platform

- **WHEN** the platform does not support the dataplane
- **THEN** the panel explains that interception is unavailable without offering edits
- **AND** a transient read error offers retry
- **AND** a readable model without firewall observations is shown read-only with an explanation

#### Scenario: A core configuration prevents enabling interception

- **GIVEN** the owner attempts to enable interception
- **WHEN** the saved core configuration cannot be checked or the relevant listeners or bypass mark do not match
- **THEN** the panel blocks Apply, explains which requirement could not be verified, and links to the core editor

#### Scenario: Apply uses the versioned confirmation window

- **GIVEN** the owner has a valid draft
- **WHEN** the owner reviews the draft
- **THEN** the panel shows the exact changes, the applicable device scope and the connection warning when the interface set changes
- **AND** a stale draft requires a fresh review, and a rejected Apply retains the user's edits
- **AND** Apply uses the existing confirmation window in AC-53, after which confirmed settings remain or the previous settings are restored
