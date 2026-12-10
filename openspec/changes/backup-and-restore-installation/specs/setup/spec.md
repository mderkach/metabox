## ADDED Requirements

### Requirement: AC-145 An installation backup archive is exported from Settings

The owner SHALL be able to export a versioned installation backup archive from Settings → System with a manifest of per-entry SHA-256 sums, the active routing config, custom rule-set lists, referenced files in the config directory, persistent daemon state, the daemon TLS root CA and portable router settings. Active sessions, leaf TLS certificates, runtime caches, logs, config history and recovery copies SHALL be excluded.

#### Scenario: Export warns that secrets are included and produces a verified manifest

- **GIVEN** an installation with routing credentials, custom rule-set lists, referenced files in the config directory, device names, outbound labels and usual latency norms, a panel password hash, an MCP token hash, a daemon-issued TLS root CA and interception settings
- **WHEN** the owner exports an installation backup from Settings → System
- **THEN** the panel warns before download that the archive contains unmasked credentials and private keys and points shareable troubleshooting to Diagnostics
- **AND** the downloaded archive starts with a manifest recording the backup kind, format version, source versions and matching SHA-256 sums for every included file and router setting

#### Scenario: Ephemeral state, leaf certificates, history and recovery copies are excluded

- **GIVEN** active browser sessions, a daemon-issued leaf server certificate and key, a core cache file, a file log, saved config history versions, a cached rule-set catalog and a pre-restore recovery archive on disk
- **WHEN** an installation backup is exported
- **THEN** none of those files appear in the archive
- **AND** configuration version history on the router remains unchanged

#### Scenario: Escaping symlinks and external paths are not archived

- **GIVEN** the config directory or router settings reference a path outside the config and daemon state directories
- **WHEN** an installation backup is exported
- **THEN** files outside those directories are not copied into the archive, an escaping symlink inside the config directory is rejected, and external certificate path references are noted in manifest warnings

#### Scenario: Unauthenticated or cross-origin backup export is refused

- **GIVEN** password protection is enabled on the panel
- **WHEN** a request exports a backup without a valid session or from a foreign origin
- **THEN** the daemon rejects the request without generating or streaming an archive

### Requirement: AC-146 An installation backup is previewed and restored safely

The owner SHALL review an exact secret-masked restore preview before any write, with older archive formats migrated forward (separate review and apply, UX-2; exact preview before apply, UX-6). Missing or incompatible interfaces and external TLS paths SHALL be resolved before restoring. Restore SHALL require no unapplied draft or active transaction, save a pre-restore recovery archive first, and use the Apply confirmation window and rollback when routing or interception changes.

#### Scenario: Preview shows exact changes with secrets masked and writes nothing

- **GIVEN** a valid backup archive uploaded in Settings → System
- **WHEN** the daemon builds the restore preview
- **THEN** the panel displays the source versions, item-by-item additions, replacements and removals across routing config, rule-set lists, referenced files, daemon state and router settings, and masks secret config values by the secret field catalogue
- **AND** no live config file, daemon state file or router setting is modified

#### Scenario: Older format versions migrate forward while unsupported archives and diagnostic bundles are rejected

- **GIVEN** an archive from an older supported backup format version, an archive requiring a newer reader version, a corrupted archive with a hash mismatch, and a diagnostic bundle
- **WHEN** each file is uploaded for restore preview
- **THEN** the older backup migrates forward and notes the migration in the preview, while the unsupported version, the corrupted archive and the diagnostic bundle are each rejected with a specific error before staging

#### Scenario: Incompatible or missing interfaces on another router block restore until resolved

- **GIVEN** a backup whose interception interfaces, panel listener networks or core config interface bindings are missing, inactive, unresolved, unknown or classified as uplinks on the target router
- **WHEN** the owner opens the restore preview
- **THEN** the Restore action is blocked and lists each incompatible interface
- **AND** the owner can map local networks from discovered active local choices, disable interception, keep the target router's current panel listener settings, or remap core config interface names until preview checks pass

#### Scenario: Missing external HTTPS certificates and failed core validation block restore

- **GIVEN** a backup that references external panel HTTPS certificate paths absent on the target router, or a staged routing config that fails `sing-box check` or has a shared cache-writer tag conflict
- **WHEN** the preview is evaluated
- **THEN** the Restore action is blocked with the specific missing path, `sing-box check` output or conflicting tag
- **AND** for missing external panel HTTPS certificates the owner can switch to the daemon's root CA or keep the target router's listener transport

#### Scenario: Unapplied config draft or active transaction disables restore

- **GIVEN** an unapplied config draft in the panel or an active Apply transaction on the daemon
- **WHEN** the owner views Backup and restore in Settings → System
- **THEN** starting a restore is disabled with an explanation to apply or discard the draft or wait for the active transaction first

#### Scenario: Pre-restore recovery archive is saved before live state changes and stays separate from history

- **GIVEN** a ready restore preview on an installation with existing config, state and router settings
- **WHEN** the owner starts the restore
- **THEN** the daemon saves a verified pre-restore recovery archive in its single recovery slot before modifying any live file or router setting, without altering config version history
- **AND** if saving the recovery archive fails, the restore aborts with live state untouched
- **AND** after the restore the owner can download or preview and restore that recovery archive from Settings → System

#### Scenario: Routing or interception changes use the Apply confirmation window and roll back completely

- **GIVEN** a restore that changes the routing config, referenced files or interception settings
- **WHEN** the restore is applied
- **THEN** the core and interception reload, pass the healthcheck and enter the confirmation window
- **AND** if the healthcheck fails, the confirmation window expires without confirmation, or the daemon restarts over an interrupted write, the daemon restores the previous config, state files and router settings from the recovery archive and verifies the restored core

#### Scenario: Password and TLS root CA changes keep the restoring operator connected during confirmation

- **GIVEN** a restore that replaces the panel password hash, restores a daemon TLS root CA and queues a panel listener change alongside routing changes
- **WHEN** the restore enters the confirmation window
- **THEN** all other browser sessions on the target router are closed, a fresh session cookie keeps the restoring browser authenticated to confirm the window, the leaf server certificate is reissued under the restored root CA, and any panel listener restart waits until confirmation succeeds
