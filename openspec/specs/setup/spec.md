# Setup Specification

## Purpose

Getting metabox onto a router and keeping it current: migration from a previous routing setup.

## Requirements

### Requirement: AC-67 The package installs disabled next to a previous routing setup

The package SHALL install while a previous sing-box routing service is running, without touching its dataplane and ports, while the metabox sing-box service is disabled.

#### Scenario: The package stays off next to the previous setup on the test bench

- **GIVEN** another service holds an `ip rule` and a routing table with the dataplane numbers
- **WHEN** a disabled metabox service is started
- **THEN** the foreign rule and table stay and no metabox chains appear

### Requirement: AC-81 The daemon checks for new releases

The daemon SHALL check for releases of `metaboxd` and the installed core daily and on request, keeping state across restarts, and the panel SHALL show installed and latest versions side by side. The check is off until turned on. Latest `metaboxd` comes from the subscribed `apk` feed with GitHub Releases as fallback; latest core is the version pinned in the metabox release. One shared setting routes all daemon internet requests direct or through a chosen outbound.

#### Scenario: The check is off until turned on

- **GIVEN** a fresh installation
- **WHEN** a day passes
- **THEN** the daemon sends no release check request

#### Scenario: Versions are shown side by side from the subscribed channel feed

- **GIVEN** the router is subscribed to a metabox `apk` channel and the user turned the release check on
- **WHEN** the daemon checks for releases
- **THEN** the panel shows the installed and the latest version of `metaboxd` from that channel and the installed and the latest pinned version of the core side by side

#### Scenario: GitHub Releases serve as the second source for metaboxd

- **GIVEN** the release check is on and the `apk` feed cannot be reached
- **WHEN** the daemon checks for releases
- **THEN** it reads the latest `metaboxd` release and pinned core version for the router's channel from GitHub Releases

#### Scenario: A newer fork release without a metabox release is not offered

- **GIVEN** the upstream fork published a release newer than `sing-box-extended.sha256` in the latest metabox release
- **WHEN** the daemon checks for releases
- **THEN** the reported latest core version remains the version pinned in the latest metabox release

#### Scenario: One request route applies to release checks and the rule set catalog

- **GIVEN** the user selects a configured outbound as the daemon request route
- **WHEN** the daemon checks for releases or refreshes the rule set catalog
- **THEN** both requests use the chosen outbound rather than going direct

#### Scenario: Release check state survives a daemon restart

- **GIVEN** the user turned the release check on, chose a request route and completed a check
- **WHEN** `metaboxd` restarts
- **THEN** the saved switch, request route, latest versions and last check time remain in place without waiting for a new network check

### Requirement: AC-82 A release is installed from the panel

The user SHALL be able to install `metaboxd` (from the `apk` feed, GitHub Releases or a browser upload, checked by the feed key) and the core (checked by the metabox release hash) into a temporary directory after a space and memory check. Updates are disabled while a config draft exists. Core updates use an Apply confirmation window and rollback; `metaboxd` updates use a detached `procd` helper with cached `apk` rollback and keep the session and open screen.

#### Scenario: Update actions are disabled while a config draft exists

- **GIVEN** the user has unapplied changes in the config draft
- **WHEN** the user views the update controls in Settings
- **THEN** the install and manual upload actions are disabled and explain that changes must be applied or discarded first

#### Scenario: Low memory or free space refuses the install before downloading

- **GIVEN** available memory or free space is below the package requirement plus the safety margin
- **WHEN** the user starts an update or uploads a `.apk` package
- **THEN** the daemon refuses before transferring the package and reports the bytes needed and the bytes available

#### Scenario: metaboxd installs through apk with the feed key check from any source

- **GIVEN** a `metaboxd` `.apk` from the subscribed feed, GitHub Release assets or a manual browser upload
- **WHEN** the package is installed
- **THEN** `apk` verifies the package signature against the project key without `--allow-untrusted` and rejects an unsigned or untrusted file before replacing the installed package

#### Scenario: A metaboxd update that does not answer is rolled back by the helper

- **GIVEN** the user starts a `metaboxd` update and the previous signed `.apk` is staged in the cache
- **WHEN** the installed `metaboxd` fails to answer within the health timeout
- **THEN** the detached `procd` helper reinstalls the previous package from the cache through `apk` and records the rollback reason for the panel

#### Scenario: The panel survives its own update and loads the new assets

- **GIVEN** the user updates `metaboxd` from the panel with no unapplied config draft
- **WHEN** the new daemon restarts and answers
- **THEN** the panel reloads into the new build while keeping the active session and the open screen

#### Scenario: A core package with a wrong hash is rejected before apk

- **GIVEN** a downloaded `sing-box-extended` package whose SHA-256 differs from `sing-box-extended.sha256`
- **WHEN** the daemon verifies the download
- **THEN** it deletes the temporary file and aborts the install before calling `apk`

#### Scenario: A core that fails the healthcheck or confirmation window is rolled back

- **GIVEN** a new core release is installed from the panel
- **WHEN** the post-install healthcheck fails or the confirmation window expires without confirmation
- **THEN** the daemon restores the previous core, restarts `metabox-singbox`, verifies that the restored core answers and reports the rollback

#### Scenario: An unfinished core update is replayed on daemon start

- **GIVEN** an unfinished core update transaction on disk when `metaboxd` starts
- **WHEN** the daemon replays pending transactions
- **THEN** an interrupted install rolls back to the staged previous core when present and an unconfirmed install resumes its confirmation window
