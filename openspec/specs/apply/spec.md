# Apply Specification

## Purpose

How a config reaches the router: the Apply protocol, the check before it, the version history and rollback.

## Requirements

### Requirement: AC-13 Apply follows the protocol and stops on a failed check

Apply SHALL run the full sequence from [ADR-0002](../../../docs/adr/ADR-0002-apply-protocol-and-config-ownership.md); if `sing-box check` fails, nothing is written and the user sees the error from the binary.

#### Scenario: The steps go in the protocol order

- **GIVEN** a valid config sent to Apply
- **WHEN** the apply runs
- **THEN** the steps go as stage, `sing-box check`, backup, state record, version save, list write, config write, restart, healthcheck, and the transaction waits for confirmation

#### Scenario: A failed check writes nothing

- **GIVEN** a config that `sing-box check` rejects
- **WHEN** it is sent to Apply
- **THEN** the apply fails, neither the state nor the config is written and no transaction is left open

#### Scenario: The binary output reaches the user

- **GIVEN** Apply rejected because `sing-box check` failed
- **WHEN** the panel receives the failure
- **THEN** it shows the sing-box output

### Requirement: AC-15 Config version history and rollback

Config version history SHALL be available in the UI; rollback to any previous version works. If the current list files cannot be read while saved history is readable, the history stays available with a warning and no version marked as current. Restore retains the ordinary Apply checks and may still fail.

#### Scenario: The version on the device is marked

- **GIVEN** saved versions, one of them matching the config file on the device
- **WHEN** the history opens
- **THEN** that version is marked as current

#### Scenario: Rollback starts an ordinary Apply

- **GIVEN** a saved version
- **WHEN** the user rolls back to it
- **THEN** the panel calls the version restore and the daemon starts an Apply of that version's config

#### Scenario: Unreadable current lists degrade the history

- **GIVEN** saved history and current list files that cannot be read
- **WHEN** the history is requested
- **THEN** the versions are returned with a warning and none is marked as current

#### Scenario: A restore can still fail the check

- **GIVEN** a version that `sing-box check` rejects
- **WHEN** the user rolls back to it
- **THEN** the restore fails and the panel shows the `sing-box check` error

### Requirement: AC-126 Subscription tags do not alias shared cache entries

Metabox SHALL reject any candidate configuration in which two shared-cache writers resolve to the same tag before Apply writes files or starts a transaction: remote `providers`, remote `route.rule_set` entries, `warp` `endpoints`, and `masque` `outbounds`, using each untagged writer's zero-based array position where the core assigns one. Rejection SHALL name the conflicting registries and tag without exposing credentials, and editor draft validation SHALL apply the same rule.

#### Scenario: A cache tag conflicts before Apply

- **GIVEN** a candidate configuration, including raw JSON with comments and trailing commas, where two shared-cache writers across or within remote `providers`, remote `route.rule_set` entries (including listable tag arrays), `warp` `endpoints`, or `masque` `outbounds` resolve to the same effective tag
- **WHEN** the candidate reaches Apply
- **THEN** Apply returns a localized validation failure naming the conflicting registries and effective tag without exposing URLs, tokens, or keys
- **AND** neither configuration files nor transaction state are written, the active configuration on the device remains unchanged, and no transaction is opened

#### Scenario: Version restore rejects a shared cache tag conflict

- **GIVEN** an active configuration on the device and a saved version in history whose configuration contains a tag collision between shared-cache writers
- **WHEN** the user requests a restore of that version
- **THEN** the restore fails through the shared Apply validation with a localized error naming the conflicting registries and tag without exposing credentials
- **AND** the active configuration on the device remains unchanged and no transaction is opened

#### Scenario: The editor prevents a conflicting tag edit

- **GIVEN** a configuration draft containing an existing shared-cache writer tag, explicit or assigned from a zero-based array position
- **WHEN** the user adds or renames a remote subscription provider, remote rule set, catalog service rule set, `warp` endpoint, or `masque` outbound to that effective tag through its panel form
- **THEN** the form shows the tag error, retains the typed value, and leaves the draft entry unchanged
- **AND** an existing node whose conflicting tag was not changed remains editable in its other fields so the draft can be repaired

#### Scenario: A subscription URL is reused

- **GIVEN** two remote subscriptions have a matching URL and distinct available tags
- **WHEN** the tag check evaluates the candidate
- **THEN** it accepts both subscriptions

#### Scenario: Non-remote entries and distinct tags remain valid

- **GIVEN** a configuration whose shared-cache writers all resolve to distinct tags (including case-distinct tags), alongside `local` or `inline` `route.rule_set` entries (including omitted `type`), `local` or `inline` `providers`, non-`warp` `endpoints`, or non-`masque` `outbounds` that reuse one of those tags
- **WHEN** the shared-cache tag check evaluates the configuration in the editor or on Apply
- **THEN** the shared-cache tag check accepts the configuration
