# Rule Sets Spec Delta

## ADDED Requirements

### Requirement: AC-154 Remote rule-set forms expose specific validation and download settings

The remote rule-set add and edit forms SHALL report specific URL validation errors, expand extra settings automatically when configured, expose `http_client` download routing and `initial_path` with catalog field help while preserving legacy `download_detour` handling, and round-trip `.srs` and `.json` format derivation without altering catalog or cache warnings (UX-3, UX-5).

#### Scenario: Edit URL reports specific validation reasons

- **GIVEN** an existing `remote` rule set opened in the edit form
- **WHEN** the user clears the download URL or enters an address without an `http://` or `https://` scheme
- **THEN** the URL field displays the specific missing-address or invalid-scheme error message instead of a generic schema error and does not overwrite valid draft state

#### Scenario: Extra options auto-expand when configured

- **GIVEN** an existing `remote` rule set configured with `update_interval`, `http_client`, or `initial_path`
- **WHEN** the user opens its edit form
- **THEN** the extra-settings disclosure opens expanded so every configured non-default option is immediately visible

#### Scenario: Configure http_client download routing and initial_path alongside legacy download_detour

- **GIVEN** the remote rule-set add or edit form with available outbound tags (and any configured `http_clients` tags)
- **WHEN** the user sets a download outbound (or named HTTP client) via `http_client` and an optional `initial_path`
- **THEN** both controls render localized labels and contextual help from the shared field catalog and write `http_client` and `initial_path` without discarding untouched inline `http_client` keys
- **AND** if an edited rule set still carries deprecated `download_detour`, the form prevents writing a conflicting `http_client` until `download_detour` is removed through its explicit removal action

#### Scenario: Format derivation and explicit format overrides round-trip cleanly

- **GIVEN** a `remote` rule set whose URL ends with `.srs` or `.json`, or an extensionless URL requiring explicit `binary` or `source` format
- **WHEN** the user adds a `.srs` or `.json` URL, edits an extensionless URL to `.srs` or `.json`, or edits another field on a handwritten rule set with an explicit `format`
- **THEN** newly added `.srs` and `.json` sets omit redundant `format`, extensionless URLs require and persist `format`, explicit non-default `format` overrides remain visible and preserved on neighboring edits, and switching a URL extension clears stale inferred format only when the URL or format itself is edited

#### Scenario: Catalog selection and missing-cache warnings stay intact

- **GIVEN** a config without `experimental.cache_file` and the remote rule-set catalog
- **WHEN** the user switches between catalog categories, mirrors, and a custom URL
- **THEN** catalog provider attribution and the `AC-44` missing-cache warning with its explicit enable action continue working unchanged
